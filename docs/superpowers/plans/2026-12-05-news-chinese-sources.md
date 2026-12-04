# 新聞改抓中文媒體 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新聞來源換成 5 個中文加密媒體 RSS，拿掉 AI 判讀（利多／利空、判讀 API、推播、密鑰），畫面只顯示標題、來源、時間、摘要。

**Architecture:** 抓取流程不變（`/api/analyze` 帳本工作之後每 30 分鐘、`runNewsFetch` 寫 Redis `news:items`），只換來源清單、合併時丟掉不在清單的舊來源、拿掉 labels。判讀路徑（pending／label 路由、validate／label／auth）整個刪除。UI 拿掉方向標籤，`/news` 改成依來源篩選。

**Tech Stack:** Next.js 14 App Router、TypeScript、Upstash Redis、fast-xml-parser（既有）、vitest。

規格：`docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md`

## Global Constraints

- 所有檔案 UTF-8；註解、UI 文字用繁體中文。
- 新聞**不接策略、不擋單、不寫帳本、不判讀、不翻譯、不推播**；抓取失敗不能影響 `runS3S1Jobs`（`src/app/api/analyze/route.ts` 的新聞區塊位置與條件不動）。
- 來源（名稱＝`source` 欄位，照抄）：動區動趨 `https://www.blocktempo.com/feed/`、鏈新聞 `https://abmedia.io/feed`、區塊客 `https://blockcast.it/feed/`、Odaily `https://rss.odaily.news/rss/newsflash`、深潮 `https://www.techflowpost.com/rss.aspx`。簡體照原樣顯示，不轉繁體。
- Redis 鍵只剩 `news:items`（JSON 陣列字串）、`news:meta`（hash）。每輪抓取 Redis 指令 ≤ 3（GET、SET、HSET）；`/api/news` 每次 2 個（GET、HGETALL）。
- 保留 72 小時、最多 150 則；只收發布 48 小時內的；RSS 連結只收 http(s)（`parse.ts` 既有，不動）。
- 抓取超過 2 小時標 ⚠。
- 免責文字（`/news` 頁尾，照抄）：「新聞僅供參考。研究端測過，消息面不能用來過濾 S3／S1 進場。」
- `tests/newsParse.test.ts` 與 `src/lib/news/parse.ts` 裡的 `\uFEFF` 是**跳脫文字**（反斜線＋u＋FEFF）。不要改那兩行；Edit 工具與 sed 都曾把它改壞。
- 本機跑 vitest 一律用 **PowerShell**，在 `C:\tradding_app`（Git Bash 會載入兩份模組，所有測試報 `Cannot read properties of undefined (reading 'config')`）。
- commit 訊息結尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## File Structure

| 檔案 | 動作 | 職責 |
|---|---|---|
| `src/lib/news/sources.ts` | 新增 | 來源清單 `NEWS_SOURCES`（前端篩選也用，所以不放在會載入 XML 解析器的 fetch.ts） |
| `src/lib/news/types.ts` | 改 | 刪判讀型別與鍵 |
| `src/lib/news/store.ts` | 改 | `NewsRedis` 只剩 get／set／hgetall／hset；`loadNews` 只讀 items＋meta |
| `src/lib/news/fetch.ts` | 改 | 用 sources.ts；丟掉舊來源；不再 HDEL labels |
| `src/lib/news/view.ts` | 改 | 首頁 3 則、依來源篩選、頁首與 status 文字、新免責文字 |
| `src/app/api/news/route.ts` | 改 | 不合併標籤 |
| `src/components/news/NewsCards.tsx` | 改 | 刪 `DirTag`；`NewsRow`、`TodayNewsCard` 用 `NewsItem` |
| `src/app/news/page.tsx` | 改 | 依來源篩選 |
| `src/app/page.tsx` | 改 | `TodayNewsCard` 的 prop 改名 `items` |
| `scripts/status.ts` | 改 | `newsStatusLine` 新簽名 |
| `src/app/api/analyze/route.ts` | 改 | 只改檔頭第 9 行註解 |
| `tests/fixtures/newsFakeRedis.ts` | 改 | 刪 hdel／incr／expire／ttl |
| `tests/newsFetch.test.ts`、`tests/newsView.test.ts`、`tests/newsParse.test.ts` | 改 | 見各步驟 |
| `src/app/api/news/pending/route.ts`、`src/app/api/news/label/route.ts`、`src/lib/news/validate.ts`、`src/lib/news/label.ts`、`src/lib/news/auth.ts`、`tests/newsValidate.test.ts`、`tests/newsLabel.test.ts`、`docs/news-labeler-prompt.md` | 刪除 | 判讀路徑 |
| `CLAUDE.md`、`.env.local.example` | 改 | Task 2 |

