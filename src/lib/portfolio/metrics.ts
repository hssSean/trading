// 資金總覽的畫面計算（純函數，有單元測試）。時間區間的邊界用「使用者本地時間」，所以由呼叫端傳 now 與時區位移。
import type { AcctKey } from '@/lib/s3s1/engine';
import type { CurvePoint, PfTrade, PortfolioResp } from './build';

/** 曲線上「t 之前（含）最後一個點」的權益；t 比第一點還早就回第一點 */
export function equityAt(curve: CurvePoint[], t: number): number {
  let v = curve[0]?.equity ?? 0;
  for (const p of curve) { if (p.t <= t) v = p.equity; else break; }
  return v;
}

/** 本地時間某天 00:00 的毫秒（offsetMin = 本地比 UTC 快幾分鐘，台灣 480） */
export function localDayStart(now: number, offsetMin: number): number {
  const off = offsetMin * 60_000;
  return Math.floor((now + off) / 86_400_000) * 86_400_000 - off;
}
export function localMonthStart(now: number, offsetMin: number): number {
  const off = offsetMin * 60_000;
  const d = new Date(now + off);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - off;
}

export interface Change { abs: number; pct: number | null }
/** 從 since 到現在的變化（金額與相對 since 當時權益的百分比） */
export function changeSince(curve: CurvePoint[], since: number, equityNow: number): Change {
  const base = equityAt(curve, since - 1);
  return { abs: equityNow - base, pct: base > 0 ? (equityNow / base - 1) * 100 : null };
}

/** 目前回撤 = 現在離歷史高點掉多少；曲線只含已平倉損益 */
export function drawdown(curve: CurvePoint[], equityNow: number): { peak: number; ddPct: number; ddAbs: number } {
  const peak = Math.max(equityNow, ...curve.map(p => p.equity));
  return { peak, ddAbs: peak - equityNow, ddPct: peak > 0 ? (peak - equityNow) / peak * 100 : 0 };
}

export type Range = '1w' | '1m' | '3m' | 'all';
export const RANGE_LABEL: Record<Range, string> = { '1w': '1 週', '1m': '1 月', '3m': '3 月', all: '全部' };
const RANGE_MS: Record<Exclude<Range, 'all'>, number> = { '1w': 7 * 86_400_000, '1m': 30 * 86_400_000, '3m': 90 * 86_400_000 };

/** 切時間區間：起點補一個「區間開始當下的權益」，線才會從正確的高度開始 */
export function sliceCurve(curve: CurvePoint[], range: Range, now: number): CurvePoint[] {
  if (range === 'all' || curve.length === 0) return curve;
  const from = now - RANGE_MS[range];
  const inside = curve.filter(p => p.t >= from);
  return [{ t: from, equity: equityAt(curve, from) }, ...inside];
}

/** 現在這筆持倉的 R（未扣手續費與資金費）；1R = |進場價 − 停損價| */
export function openR(t: Pick<PfTrade, 'entry' | 'stop' | 'side'>, price: number | null | undefined): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const risk = Math.abs(t.entry - t.stop);
  return risk > 0 ? (t.side * (price - t.entry)) / risk : null;
}

export interface StrategyStat { acct: AcctKey; n: number; wins: number; sumR: number; avgR: number | null }
export function strategyStats(trades: PfTrade[], keys: AcctKey[]): StrategyStat[] {
  return keys.map(acct => {
    const rs = trades.filter(t => t.acct === acct && t.status === 'done' && Number.isFinite(t.netR)).map(t => t.netR as number);
    const sumR = rs.reduce((a, b) => a + b, 0);
    return { acct, n: rs.length, wins: rs.filter(r => r > 0).length, sumR, avgR: rs.length ? sumR / rs.length : null };
  });
}

export interface TradeFilter { acct: AcctKey | 'all'; side: 'all' | 'long' | 'short'; status: 'all' | 'open' | 'done' }
export function filterTrades(trades: PfTrade[], f: TradeFilter): PfTrade[] {
  return trades.filter(t =>
    (f.acct === 'all' || t.acct === f.acct) &&
    (f.side === 'all' || (f.side === 'long' ? t.side === 1 : t.side === -1)) &&
    (f.status === 'all' || t.status === f.status));
}

/** 帶正負號的顯示：+1.23／−0.50（用真正的減號，避免和連字號混在一起） */
export function signed(x: number | null | undefined, d = 2, unit = ''): string {
  if (x == null || !Number.isFinite(x)) return '—';
  const s = Math.abs(x).toFixed(d);
  return `${x > 0 ? '+' : x < 0 && Number(s) !== 0 ? '−' : ''}${s}${unit}`;
}

/** 各帳本的記帳節奏（毫秒）與可容忍的延遲；對應 health.ts 的 LEDGERS */
const H_ = 3_600_000;
const LEDGER_PACE: Record<string, { key: keyof PortfolioResp['ledgerRunAt']; period: number; grace: number }> = {
  s3a: { key: 's3', period: 24 * H_, grace: 3 * H_ }, s3b: { key: 's3', period: 24 * H_, grace: 3 * H_ },
  s1: { key: 's1', period: 12 * H_, grace: 3 * H_ }, br: { key: 'br', period: 12 * H_, grace: 3 * H_ },
  sq: { key: 'sq', period: 12 * H_, grace: 3 * H_ }, ds: { key: 'ds', period: H_, grace: 2 * H_ },
};

/**
 * 這筆持倉現在能不能顯示「目前 R」。帳本太久沒記帳、或 DS 已過 24 小時到期但帳本還沒結算，
 * 這筆單在真實規則下可能早就出場了，用今天的價格算 R 會誤導 → 不顯示，改說明原因。
 */
export function openRStatus(t: Pick<PfTrade, 'acct' | 'kind' | 'entryT'>, ledgerRunAt: PortfolioResp['ledgerRunAt'], now: number): { ok: true } | { ok: false; reason: string } {
  const pace = LEDGER_PACE[t.acct];
  const last = pace ? ledgerRunAt[pace.key] : null;
  if (pace && last != null && now - last > pace.period + pace.grace) {
    return { ok: false, reason: `帳本已 ${Math.floor((now - last) / H_)} 小時沒記帳，這筆可能早就出場了，先不顯示目前 R。` };
  }
  if (t.kind === 'DS' && now > t.entryT + 24 * H_ + 2 * H_) {
    return { ok: false, reason: 'DS 持有滿 24 小時就該出場，這筆已超過還沒結算，先不顯示目前 R。' };
  }
  return { ok: true };
}
