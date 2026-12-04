// 新聞抓取：由 /api/analyze 每 30 分鐘呼叫一次（claimPeriodicSlot('news-fetch', 1800)）。
// 只抓 RSS、不判讀；判讀由 Claude 雲端排程透過 /api/news/pending、/api/news/label 做。
// 2026-12-04 實測：5 個來源都能抓，但 CoinDesk 偶爾回 Vercel 防機器人 HTML 頁（parseFeed 會 throw → 算失敗）。
import { parseFeed } from './parse';
import { parseVal, type NewsRedis } from './store';
import { ACCEPT_MS, KEEP_MS, MAX_ITEMS, NEWS_KEYS, type NewsItem } from './types';

export const NEWS_SOURCES: { name: string; url: string }[] = [
  { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
  { name: 'Fed', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
];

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

  const raw = await redis.get(NEWS_KEYS.items);
  const existing = raw == null ? [] : parseVal<NewsItem[]>(raw);
  const byId = new Map(existing.map((x) => [x.id, x]));
  let added = 0;
  for (const it of fresh) {
    if (it.publishedAt < now - ACCEPT_MS || it.publishedAt > now + 3_600_000 || byId.has(it.id)) continue;
    byId.set(it.id, it.publishedAt > now ? { ...it, publishedAt: now } : it); // 未來時間夾到現在
    added++;
  }
  const kept = Array.from(byId.values())
    .filter((x) => x.publishedAt >= now - KEEP_MS)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, MAX_ITEMS);
  const keptIds = new Set(kept.map((x) => x.id));
  const removed = existing.map((x) => x.id).filter((id) => !keptIds.has(id));

  await redis.set(NEWS_KEYS.items, JSON.stringify(kept));
  if (removed.length) await redis.hdel(NEWS_KEYS.labels, ...removed);
  await redis.hset(NEWS_KEYS.meta, { fetchedAt: now, fetchError: failed.length ? `失敗：${failed.join('、')}` : '', ...okFields });
  return { added, total: kept.length, failed };
}