---

### Task 1: 換中文來源、刪判讀路徑、UI 改成只顯示新聞

**Files:**
- Create: `src/lib/news/sources.ts`
- Modify: `src/lib/news/types.ts`, `src/lib/news/store.ts`, `src/lib/news/fetch.ts`, `src/lib/news/view.ts`, `src/app/api/news/route.ts`, `src/components/news/NewsCards.tsx`, `src/app/news/page.tsx`, `src/app/page.tsx:45`, `scripts/status.ts:138`, `src/app/api/analyze/route.ts:9`, `tests/fixtures/newsFakeRedis.ts`
- Delete: `src/app/api/news/pending/route.ts`, `src/app/api/news/label/route.ts`, `src/lib/news/validate.ts`, `src/lib/news/label.ts`, `src/lib/news/auth.ts`, `tests/newsValidate.test.ts`, `tests/newsLabel.test.ts`, `docs/news-labeler-prompt.md`
- Test: `tests/newsFetch.test.ts`, `tests/newsView.test.ts`, `tests/newsParse.test.ts`

**Interfaces:**
- Produces：
  - `NEWS_SOURCES: { name: string; url: string }[]`（`@/lib/news/sources`）
  - `NewsItem`（不變）、`NewsMeta { fetchedAt: number | null; fetchError: string; sourceOk: Record<string, number> }`、`NewsResp { ok; reason?; items: NewsItem[]; meta: NewsMeta; now: number }`、`NEWS_KEYS = { items: 'news:items', meta: 'news:meta' }`
  - `loadNews(redis): Promise<{ items: NewsItem[]; meta: NewsMeta }>`
  - `homePicks(items: NewsItem[], now: number, n = 3): NewsItem[]`、`filterNews(items: NewsItem[], source: string): NewsItem[]`、`ageText(ms)`、`fetchStale(m, now)`、`newsHeaderText(m, now)`、`newsStatusLine(items, m, now)`、`DISCLAIMER`
  - `NewsRow({ e: NewsItem; now; open?; onToggle? })`、`TodayNewsCard({ items: NewsItem[]; now })`

- [ ] **Step 1: 先寫測試（會失敗）**

`tests/newsView.test.ts` 整檔換成：

