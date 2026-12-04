// 新聞的 Redis 存取。邏輯只依賴 NewsRedis 這個小介面，測試用 tests/fixtures/newsFakeRedis.ts。
import type { Redis } from '@upstash/redis';
import { NEWS_SOURCES } from './sources';
import { NEWS_KEYS, type NewsItem, type NewsMeta } from './types';

export interface NewsRedis {
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<unknown>;
  hgetall(key: string): Promise<Record<string, unknown> | null>;
  hset(key: string, obj: Record<string, string | number>): Promise<unknown>;
}

export function newsRedisFrom(r: Redis): NewsRedis {
  return {
    get: (k) => r.get(k),
    set: (k, v) => r.set(k, v),
    hgetall: (k) => r.hgetall<Record<string, unknown>>(k),
    hset: (k, o) => r.hset(k, o),
  };
}

/** Upstash 會自動把 JSON 字串解開；測試的假 Redis 不會。兩種都吃。 */
export const parseVal = <T,>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export function parseMeta(raw: Record<string, unknown> | null): NewsMeta {
  const m = raw ?? {};
  const sourceOk: Record<string, number> = {};
  const names = new Set(NEWS_SOURCES.map((s) => s.name));
  for (const [k, v] of Object.entries(m)) {
    // 只收目前來源清單裡的（舊版英文來源的 ok:CoinDesk 等不留）
    if (k.startsWith('ok:') && names.has(k.slice(3))) { const n = num(v); if (n != null) sourceOk[k.slice(3)] = n; }
  }
  return {
    fetchedAt: num(m.fetchedAt),
    fetchError: m.fetchError == null ? '' : String(m.fetchError),
    sourceOk,
  };
}

/** 每次 2 個指令：GET items、HGETALL meta */
export async function loadNews(redis: NewsRedis): Promise<{ items: NewsItem[]; meta: NewsMeta }> {
  const [rawItems, rawMeta] = await Promise.all([
    redis.get(NEWS_KEYS.items),
    redis.hgetall(NEWS_KEYS.meta),
  ]);
  const items = rawItems == null ? [] : parseVal<NewsItem[]>(rawItems);
  return { items: Array.isArray(items) ? items : [], meta: parseMeta(rawMeta) };
}
