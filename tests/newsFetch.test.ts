import { describe, expect, it } from 'vitest';
import { NEWS_SOURCES, runNewsFetch } from '@/lib/news/fetch';
import { NEWS_KEYS, type NewsItem } from '@/lib/news/types';
import { newsId } from '@/lib/news/parse';
import { FakeRedis } from './fixtures/newsFakeRedis';

const NOW = Date.parse('2026-12-04T08:00:00Z');
const H = 3_600_000;
const rfc = (t: number) => new Date(t).toUTCString();
const feed = (items: { title: string; link: string; at: number }[]) =>
  `<rss version="2.0"><channel>${items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${rfc(i.at)}</pubDate></item>`).join('')}</channel></rss>`;

/** 第一個來源回 feedXml，其餘來源回空 feed */
const fetcher = (byUrl: Record<string, string | Error>) => async (url: string) => {
  const v = byUrl[url] ?? '<rss version="2.0"><channel></channel></rss>';
  if (v instanceof Error) throw v;
  return v;
};

const item = (id: string, at: number): NewsItem => ({ id, title: id, summary: '', link: `https://e.com/${id}`, source: 'Old', publishedAt: at, fetchedAt: at });

describe('runNewsFetch', () => {
  it('新增 48 小時內的新聞、依時間新到舊、寫 meta', async () => {
    const r = new FakeRedis();
    const xml = feed([
      { title: 'new', link: 'https://e.com/new', at: NOW - 1 * H },
      { title: 'old', link: 'https://e.com/old', at: NOW - 50 * H },
    ]);
    const res = await runNewsFetch(r, fetcher({ [NEWS_SOURCES[0].url]: xml }), NOW);
    expect(res).toEqual({ added: 1, total: 1, failed: [] });
    const saved = JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[];
    expect(saved.map(x => x.title)).toEqual(['new']);
    const meta = r.hashes.get(NEWS_KEYS.meta)!;
    expect(meta.get('fetchedAt')).toBe(String(NOW));
    expect(meta.get('fetchError')).toBe('');
    expect(meta.get(`ok:${NEWS_SOURCES[0].name}`)).toBe(String(NOW));
  });

  it('已存在的 id 不重收、不覆蓋', async () => {
    const r = new FakeRedis();
    const id = newsId('https://e.com/dup');
    r.kv.set(NEWS_KEYS.items, JSON.stringify([{ ...item(id, NOW - 2 * H), title: 'original' }]));
    const xml = feed([{ title: 'changed', link: 'https://e.com/dup', at: NOW - 2 * H }]);
    const res = await runNewsFetch(r, fetcher({ [NEWS_SOURCES[0].url]: xml }), NOW);
    expect(res.added).toBe(0);
    expect(JSON.parse(r.kv.get(NEWS_KEYS.items)!)[0].title).toBe('original');
  });

  it('修剪超過 72 小時的，並刪掉它們的 label', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('keep', NOW - 10 * H), item('gone', NOW - 73 * H)]));
    await r.hset(NEWS_KEYS.labels, { keep: '{}', gone: '{}' });
    await runNewsFetch(r, fetcher({}), NOW);
    expect((JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[]).map(x => x.id)).toEqual(['keep']);
    expect(Array.from(r.hashes.get(NEWS_KEYS.labels)!.keys())).toEqual(['keep']);
  });

  it('最多保留 150 則', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify(Array.from({ length: 160 }, (_, i) => item(`i${i}`, NOW - i * 60_000))));
    const res = await runNewsFetch(r, fetcher({}), NOW);
    expect(res.total).toBe(150);
  });

  it('單一來源失敗不影響其他，記在 fetchError', async () => {
    const r = new FakeRedis();
    const xml = feed([{ title: 'ok', link: 'https://e.com/ok', at: NOW - H }]);
    const res = await runNewsFetch(r, fetcher({
      [NEWS_SOURCES[0].url]: new Error('HTTP 403'),
      [NEWS_SOURCES[1].url]: xml,
    }), NOW);
    expect(res.failed).toEqual([NEWS_SOURCES[0].name]);
    expect(res.added).toBe(1);
    expect(r.hashes.get(NEWS_KEYS.meta)!.get('fetchError')).toContain(NEWS_SOURCES[0].name);
  });

  it('全部來源失敗：items 不動，只寫 fetchError', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('a', NOW - H)]));
    const all = Object.fromEntries(NEWS_SOURCES.map(s => [s.url, new Error('down')]));
    const res = await runNewsFetch(r, fetcher(all), NOW);
    expect(res.failed).toHaveLength(NEWS_SOURCES.length);
    expect(r.calls).not.toContain(`set ${NEWS_KEYS.items}`);
    expect(r.hashes.get(NEWS_KEYS.meta)!.get('fetchError')).toBe('全部來源失敗');
  });

  it('Redis 指令數 ≤ 4（get、set、hdel、hset）', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('gone', NOW - 80 * H)]));
    await runNewsFetch(r, fetcher({}), NOW);
    expect(r.calls.length).toBeLessThanOrEqual(4);
  });

  it('未來時間（1 小時內）夾到現在，不會永遠排第一', async () => {
    const r = new FakeRedis();
    const xml = feed([{ title: 'future', link: 'https://e.com/future', at: NOW + 30 * 60_000 }]);
    await runNewsFetch(r, fetcher({ [NEWS_SOURCES[0].url]: xml }), NOW);
    const saved = JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[];
    expect(saved[0].publishedAt).toBe(NOW);
  });
});
