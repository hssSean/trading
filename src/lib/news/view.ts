// 新聞的畫面計算（純函數）：合併、首頁選 3 則、篩選、時間文字、status 行。
import { HOUR, type NewsEntry, type NewsItem, type NewsLabel, type NewsMeta } from './types';

export const DISCLAIMER = '標籤是 AI 對新聞內容的判讀，不是價格預測。研究端測過，消息面不能用來過濾 S3／S1 進場。';

// 用 hasOwn 查，id 叫 constructor 之類時不會誤判成已判讀
const labelOf = (labels: Record<string, NewsLabel>, id: string): NewsLabel | null =>
  Object.hasOwn(labels, id) ? labels[id] : null;

export function mergeNews(items: NewsItem[], labels: Record<string, NewsLabel>): NewsEntry[] {
  return items.map((x) => ({ ...x, label: labelOf(labels, x.id) }));
}

const RANK = { high: 0, medium: 1, low: 2 } as const;

export function homePicks(entries: NewsEntry[], now: number, n = 3): NewsEntry[] {
  const recent = entries.filter((e) => e.publishedAt >= now - 24 * HOUR);
  const labelled = recent
    .filter((e) => e.label)
    .sort((a, b) => RANK[a.label!.impact] - RANK[b.label!.impact] || b.publishedAt - a.publishedAt);
  const rest = recent.filter((e) => !e.label).sort((a, b) => b.publishedAt - a.publishedAt);
  return [...labelled, ...rest].slice(0, n);
}

export type NewsFilter = 'all' | 'high' | 'bull' | 'bear';

export function filterNews(entries: NewsEntry[], f: NewsFilter): NewsEntry[] {
  if (f === 'all') return entries;
  if (f === 'high') return entries.filter((e) => e.label?.impact === 'high');
  return entries.filter((e) => e.label?.direction === f);
}

export function ageText(ms: number): string {
  if (ms < 60_000) return '剛剛';
  if (ms < HOUR) return `${Math.floor(ms / 60_000)} 分鐘前`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} 小時前`;
  return `${Math.floor(ms / (24 * HOUR))} 天前`;
}

const since = (t: number | null, now: number) => (t == null ? '從未' : ageText(now - t));

export const labelStale = (m: NewsMeta, now: number) => m.labeledAt == null || now - m.labeledAt > 12 * HOUR;
export const fetchStale = (m: NewsMeta, now: number) => m.fetchedAt == null || now - m.fetchedAt > 2 * HOUR;

export function newsHeaderText(m: NewsMeta, now: number): string {
  return `抓取 ${since(m.fetchedAt, now)}・判讀 ${since(m.labeledAt, now)}${labelStale(m, now) ? ' ⚠ 判讀排程可能停了' : ''}`;
}

export function newsStatusLine(items: NewsItem[], labels: Record<string, NewsLabel>, m: NewsMeta, now: number): string {
  const unl = items.filter((x) => !Object.hasOwn(labels, x.id)).length;
  const warn = fetchStale(m, now) || labelStale(m, now) ? '⚠ ' : '';
  const errs = [m.fetchError, m.labelError].filter(Boolean).join('；');
  return `新聞  ${warn}抓取 ${since(m.fetchedAt, now)}，${items.length} 則（未判讀 ${unl}）；判讀 ${since(m.labeledAt, now)}${errs ? `｜${errs}` : ''}`;
}