```ts
import { describe, expect, it } from 'vitest';
import { ageText, fetchStale, filterNews, homePicks, newsHeaderText, newsStatusLine, DISCLAIMER } from '@/lib/news/view';
import type { NewsItem, NewsMeta } from '@/lib/news/types';

const NOW = Date.parse('2026-12-05T08:00:00Z');
const H = 3_600_000;
const item = (id: string, agoH: number, source = '動區動趨'): NewsItem =>
  ({ id, title: id, summary: '', link: '', source, publishedAt: NOW - agoH * H, fetchedAt: NOW });
const meta = (p: Partial<NewsMeta> = {}): NewsMeta => ({ fetchedAt: NOW - 10 * 60_000, fetchError: '', sourceOk: {}, ...p });

describe('homePicks', () => {
  it('24 小時內最新 3 則，新到舊', () => {
    const items = [item('c', 5), item('a', 1), item('old', 30), item('b', 3), item('d', 8)];
    expect(homePicks(items, NOW).map(x => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('24 小時內沒有就回空陣列', () => {
    expect(homePicks([item('old', 25)], NOW)).toEqual([]);
  });
});

describe('filterNews', () => {
  const items = [item('a', 1, '動區動趨'), item('b', 2, 'Odaily'), item('c', 3, '動區動趨')];
  it('all 全部、其餘依來源', () => {
    expect(filterNews(items, 'all')).toHaveLength(3);
    expect(filterNews(items, '動區動趨').map(x => x.id)).toEqual(['a', 'c']);
    expect(filterNews(items, 'Odaily').map(x => x.id)).toEqual(['b']);
    expect(filterNews(items, '深潮')).toEqual([]);
  });
});

describe('ageText / stale / 文字', () => {
  it('ageText', () => {
    expect(ageText(30_000)).toBe('剛剛');
    expect(ageText(5 * 60_000)).toBe('5 分鐘前');
    expect(ageText(3 * H)).toBe('3 小時前');
    expect(ageText(50 * H)).toBe('2 天前');
  });
  it('抓取超過 2 小時或從沒抓過 → stale', () => {
    expect(fetchStale(meta(), NOW)).toBe(false);
    expect(fetchStale(meta({ fetchedAt: NOW - 3 * H }), NOW)).toBe(true);
    expect(fetchStale(meta({ fetchedAt: null }), NOW)).toBe(true);
  });
  it('頁首文字', () => {
    expect(newsHeaderText(meta(), NOW)).toBe('抓取 10 分鐘前');
    expect(newsHeaderText(meta({ fetchedAt: NOW - 3 * H }), NOW)).toBe('抓取 3 小時前 ⚠ 抓取可能停了');
  });
  it('status 行', () => {
    const items = [item('a', 1), item('b', 2)];
    expect(newsStatusLine(items, meta(), NOW)).toBe('新聞  抓取 10 分鐘前，2 則');
    expect(newsStatusLine(items, meta({ fetchedAt: NOW - 3 * H, fetchError: '失敗：深潮' }), NOW))
      .toBe('新聞  ⚠ 抓取 3 小時前，2 則｜失敗：深潮');
    expect(newsStatusLine([], meta({ fetchedAt: null }), NOW)).toBe('新聞  ⚠ 抓取 從未，0 則');
  });
  it('免責文字', () => {
    expect(DISCLAIMER).toBe('新聞僅供參考。研究端測過，消息面不能用來過濾 S3／S1 進場。');
  });
});
```

`tests/newsFetch.test.ts` 整檔換成：

```ts
import { describe, expect, it } from 'vitest';
import { runNewsFetch } from '@/lib/news/fetch';
import { NEWS_SOURCES } from '@/lib/news/sources';
import { NEWS_KEYS, type NewsItem } from '@/lib/news/types';
import { newsId } from '@/lib/news/parse';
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
```

`tests/newsParse.test.ts`：**不動檔案開頭的常數**（含 `\uFEFF` 那行）。在最後一個 `});`（`describe('parseFeed'` 區塊的結尾）**之前**插入這個測試；如果檔案有多個 describe，就在 `describe('parseFeed'` 區塊內最後一個 `it(...)` 之後插入：

```ts
  it('中文 RSS：標題原樣、HTML（含實體跳脫的 HTML）去掉、摘要截 300 字、+0000 日期', () => {
    const long = '市場'.repeat(200);
    const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>區塊客</title>
<item><title>美國非農意外爆冷、就業減少 6,000 人！比特幣回升至 5.2 萬美元附近</title>
<link>https://blockcast.it/2026/12/04/us-nonfarm/</link>
<pubDate>Fri, 04 Dec 2026 13:56:55 +0000</pubDate>
<description><![CDATA[<p>美國勞工部公布 11 月非農就業<strong>減少 6,000 人</strong>，${long}</p>]]></description></item>
<item><title>现货黄金日内再次转涨</title>
<link>https://www.odaily.news/zh-CN/newsflash/542766</link>
<pubDate>Fri, 04 Dec 2026 16:01:56 GMT</pubDate>
<description>&lt;p&gt;Odaily星球日报讯 现货黄金日内再次转涨&lt;/p&gt;</description></item>
</channel></rss>`;
    const [a, b] = parseFeed(xml, '區塊客', NOW);
    expect(a.title).toBe('美國非農意外爆冷、就業減少 6,000 人！比特幣回升至 5.2 萬美元附近');
    expect(a.source).toBe('區塊客');
    expect(a.publishedAt).toBe(Date.parse('2026-12-04T13:56:55Z'));
    expect(a.summary.startsWith('美國勞工部公布 11 月非農就業')).toBe(true);
    expect(a.summary).not.toContain('<');
    expect(a.summary.length).toBe(300);
    expect(b.title).toBe('现货黄金日内再次转涨');
    expect(b.summary).toBe('Odaily星球日报讯 现货黄金日内再次转涨');
  });
