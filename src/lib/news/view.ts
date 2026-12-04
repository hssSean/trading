// 新聞的畫面計算（純函數）：首頁選 3 則、依來源篩選、時間文字、status 行。
import { HOUR, type NewsItem, type NewsMeta } from './types';

export const DISCLAIMER = '新聞僅供參考。研究端測過，消息面不能用來過濾 S3／S1 進場。';

/** 首頁「今日要聞」：24 小時內最新 n 則 */
export function homePicks(items: NewsItem[], now: number, n = 3): NewsItem[] {
  return items
    .filter((e) => e.publishedAt >= now - 24 * HOUR)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, n);
}

/** source = 'all' 或來源名稱（NEWS_SOURCES 的 name） */
export function filterNews(items: NewsItem[], source: string): NewsItem[] {
  return source === 'all' ? items : items.filter((e) => e.source === source);
}

export function ageText(ms: number): string {
  if (ms < 60_000) return '剛剛';
  if (ms < HOUR) return `${Math.floor(ms / 60_000)} 分鐘前`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} 小時前`;
  return `${Math.floor(ms / (24 * HOUR))} 天前`;
}

const since = (t: number | null, now: number) => (t == null ? '從未' : ageText(now - t));

export const fetchStale = (m: NewsMeta, now: number) => m.fetchedAt == null || now - m.fetchedAt > 2 * HOUR;

export function newsHeaderText(m: NewsMeta, now: number): string {
  return `抓取 ${since(m.fetchedAt, now)}${fetchStale(m, now) ? ' ⚠ 抓取可能停了' : ''}`;
}

export function newsStatusLine(items: NewsItem[], m: NewsMeta, now: number): string {
  const warn = fetchStale(m, now) ? '⚠ ' : '';
  return `新聞  ${warn}抓取 ${since(m.fetchedAt, now)}，${items.length} 則${m.fetchError ? `｜${m.fetchError}` : ''}`;
}
