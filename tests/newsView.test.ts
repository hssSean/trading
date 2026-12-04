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