```

（`NOW` 是該檔既有的常數；`parseFeed` 不依時間過濾，所以 NOW 早於發布時間沒關係。）

- [ ] **Step 2: 跑測試確認失敗**

PowerShell，`C:\tradding_app`：

```
npx vitest run tests/newsView.test.ts tests/newsFetch.test.ts tests/newsParse.test.ts
```

預期：newsFetch 因 `@/lib/news/sources` 不存在而整檔失敗；newsView 的 `homePicks`／`newsHeaderText`／`newsStatusLine`／`DISCLAIMER` 失敗。newsParse 的新測試**應該直接通過**（解析器不變，這個測試是把中文來源格式釘住）；若沒通過，停下來回報，不要改 parse.ts。

- [ ] **Step 3: 新增 `src/lib/news/sources.ts`**

```ts
// 新聞來源（docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md）。
// 2026-12-05 本機實測：五個都是 RSS 2.0、RFC 822 日期。PANews（404）、律動 BlockBeats（403）不能用。
// name 就是畫面上的來源名稱與 /news 的篩選選項；Odaily、深潮是簡體，照原樣顯示。
// 前端也會 import 這支（篩選選項），所以不要在這裡 import 解析器或其他伺服器端模組。
export const NEWS_SOURCES: { name: string; url: string }[] = [
  { name: '動區動趨', url: 'https://www.blocktempo.com/feed/' },
  { name: '鏈新聞', url: 'https://abmedia.io/feed' },
  { name: '區塊客', url: 'https://blockcast.it/feed/' },
  { name: 'Odaily', url: 'https://rss.odaily.news/rss/newsflash' },
  { name: '深潮', url: 'https://www.techflowpost.com/rss.aspx' },
];
```

- [ ] **Step 4: `src/lib/news/types.ts` 整檔換成**

```ts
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
```

- [ ] **Step 5: `src/lib/news/store.ts` 整檔換成**

```ts
// 新聞的 Redis 存取。邏輯只依賴 NewsRedis 這個小介面，測試用 tests/fixtures/newsFakeRedis.ts。
import type { Redis } from '@upstash/redis';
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
  for (const [k, v] of Object.entries(m)) {
    if (k.startsWith('ok:')) { const n = num(v); if (n != null) sourceOk[k.slice(3)] = n; }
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
```

注意：`news:meta` 裡舊的 `labeledAt`／`labelError` 欄位（若有）會被 `parseMeta` 忽略，不用清。

- [ ] **Step 6: `src/lib/news/fetch.ts` 整檔換成**

```ts
// 新聞抓取：由 /api/analyze 每 30 分鐘呼叫一次（claimPeriodicSlot('news-fetch', 1800)）。
// 只抓中文加密媒體的 RSS（來源在 sources.ts），不判讀、不翻譯。
// 來源已不在清單的舊項目（例如 2026-12-04 版的英文來源）在合併時丟掉。
import { parseFeed } from './parse';
import { NEWS_SOURCES } from './sources';
import { parseVal, type NewsRedis } from './store';
import { ACCEPT_MS, KEEP_MS, MAX_ITEMS, NEWS_KEYS, type NewsItem } from './types';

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
  const kept = Array.from(byId.values())
    .filter((x) => x.publishedAt >= now - KEEP_MS)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, MAX_ITEMS);

  await redis.set(NEWS_KEYS.items, JSON.stringify(kept));
  await redis.hset(NEWS_KEYS.meta, { fetchedAt: now, fetchError: failed.length ? `失敗：${failed.join('、')}` : '', ...okFields });
  return { added, total: kept.length, failed };
}
```

- [ ] **Step 7: `src/lib/news/view.ts` 整檔換成**

```ts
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
```

- [ ] **Step 8: `tests/fixtures/newsFakeRedis.ts` 整檔換成**

```ts
// 記憶體版 Redis，只實作新聞用到的指令。值一律存字串（跟真的 Redis 一樣），不自動解 JSON。
import type { NewsRedis } from '@/lib/news/store';

