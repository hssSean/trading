// 收推薦單的私人設定（規則、名稱、說明）。{op:'status'} 回掃描有沒有正常（不帶單子內容），{op:'test'} 送一則測試通知，
// {op:'watch'} 檢查掃描有沒有停（停了就通知本人），{op:'export'} 給每週比成績用的單子和結果（只回給私人 repo）。只收私人 repo 的 GitHub Actions 送來的，身分用 GitHub 簽的短效證明，跟 books/ingest 同一套。
import { NextRequest, NextResponse } from 'next/server';
import { getRedisOrNull } from '@/lib/apiAuth';
import { checkGithubToken, ISSUER, type Jwk } from '@/lib/books/ghOidc';
import { probe, readConfig, readList, readPrefs, readQuick, readStatus, saveConfig, sendTest } from '@/lib/alerts/store';
import { watch } from '@/lib/alerts/health';
import { liveDeps } from '@/lib/alerts/deps';
import { sendWebPushToUser } from '@/lib/webpush';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return NextResponse.json({ ok: false }, { status: 401 });
  let keys: Jwk[];
  try {
    const r = await fetch(`${ISSUER}/.well-known/jwks`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    keys = ((await r.json()) as { keys: Jwk[] }).keys;
  } catch { return NextResponse.json({ ok: false, reason: '暫時無法驗證' }, { status: 503 }); }
  const bad = checkGithubToken(token, keys, Date.now());
  if (bad) { console.warn(`[alerts] 不收：${bad}`); return NextResponse.json({ ok: false }, { status: 401 }); }
  const redis = getRedisOrNull();
  if (!redis) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const text = await req.text();
  if (text.length > 500_000) return NextResponse.json({ ok: false, reason: '太大' }, { status: 413 });
  let raw: unknown; try { raw = JSON.parse(text); } catch { return NextResponse.json({ ok: false, reason: '格式不對' }, { status: 400 }); }
  const op = (raw as { op?: unknown } | null)?.op, me = process.env.SUPABASE_PROFILE_ID;
  try {
    if (op === 'status') {
      const [c, l, p, st, pr, qk] = await Promise.all([readConfig(redis), readList(redis), readPrefs(redis), readStatus(redis), probe(redis), readQuick(redis)]), sent = l.filter(a => a.sentAt && !a.test);
      return NextResponse.json({ ok: true, version: c?.version ?? null, rules: c?.rules.length ?? 0, push: p.push, status: st, quick: qk, probe: pr, alerts: l.length, sent: sent.length, lagMin: sent.slice(0, 5).map(a => Math.round((a.sentAt! - a.ts) / 6000) / 10), owner: !!me });
    }
    if (op === 'watch') {
      if (!me) return NextResponse.json({ ok: false, reason: '沒有設定本人帳號' }, { status: 500 });
      return NextResponse.json({ ok: true, ...await watch(redis, Date.now(), async p => (await sendWebPushToUser(me, p)).some(x => x.ok)) });
    }
    if (op === 'export') {
      const [l, p, st, c, qk] = await Promise.all([readList(redis), readPrefs(redis), readStatus(redis), readConfig(redis), readQuick(redis)]);
      return NextResponse.json({ ok: true, at: Date.now(), version: c?.version ?? null, prefs: { push: p.push, off: p.off, quiet: p.quiet }, status: st, quick: qk,
        alerts: l.filter(a => !a.test).map(({ chart: _c, why: _w, record: _r, odds: _o, mine, ...a }) => ({ ...a, mine: mine ? { ...mine, u: undefined } : undefined })) });
    }
    if (op === 'test') {
      if (!me) return NextResponse.json({ ok: false, reason: '沒有設定本人帳號' }, { status: 500 });
      let res: { ok: boolean }[] = [];
      await sendTest(redis, liveDeps, Date.now(), async p => { res = await sendWebPushToUser(me, p); });
      return NextResponse.json({ ok: true, sent: res.filter(x => x.ok).length, devices: res.length });
    }
  } catch (e) { return NextResponse.json({ ok: false, reason: String(e).slice(0, 120) }, { status: 502 }); }
  try { const s = await saveConfig(redis, raw); return NextResponse.json(s, { status: s.ok ? 200 : 409 }); }
  catch { return NextResponse.json({ ok: false, reason: '存不進去' }, { status: 502 }); }
}
