// RSS 2.0／Atom 解析成 NewsItem。來源回的不是 feed（例如 CoinDesk 的防機器人 HTML 頁）就 throw，
// 讓抓取工作把這個來源當成失敗。
import { createHash } from 'crypto';
import { XMLParser } from 'fast-xml-parser';
import type { NewsItem } from './types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  htmlEntities: true,
  isArray: (name) => name === 'item' || name === 'entry',
});

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', reg: '®', copy: '©', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};

/** 去 HTML 標籤、解常見實體、壓空白。CDATA 裡的實體 XML 解析器不會解，要在這裡解。 */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeLink(link: string): string {
  try {
    const u = new URL(link.trim());
    for (const k of Array.from(u.searchParams.keys())) if (k.startsWith('utm_')) u.searchParams.delete(k);
    u.hash = '';
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
    let s = u.toString();
    if (s.endsWith('/')) s = s.slice(0, -1);
    return s;
  } catch {
    return link.trim();
  }
}

export function newsId(link: string): string {
  return createHash('sha1').update(normalizeLink(link)).digest('hex').slice(0, 16);
}

/** XML 節點轉字串：字串／數字直接用；有屬性時 fast-xml-parser 會給 { '#text': ... } */
function txt(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object' && '#text' in (v as Record<string, unknown>)) return String((v as Record<string, unknown>)['#text']);
  return '';
}

function atomLink(v: unknown): string {
  const links = Array.isArray(v) ? v : v ? [v] : [];
  const alt = links.find((l) => typeof l === 'object' && (l as Record<string, unknown>)['@_rel'] === 'alternate') ?? links[0];
  if (typeof alt === 'string') return alt;
  return alt && typeof alt === 'object' ? String((alt as Record<string, unknown>)['@_href'] ?? '') : '';
}

function build(source: string, now: number, title: string, link: string, summary: string, date: string): NewsItem | null {
  const t = cleanText(title), l = link.trim(), p = Date.parse(date.trim());
  if (!t || !l || !Number.isFinite(p)) return null;
  // 安全：連結會進 <a href>，只收絕對的 http(s) URL（擋 javascript:／data:／相對路徑）
  try {
    const proto = new URL(l).protocol;
    if (proto !== 'http:' && proto !== 'https:') return null;
  } catch {
    return null;
  }
  return { id: newsId(l), title: t, summary: cleanText(summary).slice(0, 300), link: l, source, publishedAt: p, fetchedAt: now };
}

type Node = Record<string, unknown>;
/** 空的 <channel></channel> 會被解析成空字串，不是物件 */
const children = (parent: unknown, key: string): Node[] =>
  parent && typeof parent === 'object' && Array.isArray((parent as Node)[key]) ? ((parent as Node)[key] as Node[]) : [];

export function parseFeed(xml: string, source: string, now: number): NewsItem[] {
  const doc = parser.parse(xml.replace(/^\uFEFF/, '')) as { rss?: unknown; feed?: unknown } | null;
  if (doc?.rss !== undefined) {
    const items = children(doc.rss && typeof doc.rss === 'object' ? (doc.rss as Node).channel : null, 'item');
    return items
      .map((it) => build(source, now, txt(it.title), txt(it.link) || txt(it.guid),
        txt(it.description) || txt(it['content:encoded']), txt(it.pubDate) || txt(it['dc:date'])))
      .filter((x): x is NewsItem => x !== null);
  }
  if (doc?.feed !== undefined) {
    const entries = children(doc.feed, 'entry');
    return entries
      .map((e) => build(source, now, txt(e.title), atomLink(e.link), txt(e.summary) || txt(e.content), txt(e.published) || txt(e.updated)))
      .filter((x): x is NewsItem => x !== null);
  }
  throw new Error('not an RSS/Atom feed');
}
