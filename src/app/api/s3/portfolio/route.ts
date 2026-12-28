// 資金總覽用：把 s3s1:* 六個紙上帳本合成「總資金、資金曲線、全部的單（含進場訊號數值）」。唯讀，不寫任何東西。
import { NextRequest, NextResponse } from 'next/server';
import { checkUserSession, getRedisOrNull, parseJson } from '@/lib/apiAuth';
import { ACCTS, type AcctKey, type AcctState, type Position, type SignalLog } from '@/lib/s3s1/engine';
import { DS_HI } from '@/lib/s3s1/ds';
import { buildPortfolio, type AcctInput } from '@/lib/portfolio/build';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;
// 進場理由要從訊號紀錄配對。Redis 保留最多 5000 筆（engine.ts ltrim），目前約 800 筆；只讀 300 筆時 166 單只配到 72 單（2026-12-28 實測）。
const SIGNALS = 2000;

export async function GET(req: NextRequest) {
  if (!(await checkUserSession(req))) return NextResponse.json({ ok: false, reason: '尚未登入' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const keys = Object.keys(ACCTS) as AcctKey[];
  try {
    const [retiredRaw, meta, sigRaw, ...acctRaw] = await Promise.all([
      r.hgetall<Record<string, unknown>>('s3s1:retired'),
      r.hgetall<Record<string, unknown>>('s3s1:meta'),
      r.lrange('s3s1:signals', 0, SIGNALS - 1),
      ...keys.flatMap(k => [r.hgetall<Record<string, unknown>>(`s3s1:${k}:open`), r.hgetall<Record<string, unknown>>(`s3s1:${k}:done`)]),
    ]);
    const m = (meta ?? {}) as Record<string, unknown>;
    const raw = acctRaw as (Record<string, unknown> | null)[];
    const inputs: AcctInput[] = keys.map((k, i) => ({
      key: k,
      state: m[`acct.${k}`] ? parseJson<AcctState>(m[`acct.${k}`]) : null,
      positions: [...Object.values(raw[2 * i] ?? {}), ...Object.values(raw[2 * i + 1] ?? {})].map(x => parseJson<Position>(x)),
    }));
    const retired = Object.fromEntries(Object.entries(retiredRaw ?? {}).map(([k, v]) => [k, parseJson<{ reason?: string }>(v).reason ?? '每週檢查淘汰']));
    const num = (k: string) => Number(m[k]) || null;
    return NextResponse.json(buildPortfolio({
      inputs, now: Date.now(), retired, dsHi: DS_HI,
      signals: ((sigRaw ?? []) as unknown[]).map(x => parseJson<SignalLog>(x)),
      ledgerRunAt: { s3: num('s3.lastRunDay'), s1: num('s1.lastRunT'), br: num('br.lastRunT'), ds: num('ds.lastRunT'), sq: num('sq.lastRunT') },
    }));
  } catch (e) {
    return NextResponse.json({ ok: false, reason: `讀取 Redis 失敗：${String(e).slice(0, 120)}` }, { status: 500 });
  }
}
