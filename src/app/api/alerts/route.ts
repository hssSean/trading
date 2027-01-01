// 推薦單：讀清單、改通知設定、記自己的進場價、送測試單。只給本人；沒有任何下單功能。
import { NextRequest, NextResponse } from 'next/server';
import { getRedisOrNull, requireOwner } from '@/lib/apiAuth';
import { liveDeps } from '@/lib/alerts/deps';
import { readChart, readConfig, readList, readPrefs, readQuick, readStatus, savePrefs, sendTest, setMine } from '@/lib/alerts/store';
import { health, quickHealth } from '@/lib/alerts/health';
import { hasQuick, holdOf } from '@/lib/alerts/scan';
import { mineRisk } from '@/lib/alerts/risk';
import type { AlertsResp } from '@/lib/alerts/types';
import { sendWebPushToUser } from '@/lib/webpush';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;
const no = (reason: string, status: number) => NextResponse.json({ ok: false, reason }, { status });

export async function GET(req: NextRequest) {
  const uid = await requireOwner(req); if (typeof uid !== 'string') return uid;
  const r = getRedisOrNull(); if (!r) return no('資料庫未設定', 500);
  try {
    const id = req.nextUrl.searchParams.get('id');
    const [list, prefs, status, cfg, quick] = await Promise.all([readList(r), readPrefs(r), readStatus(r), readConfig(r), readQuick(r)]);
    let alerts = list, same: AlertsResp['same'], others: AlertsResp['others'];
    if (id) {
      const a = list.find(x => x.id === id); if (!a) return no('找不到這張單，可能太舊已經清掉了', 404);
      const o = list.filter(x => x.id !== id && x.side === a.side && !x.test && !x.muted);
      same = { all: o.filter(x => x.state === 'open').length, mine: o.filter(x => x.mine?.state === 'open').length };
      others = mineRisk(list, id);
      alerts = [{ ...a, chart: (await readChart(r, id)) ?? a.chart }];
    }
    // 成績和勝率用現在設定裡的，之前出的單也會跟著補上
    const now = new Map((cfg?.rules ?? []).map(q => [q.id, q]));
    alerts = alerts.map(a => { const q = now.get(a.rule); return q ? { ...a, record: q.record, odds: q.odds, hold: holdOf(q) } : a; });
    const body: AlertsResp = { ok: true, same, others, risk: cfg?.risk, health: { ...health(status, Date.now()), quick: cfg && hasQuick(cfg) ? quickHealth(quick, Date.now()) : null }, now: Date.now(), alerts, prefs, status, test: !!cfg?.test, notes: cfg?.notes ?? [],
      rules: (cfg?.rules ?? []).map(q => ({ id: q.id, name: q.name, badge: q.badge, record: q.record, odds: q.odds, hold: holdOf(q), side: q.side, tf: q.tf, hours: q.hours, why: (q.why[0] ?? '').replace(/\s*\{.+?\}/g, '') })) };
    return NextResponse.json(body);
  } catch { return no('推薦單暫時讀不到，晚點再試', 502); }
}

export async function POST(req: NextRequest) {
  const uid = await requireOwner(req); if (typeof uid !== 'string') return uid;
  const r = getRedisOrNull(); if (!r) return no('資料庫未設定', 500);
  let b: { prefs?: unknown; mine?: { id?: unknown; px?: unknown; exit?: unknown; u?: unknown }; test?: unknown };
  try { b = await req.json(); } catch { return no('格式不對', 400); }
  try {
    if (b.prefs && typeof b.prefs === 'object') return NextResponse.json({ ok: true, prefs: await savePrefs(r, b.prefs) });
    const price = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
    if (b.mine && typeof b.mine.id === 'string' && (b.mine.px === null || price(b.mine.px)) && (b.mine.exit === undefined || price(b.mine.exit)) && (b.mine.u === undefined || price(b.mine.u))) {
      const m = await setMine(r, b.mine.id, b.mine.px, Date.now(), b.mine.exit, b.mine.u);
      return m.a ? NextResponse.json({ ok: true, mine: m.a.mine ?? null }) : no(m.reason ?? '存不進去', 400);
    }
    if (b.test === true) {
      let res: { ok: boolean }[] = [];
      const a = await sendTest(r, liveDeps, Date.now(), async p => { res = await sendWebPushToUser(uid, p); });
      return NextResponse.json({ ok: true, id: a.id, sent: res.some(x => x.ok), devices: res.length });
    }
    return no('沒有要改的東西', 400);
  } catch { return no('存不進去，晚點再試', 502); }
}
