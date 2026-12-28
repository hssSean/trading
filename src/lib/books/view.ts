// 新九本模擬帳的畫面計算（純函數，有單元測試）。
import type { CurvePoint } from '@/lib/portfolio/build';
import type { Book, BookTrade, NineData } from './types';

/** 每晚更新、行情慢一天，正常最多落後約 37 小時；超過 62 小時（漏了一晚以上）才提醒 */
export const STALE_MS = 62 * 3_600_000;

/** 內容不對就當成讀不到，不要畫出一半的畫面 */
export function parseNine(x: unknown): NineData | null {
  const d = x as NineData | null;
  if (!d || d.v !== 1 || ![d.books, d.trades, d.baskets, d.warnings, d.groups, d.howto].every(Array.isArray)) return null;
  if (!d.strategies || !d.basketInfo || ![d.until, d.start, d.startCapital].every(Number.isFinite)) return null;
  if (!d.books.every(b => typeof b.key === 'string' && Number.isFinite(b.capital) && Array.isArray(b.curve) && Array.isArray(b.byStrat) && Array.isArray(b.rules))) return null;
  return d.trades.every(t => d.strategies[t.s] && t.b && Array.isArray(t.why)) && d.books.every(b => b.byStrat.every(s => d.strategies[s.s])) ? d : null;
}

export const hasTrades = (d: NineData) => d.trades.length > 0 || d.baskets.length > 0;
export const booksIn = (d: NineData, keys: string[]): Book[] => keys.map(k => d.books.find(b => b.key === k)).filter((b): b is Book => !!b);

export function staleHours(d: NineData, now: number): number | null {
  const age = now - Math.max(d.until, d.start);
  return age > STALE_MS ? Math.floor(age / 3_600_000) : null;
}

/** 某一本帳的單：新的在前（資料已排好） */
export const tradesOf = (d: NineData, k: string): BookTrade[] => d.trades.filter(t => t.b[k] != null);

export interface BookFilter { s: string; status: 'all' | 'open' | 'done' }
export const filterBookTrades = (ts: BookTrade[], f: BookFilter) =>
  ts.filter(t => (f.s === 'all' || t.s === f.s) && (f.status === 'all' || (f.status === 'open') === t.open));

export const curveOf = (b: Book, d: NineData): CurvePoint[] =>
  (b.curve.length ? b.curve : [[d.start, d.startCapital]] as [number, number][]).map(([t, equity]) => ({ t, equity }));

/** 小曲線共用同一個刻度，才能直接比高低 */
export function sharedRange(books: Book[], cap: number): [number, number] {
  const v = books.flatMap(b => b.curve.map(p => p[1])).concat(cap);
  const lo = Math.min(...v), hi = Math.max(...v);
  return hi > lo ? [lo, hi] : [cap - 1, cap + 1];
}

/** 出場規則：這單用的是另一種出場，還是原本的 */
export const exitRule = (d: NineData, t: BookTrade) => (t.new ? d.strategies[t.s]?.exitNew : undefined) ?? d.strategies[t.s]?.exit ?? '';

/** 每單損益相加（有籃子的再加籃子）應該等於資金變化；對不上時畫面要提醒 */
export function bookGap(d: NineData, b: Book): number {
  const u = tradesOf(d, b.key).reduce((a, t) => a + (t.b[b.key]?.[0] ?? 0), 0) + (b.basket ? d.baskets.reduce((a, x) => a + x.u, 0) : 0);
  return b.capital - d.startCapital - u;
}
