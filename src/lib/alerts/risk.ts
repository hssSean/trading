// 總風險：現在進行中的單全部碰到停損，一共虧多少。只算給人看，不擋單。
import type { Alert, RiskPrefs } from './types';

/** 有進場、還在進行的單。沒填金額的算在 unknown */
export function mineRisk(list: Alert[], skip?: string): { n: number; u: number; unknown: number } {
  const o = list.filter(a => a.id !== skip && !a.test && a.mine?.state === 'open');
  return { n: o.length, u: o.reduce((s, a) => s + (a.mine!.u ?? 0), 0), unknown: o.filter(a => !a.mine!.u).length };
}
/** 還在進行的推薦單（不管有沒有進場） */
export const openCount = (list: Alert[]) => {
  const o = list.filter(a => !a.test && !a.muted && a.state === 'open'), long = o.filter(a => a.side > 0).length;
  return { n: o.length, long, short: o.length - long };
};
export interface Level { u: number; pct: number | null; limit: number | null; over: boolean; each: number | null }
/** n 張一共虧 u：占資金幾 %、有沒有超過上限、要剛好不超過的話每張最多虧多少 */
export function level(u: number, n: number, p: RiskPrefs): Level {
  const limit = p.capital ? p.capital * p.maxPct / 100 : null;
  return { u, pct: p.capital ? u / p.capital * 100 : null, limit, over: limit !== null && u > limit + 1e-9, each: limit !== null && n > 0 ? limit / n : null };
}
/** 照最多會同時有幾張（私人設定裡的 many）來分：每張最多虧多少才不會超過上限 */
export const perTrade = (p: RiskPrefs, many?: number) => (p.capital && many ? p.capital * p.maxPct / 100 / many : null);
export const fu = (u: number) => (u >= 100 ? u.toFixed(0) : u >= 10 ? u.toFixed(1) : u.toFixed(2));
