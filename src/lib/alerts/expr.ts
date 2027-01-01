// 通用的 K 線計算式。式子是 JSON，例如 ["lt",["c"],["sma",["c"],20]]；每個式子算出一條和 K 線等長的數列（真假 = 1/0，算不出來 = NaN）。
// 規則本身不在這裡：它們是私人資料。這裡只有加減、比較、均線、高低點這些一般計算。
import type { Bars, Tf } from './types';

export type Expr = number | [string, ...(Expr | string)[]];
export interface Ctx {
  bars: Bars;
  /** 換到別的週期算：回傳那個週期的環境，和「這根 K 收盤時，那個週期最後一根收完的是第幾根」 */
  other?: (tf: Tf) => { ctx: Ctx; idx: (i: number) => number };
  /** 每日數值、全市場比例、別的幣的每日數值；給一個數或一條數列 */
  day?: (name: string, sym?: string) => number | ArrayLike<number>;
  share?: (name: string) => number | ArrayLike<number>;
  /** 已結算的資金費率（時間、費率），時間由舊到新 */
  fund?: { t: ArrayLike<number>; r: ArrayLike<number> };
  /** 初篩用的現價與 24 小時成交額 */
  last?: number; q24?: number;
}
type S = Float64Array;
const TF_MS: Record<Tf, number> = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '12h': 43_200_000, '1d': 86_400_000 };
export const tfMs = (tf: Tf) => TF_MS[tf];

const full = (n: number, v: number): S => new Float64Array(n).fill(v);
const spread = (x: number | ArrayLike<number>, n: number): S => (typeof x === 'number' ? full(n, x) : Float64Array.from(x));

/** 滾動最大／最小（含這根）；n = 0 是從頭到現在。NaN 跳過 */
function roll(x: S, n: number, max: boolean): S {
  const out = full(x.length, NaN), q: number[] = [];
  for (let i = 0; i < x.length; i++) {
    if (n > 0) while (q.length && q[0] <= i - n) q.shift();
    if (!Number.isNaN(x[i])) {
      while (q.length && (max ? x[q[q.length - 1]] <= x[i] : x[q[q.length - 1]] >= x[i])) q.pop();
      q.push(i);
    }
    if (q.length) out[i] = x[q[0]];
  }
  return out;
}
function since(x: S, n: number, max: boolean): S {
  const out = full(x.length, NaN);
  for (let i = n - 1; i < x.length; i++) { let k = i - n + 1; for (let j = k + 1; j <= i; j++) if (max ? x[j] > x[k] : x[j] < x[k]) k = j; out[i] = i - k; }
  return out;
}
function mean(x: S, n: number, sum: boolean): S {
  const out = full(x.length, NaN);
  let s = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) { s = 0; k = 0; continue; }
    s += x[i]; k++;
    if (k > n) { s -= x[i - n]; k = n; }
    if (k === n) out[i] = sum ? s : s / n;
  }
  return out;
}
function smooth(x: S, a: number, min: number): S {
  const out = full(x.length, NaN);
  let y = NaN, k = 0;
  for (let i = 0; i < x.length; i++) {
    if (!Number.isNaN(x[i])) { y = k ? y + a * (x[i] - y) : x[i]; k++; }
    if (k >= min) out[i] = y;
  }
  return out;
}
function trueRange(b: Bars): S {
  const out = new Float64Array(b.c.length);
  for (let i = 0; i < out.length; i++) {
    const p = i ? b.c[i - 1] : NaN, r = b.h[i] - b.l[i];
    out[i] = Number.isNaN(p) ? r : Math.max(r, Math.abs(b.h[i] - p), Math.abs(b.l[i] - p));
  }
  return out;
}
/** 這根在最近 n 根裡的百分位（0–1），至少要 min 根 */
function rank(x: S, n: number, min: number): S {
  const out = full(x.length, NaN);
  for (let i = 0; i < x.length; i++) {
    let below = 0, same = 0, k = 0;
    for (let j = Math.max(0, i - n + 1); j <= i; j++) if (!Number.isNaN(x[j])) { k++; if (x[j] < x[i]) below++; else if (x[j] === x[i]) same++; }
    if (k >= min && !Number.isNaN(x[i])) out[i] = (below + (same + 1) / 2) / k;
  }
  return out;
}

