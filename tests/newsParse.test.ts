import { describe, expect, it } from 'vitest';
import { cleanText, newsId, normalizeLink, parseFeed } from '@/lib/news/parse';

const NOW = Date.parse('2026-12-04T08:00:00Z');

const RSS = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>X</title>
<item>
  <title>Bitcoin &amp; Ether rally after ETF news</title>
  <link><![CDATA[https://example.com/a/?utm_source=rss&id=7]]></link>
  <description><![CDATA[<p>BTC rose <b>5%</b> on Tuesday&reg; &#8217;s session.</p>]]></description>
  <pubDate><![CDATA[Thu, 3 Dec 2026 21:00:00 GMT]]></pubDate>
</item>
<item>
  <title>No date item</title>
  <link>https://example.com/b</link>
</item>
</channel></rss>`;

const RSS_ONE = `<rss version="2.0"><channel><item><title>Only</title><link>https://e.com/1</link><pubDate>Thu, 3 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Fed holds rates</title>
<link rel="alternate" href="https://fed.example/x"/>
<summary>The Committee decided to maintain the target range.</summary>
<updated>2026-12-03T19:00:00Z</updated></entry></feed>`;

describe('parseFeed', () => {
  it('解析 RSS 2.0：BOM、CDATA、HTML 清理、略過沒日期的', () => {
    const items = parseFeed(RSS, 'Src', NOW);
    expect(items).toHaveLength(1);
    const a = items[0];
    expect(a.title).toBe('Bitcoin & Ether rally after ETF news');
    expect(a.link).toBe('https://example.com/a/?utm_source=rss&id=7');
    expect(a.summary).toBe('BTC rose 5% on Tuesday® ’s session.');
    expect(a.publishedAt).toBe(Date.parse('2026-12-03T21:00:00Z'));
    expect(a.source).toBe('Src');
    expect(a.fetchedAt).toBe(NOW);
    expect(a.id).toBe(newsId('https://example.com/a?id=7'));
  });

  it('只有一則 item 也是陣列', () => {
    expect(parseFeed(RSS_ONE, 'S', NOW)).toHaveLength(1);
  });

  it('解析 Atom', () => {
    const [e] = parseFeed(ATOM, 'Fed', NOW);
    expect(e.title).toBe('Fed holds rates');
    expect(e.link).toBe('https://fed.example/x');
    expect(e.publishedAt).toBe(Date.parse('2026-12-03T19:00:00Z'));
  });

  it('不是 RSS（例如防機器人的 HTML 頁）就丟錯', () => {
    expect(() => parseFeed('<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head></html>', 'S', NOW)).toThrow();
  });

  it('連結不是絕對 http(s)（javascript:、相對路徑）就丟掉，正常 https 保留', () => {
    const mk = (link: string) =>
      `<rss><channel><item><title>T</title><link>${link}</link><pubDate>Thu, 3 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
    expect(parseFeed(mk('javascript:alert(1)'), 'S', NOW)).toHaveLength(0);
    expect(parseFeed(mk('/foo'), 'S', NOW)).toHaveLength(0);
    expect(parseFeed(mk('https://e.com/ok'), 'S', NOW)).toHaveLength(1);
  });

  it('摘要截 300 字', () => {
    const long = `<rss><channel><item><title>T</title><link>https://e.com/l</link><pubDate>Thu, 3 Dec 2026 10:00:00 GMT</pubDate><description>${'a'.repeat(500)}</description></item></channel></rss>`;
    expect(parseFeed(long, 'S', NOW)[0].summary).toHaveLength(300);
  });
});

describe('normalizeLink / newsId / cleanText', () => {
  it('去 utm_*、去 hash、去尾斜線', () => {
    expect(normalizeLink('https://e.com/a/?utm_medium=x&id=1#top')).toBe('https://e.com/a?id=1');
    expect(normalizeLink('https://e.com/a/')).toBe('https://e.com/a');
  });
  it('同一篇不同追蹤參數 → 同一個 id；id 16 碼', () => {
    expect(newsId('https://e.com/a?utm_source=x')).toBe(newsId('https://e.com/a/'));
    expect(newsId('https://e.com/a')).toMatch(/^[0-9a-f]{16}$/);
  });
  it('cleanText：去標籤、解實體、壓空白', () => {
    expect(cleanText('<p>A&nbsp;&lt;B&gt;\n\n  C &#36;5 &#x24;6</p>')).toBe('A <B> C $5 $6');
  });
});