export class FakeRedis implements NewsRedis {
  kv = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  calls: string[] = [];

  async get(k: string) { this.calls.push(`get ${k}`); return this.kv.get(k) ?? null; }
  async set(k: string, v: string) { this.calls.push(`set ${k}`); this.kv.set(k, v); return 'OK'; }
  async hgetall(k: string) {
    this.calls.push(`hgetall ${k}`);
    const h = this.hashes.get(k);
    return h && h.size ? Object.fromEntries(h) : null;
  }
  async hset(k: string, o: Record<string, string | number>) {
    this.calls.push(`hset ${k}`);
    const h = this.hashes.get(k) ?? new Map<string, string>();
    for (const [f, v] of Object.entries(o)) h.set(f, String(v));
    this.hashes.set(k, h);
    return Object.keys(o).length;
  }
}
```

- [ ] **Step 9: 刪除判讀路徑**

Bash：

```bash
cd /c/tradding_app
git rm -q src/app/api/news/pending/route.ts src/app/api/news/label/route.ts \
  src/lib/news/validate.ts src/lib/news/label.ts src/lib/news/auth.ts \
  tests/newsValidate.test.ts tests/newsLabel.test.ts docs/news-labeler-prompt.md
grep -rn "news/label\|news/pending\|news/validate\|news/auth\|labeler-prompt\|NewsLabel\|NewsEntry\|mergeNews\|labelStale\|DirTag" src scripts tests
```

預期 grep 只剩 Step 10～13 要改的檔案（`src/app/api/news/route.ts`、`NewsCards.tsx`、`news/page.tsx`、`src/app/page.tsx`、`scripts/status.ts`、`analyze/route.ts` 註解）。若出現其他檔案，停下來回報。

- [ ] **Step 10: `src/app/api/news/route.ts` 整檔換成**

```ts
// App 讀新聞（首頁「今日要聞」、/news）。Supabase 登入，跟 /api/s3/* 同一種驗證。唯讀。
import { NextRequest, NextResponse } from 'next/server';
import { checkUserSession, getRedisOrNull } from '@/lib/apiAuth';
import { loadNews, newsRedisFrom } from '@/lib/news/store';
import type { NewsResp } from '@/lib/news/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const uid = await checkUserSession(req);
  if (!uid) return NextResponse.json({ ok: false, reason: '尚未登入' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const { items, meta } = await loadNews(newsRedisFrom(r));
  const body: NewsResp = { ok: true, items, meta, now: Date.now() };
  return NextResponse.json(body);
}
```

- [ ] **Step 11: `src/components/news/NewsCards.tsx` 整檔換成**

```tsx
'use client';
// 新聞的 UI 元件：單則、首頁「今日要聞」卡片。不判讀，只顯示標題、來源、時間、摘要。
import Link from 'next/link';
import type { NewsItem } from '@/lib/news/types';
import { ageText, homePicks } from '@/lib/news/view';
import { Card, CardTitle } from '@/components/s3/ui';

export function NewsRow({ e, now, open = false, onToggle }: { e: NewsItem; now: number; open?: boolean; onToggle?: () => void }) {
  return (
    <div className="py-2 border-b border-[#141A21] last:border-0">
      <button onClick={onToggle} className="w-full text-left" disabled={!onToggle} aria-expanded={onToggle ? open : undefined}>
        <span className="block text-[#E8ECF1] text-xs leading-5">{e.title}</span>
        <span className="block text-[#565E6B] text-[10px] num">{e.source}・{ageText(now - e.publishedAt)}</span>
      </button>
      {open && (
        <div className="mt-1.5 ml-1 pl-2 border-l border-[#232B35] space-y-1">
          {e.summary && <p className="text-[#B4BCC8] text-[11px] leading-5">{e.summary}</p>}
          {/* 防禦：只有 http(s) 才渲染連結（擋 javascript:／data:） */}
          {/^https?:\/\//i.test(e.link) && (
            <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-accent text-[11px]">看原文 ›</a>
          )}
        </div>
      )}
    </div>
  );
}