const BIN: Record<string, (a: number, b: number) => number> = {
  add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b,
  lt: (a, b) => (a < b ? 1 : 0), gt: (a, b) => (a > b ? 1 : 0), le: (a, b) => (a <= b ? 1 : 0), ge: (a, b) => (a >= b ? 1 : 0),
};
const PRICE = new Set(['o', 'h', 'l', 'c', 'qv']);

export function evalExpr(e: Expr, x: Ctx, memo: Map<string, S> = new Map()): S {
  const n = x.bars.c.length;
  if (typeof e === 'number') return full(n, e);
  if (!Array.isArray(e) || typeof e[0] !== 'string') throw new Error('看不懂的計算式');
  const key = JSON.stringify(e), hit = memo.get(key);
  if (hit) return hit;
  const [op, ...a] = e;
  const v = (i: number) => evalExpr(a[i] as Expr, x, memo);
  const num = (i: number, dflt?: number) => { const q = a[i] ?? dflt; if (typeof q !== 'number') throw new Error(`${op} 要數字`); return q; };
  let out: S;
  if (PRICE.has(op)) out = Float64Array.from(x.bars[op as 'c']);
  else if (op in BIN) { const p = v(0), q = v(1), f = BIN[op]; out = p.map((z, i) => f(z, q[i])); }
  else switch (op) {
    case 'and': { const p = a.map((_, i) => v(i)); out = full(n, 1).map((_, i) => (p.every(s => s[i] > 0) ? 1 : 0)); break; }
    case 'or': { const p = a.map((_, i) => v(i)); out = full(n, 0).map((_, i) => (p.some(s => s[i] > 0) ? 1 : 0)); break; }
    case 'not': out = v(0).map(z => (z > 0 ? 0 : 1)); break;
    case 'if': { const c = v(0), p = v(1), q = v(2); out = c.map((z, i) => (z > 0 ? p[i] : q[i])); break; }
    case 'abs': out = v(0).map(Math.abs); break;
    case 'sqrt': out = v(0).map(Math.sqrt); break;
    // 兩個裡小的／大的；有一個算不出來就用另一個
    case 'min2': case 'max2': { const p = v(0), q = v(1), f = op === 'min2' ? Math.min : Math.max; out = p.map((z, i) => (Number.isNaN(z) ? q[i] : Number.isNaN(q[i]) ? z : f(z, q[i]))); break; }
    case 'lag': { const p = v(0), k = num(1); out = full(n, NaN); for (let i = k; i < n; i++) out[i] = p[i - k]; break; }
    case 'max': out = roll(v(0), num(1), true); break;
    case 'min': out = roll(v(0), num(1), false); break;
    // 最近 n 根裡最高／最低那根離現在幾根（一樣高就算比較早的那根）
    case 'sinceMax': out = since(v(0), num(1), true); break;
    case 'sinceMin': out = since(v(0), num(1), false); break;
    case 'sum': out = mean(v(0), num(1), true); break;
    case 'sma': out = mean(v(0), num(1), false); break;
    case 'ema': out = smooth(v(0), 2 / (num(1) + 1), num(1)); break;
    case 'atr': out = smooth(trueRange(x.bars), 1 / num(0), num(0)); break;
    case 'rank': out = rank(v(0), num(1), num(2, 1)); break;
    // 條件成立，而且從上次「重置」之後是第一次
    case 'fresh': { const ev = v(0), rs = v(1); let used = false; out = full(n, 0); for (let i = 0; i < n; i++) { if (rs[i] > 0) used = false; if (ev[i] > 0) { if (!used) out[i] = 1; used = true; } } break; }
    case 'count': { const c = x.bars.c; let k = 0; out = full(n, 0).map((_, i) => (Number.isNaN(c[i]) ? k : ++k)); break; }
    case 'tf': {
      if (!x.other) throw new Error('沒有別的週期');
      const o = x.other(a[0] as Tf), s = evalExpr(a[1] as Expr, o.ctx, new Map());
      out = full(n, NaN); for (let i = 0; i < n; i++) { const j = o.idx(i); if (j >= 0) out[i] = s[j]; }
      break;
    }
    case 'day': out = spread(x.day ? x.day(a[0] as string, a[1] as string | undefined) : NaN, n); break;
    case 'share': out = spread(x.share ? x.share(a[0] as string) : NaN, n); break;
    // 最近 k 次已結算資金費率的平均；第二個參數 1 = 收盤同一刻結算的也算
    case 'fund': {
      const f = x.fund, k = num(0), inc = num(1, 0); out = full(n, NaN);
      if (!f) break;
      const step = n > 1 ? x.bars.t[1] - x.bars.t[0] : 0;
      let j = 0;
      for (let i = 0; i < n; i++) {
        const end = x.bars.t[i] + step + (inc ? 30_000 : -1);
        while (j < f.t.length && f.t[j] <= end) j++;
        if (j >= k) { let s = 0; for (let m = j - k; m < j; m++) s += f.r[m]; out[i] = s / k; }
      }
      break;
    }
    // 最後一根所在的那個 UTC 日（用收盤時間看）= 1，之前的 = 0：每日數值換日的時候用
    case 'today': { const t = x.bars.t, step = n > 1 ? Math.min(t[n - 1] - t[n - 2], t[1] - t[0]) : 0, D = 86_400_000, d = Math.floor((t[n - 1] + step) / D) * D; out = full(n, 0).map((_, i) => (t[i] + step >= d ? 1 : 0)); break; }
    case 'last': out = full(n, x.last ?? NaN); break;
    case 'q24': out = full(n, x.q24 ?? NaN); break;
    default: throw new Error(`沒有這種計算：${op}`);
  }
  memo.set(key, out);
  return out;
}

