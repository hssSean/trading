// 新聞功能的型別與 Redis 鍵（docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md）。
// 新聞只是看盤資訊：不接策略、不擋單、不寫帳本。來源是中文加密媒體，不判讀、不翻譯、不推播。

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  publishedAt: number;
  fetchedAt: number;
}

export interface NewsMeta {
  fetchedAt: number | null;
  fetchError: string;
  /** 各來源最後一次成功的時間 */
  sourceOk: Record<string, number>;
}

export interface NewsResp {
  ok: boolean;
  reason?: string;
  items: NewsItem[];
  meta: NewsMeta;
  now: number;
}

export const NEWS_KEYS = {
  items: 'news:items',
  meta: 'news:meta',
} as const;

export const HOUR = 3_600_000;
/** 保留 72 小時 */
export const KEEP_MS = 72 * HOUR;
/** 只收發布 48 小時內的 */
export const ACCEPT_MS = 48 * HOUR;
export const MAX_ITEMS = 150;
/** 每個來源最多保留幾則；快訊來源不會把慢來源擠掉。5 個來源 × 30 = 150 */
export const MAX_PER_SOURCE = 30;