export function TodayNewsCard({ items, now }: { items: NewsItem[]; now: number }) {
  const picks = homePicks(items, now);
  if (!picks.length) return null;
  return (
    <Card>
      <CardTitle title="今日要聞" right={<Link href="/news" className="text-accent text-[11px]">全部 ›</Link>} />
      <div className="mt-1">{picks.map((e) => <NewsRow key={e.id} e={e} now={now} />)}</div>
    </Card>
  );
}
```

- [ ] **Step 12: `src/app/news/page.tsx` 整檔換成**

```tsx
'use client';
// 市場新聞（docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md）。看盤資訊，不接策略、不判讀。
import { useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { NewsResp } from '@/lib/news/types';
import { NEWS_SOURCES } from '@/lib/news/sources';
import { DISCLAIMER, filterNews, newsHeaderText } from '@/lib/news/view';
import { NewsRow } from '@/components/news/NewsCards';
import { useNow } from '@/components/s3/HomeCards';
import { Card, Empty, ErrorBox, PageHeader, Seg } from '@/components/s3/ui';

const FILTERS: [string, string][] = [['all', '全部'], ...NEWS_SOURCES.map((s): [string, string] => [s.name, s.name])];

export default function NewsPage() {
  const { data, error, loading } = useS3Api<NewsResp>('/api/news', 120_000);
  const now = useNow(30_000);
  const [f, setF] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => (data ? filterNews(data.items, f) : []), [data, f]);

  return (
    <div className="min-h-screen bg-[#0A0D11] text-[#E8ECF1]">
      <PageHeader title="市場新聞" sub={data ? newsHeaderText(data.meta, now) : undefined} back="/" />
      <div className="px-3 py-3 space-y-2 pb-20">
        <Seg value={f} options={FILTERS} onChange={setF} />
        {loading && !data && <p className="text-[#565E6B] text-xs text-center py-8">載入中…</p>}
        {error && <ErrorBox text={error} />}
        {data && (
          <Card>
            {list.length === 0
              ? <Empty text={f === 'all' ? '還沒有新聞。抓取每 30 分鐘一次。' : '這個來源目前沒有新聞。'} />
              : list.map((e) => (
                <NewsRow key={e.id} e={e} now={now} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />
              ))}
          </Card>
        )}
        <p className="text-[#565E6B] text-[10px] leading-4 px-1 pt-1">{DISCLAIMER}</p>
      </div>
    </div>
  );
}
```

- [ ] **Step 13: 其餘三處小改**

`src/app/page.tsx` 第 45 行：

```tsx
            {news.data && <TodayNewsCard entries={news.data.items} now={now} />}
```

改成：

```tsx
            {news.data && <TodayNewsCard items={news.data.items} now={now} />}
```

`scripts/status.ts` 第 138 行：

```ts
    console.log(newsStatusLine(n.items, n.labels, n.meta, Date.now()));
```

改成：

```ts
    console.log(newsStatusLine(n.items, n.meta, Date.now()));
```

`src/app/api/analyze/route.ts` 第 9 行註解：

```ts
//   4. 新聞抓取（每 30 分鐘，src/lib/news/fetch.ts；判讀在 Claude 雲端排程，見 docs/news-labeler-prompt.md）
```

改成：

```ts
//   4. 新聞抓取（每 30 分鐘，src/lib/news/fetch.ts；中文媒體 RSS，不判讀）
```

（route.ts 其他行一律不動。）

- [ ] **Step 14: 跑測試確認通過**

PowerShell：

```
npx vitest run tests/newsView.test.ts tests/newsFetch.test.ts tests/newsParse.test.ts
npx tsc --noEmit
```

預期：三個檔全過；tsc 無錯誤。

- [ ] **Step 15: 全套與 build**

PowerShell：

```
npx vitest run
npx next build
```

預期：全部通過（測試總數會比 594 少，因為刪了 newsValidate／newsLabel）；build 0 錯誤，路由清單沒有 `/api/news/pending`、`/api/news/label`。

- [ ] **Step 16: Commit**

```bash
cd /c/tradding_app
git add -A src/lib/news src/app/api/news src/components/news src/app/news src/app/page.tsx scripts/status.ts src/app/api/analyze/route.ts tests/fixtures/newsFakeRedis.ts tests/newsFetch.test.ts tests/newsView.test.ts tests/newsParse.test.ts
git status --short
git commit -m "feat(news): 改抓 5 個中文加密媒體 RSS，拿掉 AI 判讀與推播

