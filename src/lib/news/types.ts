// 新聞功能的型別與 Redis 鍵（docs/superpowers/specs/2026-12-04-news-feed-design.md）。
// 新聞只是看盤資訊：不接策略、不擋單、不寫帳本。

export type Direction = 'bull' | 'bear' | 'neutral';
export type Impact = 'high' | 'medium' | 'low';

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  publishedAt: number;
  fetchedAt: number;
}

export interface NewsLabel {
  direction: Direction;
  impact: Impact;
  coins: string[];
  titleZh: string;
  summaryZh: string;
  labeledAt: number;
}

export interface NewsMeta {
  fetchedAt: number | null;
  fetchError: string;
  labeledAt: number | null;
  labelError: string;
  /** 各來源最後一次成功的時間 */
  sourceOk: Record<string, number>;
}

export interface NewsEntry extends NewsItem {
  label: NewsLabel | null;
}

export interface NewsResp {
  ok: boolean;
  reason?: string;
  items: NewsEntry[];
  meta: NewsMeta;
  now: number;
}

export const NEWS_KEYS = {
  items: 'news:items',
  labels: 'news:labels',
  meta: 'news:meta',
  push: (day: string) => `news:push:${day}`,
} as const;

export const HOUR = 3_600_000;
/** 保留 72 小時 */
export const KEEP_MS = 72 * HOUR;
/** 只收發布 48 小時內的 */
export const ACCEPT_MS = 48 * HOUR;
export const MAX_ITEMS = 150;
/** pending 一次給幾則、label 一次收幾筆 */
export const BATCH_MAX = 40;