/** 把小週期 K 線合成大週期（UTC 對齊，只留完整的） */
export function resample(b: Bars, from: Tf, to: Tf): Bars {
  const k = TF_MS[to] / TF_MS[from], out: Bars = { t: [], o: [], h: [], l: [], c: [], qv: [] };
  for (let i = 0; i < b.t.length;) {
    if (b.t[i] % TF_MS[to] !== 0) { i++; continue; }
    const j = i + k;
    if (j > b.t.length || b.t[j - 1] !== b.t[i] + (k - 1) * TF_MS[from]) { i++; continue; }
    out.t.push(b.t[i]); out.o.push(b.o[i]); out.c.push(b.c[j - 1]);
    out.h.push(Math.max(...b.h.slice(i, j))); out.l.push(Math.min(...b.l.slice(i, j))); out.qv.push(b.qv.slice(i, j).reduce((p, q) => p + q, 0));
    i = j;
  }
  return out;
}
/** 別的週期接上來：idx(i) = 第 i 根收盤時，已收完的最後一根 */
export function linkTf(base: Bars, tf: Tf, bars: Bars, btf: Tf, rest: Omit<Ctx, 'bars'>): { ctx: Ctx; idx: (i: number) => number } {
  const step = TF_MS[tf], own = TF_MS[btf];
  const map = new Map(bars.t.map((t, i) => [t, i]));
  return { ctx: { ...rest, bars }, idx: i => { const end = base.t[i] + own; return map.get(Math.floor(end / step) * step - step) ?? -1; } };
}
/** 事件去重：成立後 k 根內再成立不算（也不重新計時） */
export function dedupe(ev: ArrayLike<number>, k: number): boolean[] {
  const out: boolean[] = []; let last = -Infinity;
  for (let i = 0; i < ev.length; i++) { const y = ev[i] > 0 && i - last >= k; if (y) last = i; out.push(y); }
  return out;
}
