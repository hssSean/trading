// 一單一句話：「做空 TAO，12/26 進場，還沒平倉。」（數字另外放在右邊）
import type { PfTrade } from './build';

const coinOf = (s: string) => s.replace(/USDT$/, '');
const md = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };

export function tradeSentence(t: Pick<PfTrade, 'symbol' | 'side' | 'entryT' | 'exitT' | 'status'>): string {
  const act = t.side === -1 ? '做空' : '做多';
  const tail = t.status === 'open' || !t.exitT ? '還沒平倉' : `${md(t.exitT)} 平倉`;
  return `${act} ${coinOf(t.symbol)}，${md(t.entryT)} 進場，${tail}。`;
}

/** 「今天賺 5.00U，總資金來到 603.63U」 */
export function overviewHeadline(dayAbs: number, total: number): string {
  const a = Math.abs(dayAbs);
  if (!Number.isFinite(dayAbs) || a < 0.005) return `今天沒有損益，總資金 ${total.toFixed(2)}U`;
  return dayAbs > 0 ? `今天賺 ${a.toFixed(2)}U，總資金來到 ${total.toFixed(2)}U` : `今天虧 ${a.toFixed(2)}U，總資金降到 ${total.toFixed(2)}U`;
}
