// DS：急跌反轉組合分數（1H；研究端 C:\trading_stratage\research\custom_ind\panel.py／combo.py，
// 試驗登記表 2026-12-02 第四輪多方通過）。只做模擬帳本前向驗證，不下單。
//
// 每小時收盤：前 50 幣池（當天）每個幣算 10 個特徵 → 對照 2020–22 分布的百分位（dsTable.ts）→
// 分數 = Σ 符號 ×（百分位 − 0.5）。分數 ≥ DS_HI（2020–22 前 0.5%）→ 下一根 1H 開盤做多，持有 24 小時後開盤平倉。
// 沒有止損；帳本需要 R，所以用名目止損 = 收盤 × (1 − 10%) 只算部位大小（每筆風險 1% ⇒ 名目 10% 權益）。
import { emaSpan, wilderAtr } from './ind';
import { COST, H, MIN_RISK_FRAC, idxOf, type Bar, type FundingPoint, type TradeSim } from './rules';
import { DS_HI, DS_TABLE } from './dsTable';

export { DS_HI };
export const DS_HOLD_H = 24;
export const DS_NOMINAL_STOP = 0.10;

/** 單幣特徵（第 i 根收盤時已知） */
export interface DsCoin { bars: Bar[]; raw1: number[]; raw4: number[]; raw24: number[]; vz4: number[]; rng: number[]; dema200: number[]; dhh: number[] }

export function dsCoinFeatures(bars: Bar[]): DsCoin {
  const n = bars.length;
  const h = bars.map(b => b.h), l = bars.map(b => b.l), c = bars.map(b => b.c);
  const lc = c.map(Math.log);
  const ret = (k: number) => lc.map((x, i) => (i >= k ? x - lc[i - k] : NaN));
  const lv = bars.map(b => Math.log(Math.max(b.qv ?? 0, 1)));
  // pandas rolling(168, min_periods=100).mean()/.std(ddof=1)，shift(1)：不含當根
  const vz = new Array<number>(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const a = Math.max(0, i - 168), w = lv.slice(a, i);
    if (w.length < 100) continue;
    const m = w.reduce((s, x) => s + x, 0) / w.length;
    const sd = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1));
    vz[i] = (lv[i] - m) / sd;
  }
  const vz4 = vz.map((_, i) => (i >= 3 ? (vz[i] + vz[i - 1] + vz[i - 2] + vz[i - 3]) / 4 : NaN));
  const a14 = wilderAtr(h, l, c, 14);
  const e200 = emaSpan(c, 200);
  const dhh = c.map((x, i) => (i >= 23 ? (x - Math.max(...h.slice(i - 23, i + 1))) / a14[i] : NaN));
  return { bars, raw1: ret(1), raw4: ret(4), raw24: ret(24), vz4,
    rng: h.map((x, i) => (x - l[i]) / a14[i]), dema200: c.map((x, i) => (x - e200[i]) / a14[i]), dhh };
}

/** 2020–22 分布的百分位（1001 點分位表線性內插；對應 numpy searchsorted/len） */
export function dsPct(feat: string, x: number): number {
  if (!Number.isFinite(x)) return 0.5;
  const q = DS_TABLE[feat].q;
  if (x <= q[0]) return 0;
  if (x >= q[q.length - 1]) return 1;
  let lo = 0, hi = q.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (q[m] < x) lo = m; else hi = m; }
  const step = 1 / (q.length - 1);
  return q[hi] === q[lo] ? lo * step : (lo + (x - q[lo]) / (q[hi] - q[lo])) * step;
}

export function dsScore(f: Record<string, number>): number {
  let s = 0;
  for (const [k, v] of Object.entries(DS_TABLE)) s += v.sign * (dsPct(k, f[k]) - 0.5);
  return s;
}

/** 最後一次已結算的資金費（結算時間 ≤ 收盤），× 1e4（bp） */
export function lastFundingBp(fund: FundingPoint[], closeT: number): number {
  let r = NaN;
  for (const x of fund) if (x.t <= closeT) r = x.rate; else break;
  return r * 1e4;
}

/** 進場 = entryT 那根 1H 開盤；出場 = entryT + 24H 那根開盤。netR 以名目風險計 */
export function simulateDS(opts: { entryT: number; stop: number; hourly: Bar[]; fund: FundingPoint[] }): TradeSim | null {
  const { entryT, stop, hourly, fund } = opts;
  const h0 = idxOf(hourly, entryT);
  if (h0 < 0) return null;
  const entry = hourly[h0].o;
  const risk = entry - stop;
  if (!Number.isFinite(risk) || risk <= entry * MIN_RISK_FRAC) return null;
  const xT = entryT + DS_HOLD_H * H;
  const xb = idxOf(hourly, xT);
  if (xb < 0) return { entry, risk, partial: false, partialT: null, exitT: NaN, exitPx: NaN, exitReason: 'open', grossR: NaN, netR: NaN, addR: null };
  const exitPx = hourly[xb].o, exitT = xT - H;
  const grossR = (exitPx - entry) / risk;
  let fr = 0;
  for (const x of fund) if (x.t > entryT && x.t < exitT + H) fr += x.rate;
  const netR = grossR - (2 * COST * entry + fr * entry) / risk;
  return { entry, risk, partial: false, partialT: null, exitT, exitPx, exitReason: 'time', grossR, netR, addR: null };
}
