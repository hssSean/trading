// 推薦單畫面的計算：現在還能不能進、要下多少、倒數。全部是純函式。
import { tpFrom } from './scan';
import type { Alert, Odds } from './types';

export type Go = 'ok' | 'ran' | 'back' | 'late' | 'done' | 'wait';
/** 現在還能不能照這張單進場 */
export function canEnter(a: Alert, price: number | null, now: number): { go: Go; text: string } {
  if (a.state !== 'open') return { go: 'done', text: a.state === 'win' ? '已經碰到停利' : a.state === 'loss' ? '已經碰到停損' : '時間到，已結束' };
  if (now >= a.validUntil) return { go: 'late', text: '超過有效時間，不要再進' };
  if (!price) return { go: 'wait', text: '等現價' };
  if (a.side * (price - a.stop) <= 0) return { go: 'done', text: '已經碰到停損，這張作廢' };
  if (a.side * (price - a.chase) > 0) return { go: 'ran', text: '已經跑太遠，不要追' };
  if (a.side * (price - a.giveUp) < 0) return { go: 'back', text: '往停損走太多，先不要進' };
  return { go: 'ok', text: '現在還可以進' };
}

export interface Plan { tp: number; swPct: number; qty: number; notional: number; loss: number; gain: number; margin: number | null; warn: string | null }
/** 用「碰到停損最多虧多少 U」（含手續費）反推要下多少 */
export function plan(a: Pick<Alert, 'side' | 'stop' | 'rr'>, entry: number, lose: number, lev: number | null, cost: number): Plan | null {
  if (!(entry > 0) || !(lose > 0) || a.side * (entry - a.stop) <= 0) return null;
  const tp = tpFrom(a, entry), sw = Math.abs(1 - a.stop / entry), feeStop = cost * (1 + a.stop / entry), feeTp = cost * (1 + tp / entry);
  if (!(tp > 0)) return null;
  const notional = lose / (sw + feeStop), gain = notional * (Math.abs(tp / entry - 1) - feeTp);
  const l = lev && lev > 0 ? lev : null;
  const warn = l && sw * l > 0.8 ? `${l} 倍太高：價格還沒走到停損，就可能先被強制平倉。這張最多用 ${Math.max(1, Math.floor(0.8 / sw + 1e-9))} 倍。`
    : notional < 5 ? '金額太小，交易所可能不收（通常最少約 5U）。' : null;
  return { tp, swPct: sw * 100, qty: notional / entry, notional, loss: lose, gain, margin: l ? notional / l : null, warn };
}
export const fmtQty = (q: number) => (q >= 1000 ? Math.floor(q).toString() : q >= 1 ? q.toFixed(2) : q.toPrecision(3));

export function left(ms: number): string {
  if (ms <= 0) return '已過';
  const m = Math.ceil(ms / 60_000);
  return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`;
}
export function tally(rs: (number | undefined)[]): { n: number; avg: number; sum: number; win: number } | null {
  const x = rs.filter((r): r is number => r != null && Number.isFinite(r));
  if (!x.length) return null;
  const sum = x.reduce((p, q) => p + q, 0);
  return { n: x.length, avg: sum / x.length, sum, win: x.filter(r => r > 0).length };
}
/** 勝率的寫法：賺賠大小一起寫，免得只看勝率 */
export const oddsText = (o: Odds) => ({ win: `回測勝率 ${Math.round(o.win)}%`, size: `賺的單平均 +${o.avgWin.toFixed(1)}R，賠的單平均 −${Math.abs(o.avgLoss).toFixed(1)}R` });
export const TF_TEXT: Record<string, string> = { '15m': '15 分鐘', '1h': '1 小時', '4h': '4 小時', '12h': '12 小時', '1d': '日線' };
/** 顯示用價格：小數照大小給，不用科學記號 */
export function fp(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p) || p <= 0) return '—';
  const d = p >= 10000 ? 1 : p >= 1000 ? 2 : p >= 100 ? 2 : p >= 1 ? 4 : Math.min(12, 3 - Math.floor(Math.log10(p)));
  return p.toFixed(d);
}
