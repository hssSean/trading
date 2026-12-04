import { describe, expect, it } from 'vitest';
import { ageText, filterNews, homePicks, labelStale, mergeNews, newsHeaderText, newsStatusLine } from '@/lib/news/view';
import type { NewsItem, NewsLabel, NewsMeta } from '@/lib/news/types';

const NOW = Date.parse('2026-12-04T08:00:00Z');
const H = 3_600_000;
const item = (id: string, agoH: number): NewsItem => ({ id, title: id, summary: '', link: '', source: 'S', publishedAt: NOW - agoH * H, fetchedAt: NOW });
const lab = (impact: NewsLabel['impact'], direction: NewsLabel['direction'] = 'neutral'): NewsLabel =>
  ({ direction, impact, coins: ['BTC'], titleZh: 'x', summaryZh: 'y', labeledAt: NOW });
const meta = (p: Partial<NewsMeta> = {}): NewsMeta => ({ fetchedAt: NOW - 10 * 60_000, fetchError: '', labeledAt: NOW - 2 * H, labelError: '', sourceOk: {}, ...p });

describe('mergeNews', () => {
  it('沒 label 的給 null', () => {
    const m = mergeNews([item('a', 1), item('b', 2)], { a: lab('low') });
    expect(m.map(x => x.label?.impact ?? null)).toEqual(['low', null]);
  });
  it('id 叫 constructor 不會被當成已判讀', () => {
    const m = mergeNews([item('constructor', 1)], {});
    expect(m[0].label).toBeNull();
    expect(newsStatusLine([item('constructor', 1)], {}, meta(), NOW)).toContain('未判讀 1');
  });
});

describe('homePicks', () => {
  it('24 小時內、已判讀的高影響優先，再依時間；不足用未判讀補', () => {
    const e = mergeNews(
      [item('new-low', 1), item('old-high', 5), item('mid-med', 3), item('unl', 0.5), item('too-old-high', 30)],
      { 'new-low': lab('low'), 'old-high': lab('high'), 'mid-med': lab('medium'), 'too-old-high': lab('high') },
    );
    expect(homePicks(e, NOW).map(x => x.id)).toEqual(['old-high', 'mid-med', 'new-low']);
    expect(homePicks(mergeNews([item('u1', 1), item('u2', 2)], {}), NOW).map(x => x.id)).toEqual(['u1', 'u2']);
  });
});

describe('filterNews', () => {
  const e = mergeNews([item('a', 1), item('b', 2), item('c', 3)], { a: lab('high', 'bull'), b: lab('low', 'bear') });
  it('四種篩選', () => {
    expect(filterNews(e, 'all')).toHaveLength(3);
    expect(filterNews(e, 'high').map(x => x.id)).toEqual(['a']);
    expect(filterNews(e, 'bull').map(x => x.id)).toEqual(['a']);
    expect(filterNews(e, 'bear').map(x => x.id)).toEqual(['b']);
  });
});

describe('ageText / stale / 文字', () => {
  it('ageText', () => {
    expect(ageText(30_000)).toBe('剛剛');
    expect(ageText(5 * 60_000)).toBe('5 分鐘前');
    expect(ageText(3 * H)).toBe('3 小時前');
    expect(ageText(50 * H)).toBe('2 天前');
  });
  it('判讀超過 12 小時或從沒判讀過 → stale', () => {
    expect(labelStale(meta(), NOW)).toBe(false);
    expect(labelStale(meta({ labeledAt: NOW - 13 * H }), NOW)).toBe(true);
    expect(labelStale(meta({ labeledAt: null }), NOW)).toBe(true);
  });
  it('頁首文字', () => {
    expect(newsHeaderText(meta(), NOW)).toBe('抓取 10 分鐘前・判讀 2 小時前');
    expect(newsHeaderText(meta({ labeledAt: null }), NOW)).toBe('抓取 10 分鐘前・判讀 從未 ⚠ 判讀排程可能停了');
  });
  it('status 行', () => {
    const items = [item('a', 1), item('b', 2)];
    expect(newsStatusLine(items, { a: lab('low') }, meta(), NOW)).toBe('新聞  抓取 10 分鐘前，2 則（未判讀 1）；判讀 2 小時前');
    expect(newsStatusLine(items, {}, meta({ fetchedAt: NOW - 3 * H, fetchError: '失敗：CoinDesk' }), NOW))
      .toBe('新聞  ⚠ 抓取 3 小時前，2 則（未判讀 2）；判讀 2 小時前｜失敗：CoinDesk');
  });
});
