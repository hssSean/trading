import { describe, expect, it } from 'vitest';
import { runNewsFetch } from '@/lib/news/fetch';
import { NEWS_SOURCES } from '@/lib/news/sources';
import { NEWS_KEYS, type NewsItem } from '@/lib/news/types';
import { newsId } from '@/lib/news/parse';
import { parseMeta } from '@/lib/news/store';
import { FakeRedis } from './fixtures/newsFakeRedis';

const NOW = Date.parse('2026-12-05T08:00:00Z');
const H = 3_600_000;
const SRC = NEWS_SOURCES[0].name;
const rfc = (t: number) => new Date(t).toUTCString();
const feed = (items: { title: string; link: string; at: number }[]) =>
  `<rss version="2.0"><channel>${items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${rfc(i.at)}</pubDate></item>`).join('')}</channel></rss>`;

/** 指定的網址回指定內容，其餘來源回空 feed */
const fetcher = (byUrl: Record<string, string | Error>) => async (url: string) => {
  const v = byUrl[url] ?? '<rss version="2.0"><channel></channel></rss>';
  if (v instanceof Error) throw v;
  return v;
};

const item = (id: string, at: number, source = SRC): NewsItem =>
  ({ id, title: id, summary: '', link: `https://e.com/${id}`, source, publishedAt: at, fetchedAt: at });

describe('NEWS_SOURCES', () => {
  it('五個中文來源', () => {
    expect(NEWS_SOURCES.map(s => s.name)).toEqual(['動區動趨', '鏈新聞', '區塊客', 'Odaily', '深潮']);
    expect(NEWS_SOURCES.every(s => s.url.startsWith('https://'))).toBe(true);
  });
});

describe('parseMeta', () => {
  it('只收目前來源清單裡的 ok:<名稱>', () => {
    const m = parseMeta({ 'ok:CoinDesk': '1', [`ok:${NEWS_SOURCES[0].name}`]: '2' });
    expect(m.sourceOk).toEqual({ [NEWS_SOURCES[0].name]: 2 });
  });
});

describe('runNewsFetch', () => {
  it('新增 48 小時內的新聞、依時間新到舊、寫 meta', async () => {
    const r = new FakeRedis();
    const xml = feed([
      { title: '新', link: 'https://e.com/new', at: NOW - 1 * H },
      { title: '舊', link: 'https://e.com/old', at: NOW - 50 * H },
    ]);
    const res = await runNewsFetch(r, fetcher({ [NEWS_SOURCES[0].url]: xml }), NOW);
    expect(res).toEqual({ added: 1, total: 1, failed: [] });
    const saved = JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[];
    expect(saved.map(x => x.title)).toEqual(['新']);
    expect(saved[0].source).toBe(SRC);
    const meta = r.hashes.get(NEWS_KEYS.meta)!;
    expect(meta.get('fetchedAt')).toBe(String(NOW));
    expect(meta.get('fetchError')).toBe('');
    expect(meta.get(`ok:${SRC}`)).toBe(String(NOW));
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

  it('修剪超過 72 小時的', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('keep', NOW - 10 * H), item('gone', NOW - 73 * H)]));
    await runNewsFetch(r, fetcher({}), NOW);
    expect((JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[]).map(x => x.id)).toEqual(['keep']);
  });

  it('來源已不在清單的舊項目（例如舊的英文來源）被清掉', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('zh', NOW - H), item('en', NOW - H, 'CoinDesk'), item('fed', NOW - 2 * H, 'Fed')]));
    const res = await runNewsFetch(r, fetcher({}), NOW);
    expect((JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[]).map(x => x.id)).toEqual(['zh']);
    expect(res.total).toBe(1);
  });

  it('每個來源最多保留 30 則', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify(Array.from({ length: 160 }, (_, i) => item(`i${i}`, NOW - i * 60_000))));
    const res = await runNewsFetch(r, fetcher({}), NOW);
    expect(res.total).toBe(30);
  });

  it('快訊來源不會把慢來源擠掉', async () => {
    const r = new FakeRedis();
    const fast = NEWS_SOURCES[3].name;
    const slow = NEWS_SOURCES[2].name;
    r.kv.set(NEWS_KEYS.items, JSON.stringify([
      ...Array.from({ length: 60 }, (_, i) => item(`f${i}`, NOW - i * 60_000, fast)),
      item('s1', NOW - 20 * H, slow),
      item('s2', NOW - 21 * H, slow),
    ]));
    await runNewsFetch(r, fetcher({}), NOW);
    const saved = JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[];
    expect(saved.filter(x => x.source === fast)).toHaveLength(30);
    expect(saved.filter(x => x.source === slow)).toHaveLength(2);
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

  it('Redis 指令數 ≤ 3（get、set、hset）', async () => {
    const r = new FakeRedis();
    r.kv.set(NEWS_KEYS.items, JSON.stringify([item('gone', NOW - 80 * H), item('en', NOW - H, 'CoinDesk')]));
    await runNewsFetch(r, fetcher({}), NOW);
    expect(r.calls.length).toBeLessThanOrEqual(3);
  });

  it('未來時間（1 小時內）夾到現在，不會永遠排第一', async () => {
    const r = new FakeRedis();
    const xml = feed([{ title: 'future', link: 'https://e.com/future', at: NOW + 30 * 60_000 }]);
    await runNewsFetch(r, fetcher({ [NEWS_SOURCES[0].url]: xml }), NOW);
    const saved = JSON.parse(r.kv.get(NEWS_KEYS.items)!) as NewsItem[];
    expect(saved[0].publishedAt).toBe(NOW);
  });
});
