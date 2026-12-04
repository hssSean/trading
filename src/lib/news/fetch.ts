// 新聞抓取：由 /api/analyze 每 30 分鐘呼叫一次（claimPeriodicSlot('news-fetch', 1800)）。
// 只抓中文加密媒體的 RSS（來源在 sources.ts），不判讀、不翻譯。
// 來源已不在清單的舊項目（例如 2026-12-04 版的英文來源）在合併時丟掉。
import { parseFeed } from './parse';
import { NEWS_SOURCES } from './sources';
import { parseVal, type NewsRedis } from './store';
import { ACCEPT_MS, KEEP_MS, MAX_ITEMS, MAX_PER_SOURCE, NEWS_KEYS, type NewsItem } from './types';

export async function httpFetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8_000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; crypto-trader-news/1.0)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
    },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export interface FetchResult { added: number; total: number; failed: string[] }

/** 每輪 Redis 指令：GET items、SET items、HSET meta（全部失敗時只有 HSET meta） */
export async function runNewsFetch(
  redis: NewsRedis,
  fetchText: (url: string) => Promise<string>,
  now: number,
): Promise<FetchResult> {
  const settled = await Promise.allSettled(NEWS_SOURCES.map(async (s) => parseFeed(await fetchText(s.url), s.name, now)));
  const failed: string[] = [];
  const fresh: NewsItem[] = [];
  const okFields: Record<string, number> = {};
  settled.forEach((r, i) => {
    const name = NEWS_SOURCES[i].name;
    if (r.status === 'fulfilled') { fresh.push(...r.value); okFields[`ok:${name}`] = now; }
    else { failed.push(name); console.error(`[news] ${name} failed: ${String(r.reason).slice(0, 120)}`); }
  });

  if (failed.length === NEWS_SOURCES.length) {
    await redis.hset(NEWS_KEYS.meta, { fetchError: '全部來源失敗' });
    return { added: 0, total: -1, failed };
  }

  const names = new Set(NEWS_SOURCES.map((s) => s.name));
  const raw = await redis.get(NEWS_KEYS.items);
  const existing = (raw == null ? [] : parseVal<NewsItem[]>(raw)).filter((x) => names.has(x.source));
  const byId = new Map(existing.map((x) => [x.id, x]));
  let added = 0;
  for (const it of fresh) {
    if (it.publishedAt < now - ACCEPT_MS || it.publishedAt > now + 3_600_000 || byId.has(it.id)) continue;
    byId.set(it.id, it.publishedAt > now ? { ...it, publishedAt: now } : it); // 未來時間夾到現在
    added++;
  }
  // 先依來源各留最新 MAX_PER_SOURCE 則（快訊來源不擠掉慢來源），再合併排序，總數仍有 MAX_ITEMS 保險
  const bySource = new Map<string, NewsItem[]>();
  for (const x of Array.from(byId.values()).filter((x) => x.publishedAt >= now - KEEP_MS).sort((a, b) => b.publishedAt - a.publishedAt)) {
    const list = bySource.get(x.source) ?? [];
    if (list.length < MAX_PER_SOURCE) list.push(x);
    bySource.set(x.source, list);
  }
  const kept = Array.from(bySource.values()).flat().sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_ITEMS);

  await redis.set(NEWS_KEYS.items, JSON.stringify(kept));
  await redis.hset(NEWS_KEYS.meta, { fetchedAt: now, fetchError: failed.length ? `失敗：${failed.join('、')}` : '', ...okFields });
  return { added, total: kept.length, failed };
}