- 來源：動區動趨、鏈新聞、區塊客、Odaily、深潮（src/lib/news/sources.ts）
- 合併時丟掉來源已不在清單的舊項目（舊英文新聞下一輪自動清掉）
- 刪除 /api/news/pending、/api/news/label、validate／label／auth 與判讀提示詞
- /news 改成依來源篩選；首頁卡片取 24 小時內最新 3 則
- 每輪抓取 Redis 指令 4 → 3，/api/news 3 → 2

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

`git status --short` 確認 Step 9 的刪除都已暫存、沒有漏加的新檔（`src/lib/news/sources.ts`）。

---

### Task 2: 文件、環境變數範例、全套驗證並 push

**Files:**
- Modify: `CLAUDE.md`（新聞那一條）、`.env.local.example`（新聞段）

**Interfaces:**
- Consumes：Task 1 完成的程式（`NEWS_SOURCES` 名稱、`npm run status` 新的一行）。

- [ ] **Step 1: `CLAUDE.md`**

找到以 `- **新聞**（2026-12-04，設計` 開頭的那一整行（一行很長的條列），整行換成：

```markdown
- **新聞**（2026-12-04 上線、2026-12-05 改版，設計 `docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md`）：看盤資訊，**不接策略、不擋單、不判讀、不推播**。Vercel `/api/analyze` 每 30 分鐘（帳本工作之後）抓 5 個中文加密媒體 RSS（動區動趨、鏈新聞、區塊客、Odaily、深潮；後兩個是簡體，照原樣顯示；清單在 `src/lib/news/sources.ts`）寫 Redis `news:items`（保留 72 小時、最多 150 則；合併時丟掉來源已不在清單的舊項目）。RSS 連結只收 http(s)（`parse.ts` 丟掉 `javascript:`／`data:`）。App：首頁「今日要聞」（24 小時內最新 3 則）、`/news`（依來源篩選）。`npm run status` 有一行（抓取 > 2 小時 ⚠）。2026-12-04 版的 AI 判讀（雲端排程＋`/api/news/label`、`NEWS_LABEL_SECRET`）已移除；要找回在 commit `4d220e3`。
```

改完用 Grep 確認 `CLAUDE.md` 裡不再有 `news/label`、`news-labeler-prompt`、`NEWS_LABEL_SECRET` 以外的殘留說明（上面那行本身提到 `NEWS_LABEL_SECRET` 已移除，這是預期的）。

- [ ] **Step 2: `.env.local.example`**

刪掉這 4 行（新聞段整段，連同前面的空行）：

```
# ── 新聞（docs/superpowers/specs/2026-12-04-news-feed-design.md）──
# 判讀 API（/api/news/pending、/api/news/label）的密鑰。Vercel 與 Claude 雲端排程環境各設一份，值相同。
# 產生：node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
NEWS_LABEL_SECRET=
```

新聞功能不需要任何環境變數。

- [ ] **Step 3: 全套驗證**

PowerShell，`C:\tradding_app`：

```
npx tsc --noEmit
npx vitest run
npx next build
```

三個都要過。任何一項失敗就停下來修，不要 push。

- [ ] **Step 4: Commit 並 push**

```bash
cd /c/tradding_app
git add CLAUDE.md .env.local.example
git commit -m "docs(news): CLAUDE.md 與環境變數範例改成中文來源版

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin main
```

- [ ] **Step 5: 部署後驗證（需要使用者）**

1. Vercel 自動部署完成後，等下一個抓取窗口（每 30 分鐘開頭的 10 分鐘內，cron 跑到才算）。
2. 使用者本機跑 `ENV_FILE=env.txt npm run status`，「新聞」那行應該是 `新聞  抓取 N 分鐘前，M 則`。若有 `｜失敗：…`，記下是哪個來源（Vercel sin1 被擋），從 `sources.ts` 拿掉或換網址。
3. 打開 App 首頁應有「今日要聞」，`/news` 篩選列有 全部／動區動趨／鏈新聞／區塊客／Odaily／深潮。
4. 若之前在 Vercel 設過 `NEWS_LABEL_SECRET`，可以刪掉（留著也無害）。
