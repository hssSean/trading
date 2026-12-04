import { describe, expect, it } from 'vitest';
import { applyLabels, pendingList, pushPayload, PUSH_DAILY_MAX } from '@/lib/news/label';
import { NEWS_KEYS, type NewsItem, type NewsLabel } from '@/lib/news/types';
import type { WebPushPayload } from '@/lib/webpush';
import { FakeRedis } from './fixtures/newsFakeRedis';

const NOW = Date.parse('2026-12-04T08:00:00Z');
const H = 3_600_000;
const item = (id: string, at: number): NewsItem => ({ id, title: id, summary: '', link: `https://e.com/${id}`, source: 'S', publishedAt: at, fetchedAt: at });
const lab = (id: string, impact = 'low', direction = 'neutral') => ({ id, direction, impact, coins: ['BTC'], titleZh: `標題${id}`, summaryZh: '摘要' });

function setup(ids: string[]) {
  const r = new FakeRedis();
  r.kv.set(NEWS_KEYS.items, JSON.stringify(ids.map((id, i) => item(id, NOW - i * H))));
  const pushed: WebPushPayload[] = [];
  const push = async (p: WebPushPayload) => { pushed.push(p); return true; };
  return { r, pushed, push };
}

describe('pendingList', () => {
  it('只給沒 label 的、維持新到舊、最多 max 則', () => {
    const items = ['a', 'b', 'c'].map((id, i) => item(id, NOW - i * H));
    const labels = { b: {} as NewsLabel };
    expect(pendingList(items, labels).map(x => x.id)).toEqual(['a', 'c']);
    expect(pendingList(items, {}, 2).map(x => x.id)).toEqual(['a', 'b']);
  });

  it('id 是 constructor 之類原型屬性名時不當成已判讀', () => {
    const items = [item('constructor', NOW), item('toString', NOW - H)];
    expect(pendingList(items, {}).map(x => x.id)).toEqual(['constructor', 'toString']);
  });
});

describe('applyLabels', () => {
  it('寫入 labels 與 meta.labeledAt；低影響不推播', async () => {
    const { r, pushed, push } = setup(['a', 'b']);
    const res = await applyLabels(r, { labels: [lab('a'), lab('b', 'medium', 'bull')] }, push, NOW);
    expect(res).toMatchObject({ ok: true, accepted: 2, pushed: 0 });
    expect(JSON.parse(r.hashes.get(NEWS_KEYS.labels)!.get('a')!).titleZh).toBe('標題a');
    expect(r.hashes.get(NEWS_KEYS.meta)!.get('labeledAt')).toBe(String(NOW));
    expect(pushed).toHaveLength(0);
  });

  it('已判讀的不能重寫（不會重複推播）', async () => {
    const { r, pushed, push } = setup(['a']);
    await applyLabels(r, { labels: [lab('a', 'high', 'bear')] }, push, NOW);
    const res = await applyLabels(r, { labels: [lab('a', 'high', 'bull')] }, push, NOW);
    expect(res.accepted).toBe(0);
    expect(res.rejected[0].reason).toBe('id 不存在或已判讀');
    expect(pushed).toHaveLength(1);
  });

  it('高影響推播：新到舊、每天最多 3 則、計數鍵 TTL 2 天', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const { r, pushed, push } = setup(ids);
    const res = await applyLabels(r, { labels: ids.slice().reverse().map(id => lab(id, 'high', 'bull')) }, push, NOW);
    expect(res.pushed).toBe(PUSH_DAILY_MAX);
    expect(pushed.map(p => p.body.slice(0, 3))).toEqual(['標題a', '標題b', '標題c']);
    expect(r.ttl.get(NEWS_KEYS.push('2026-12-04'))).toBe(2 * 86_400);
  });

  it('同一天第二批不再推；換 UTC 日重新計算', async () => {
    const { r, pushed, push } = setup(['a', 'b', 'c', 'd', 'e']);
    r.kv.set(NEWS_KEYS.push('2026-12-04'), '3');
    await applyLabels(r, { labels: [lab('a', 'high', 'bear')] }, push, NOW);
    expect(pushed).toHaveLength(0);
    await applyLabels(r, { labels: [lab('b', 'high', 'bear')] }, push, Date.parse('2026-12-05T00:10:00Z'));
    expect(pushed).toHaveLength(1);
  });

  it('push 丟錯：後面的高影響照推、函數不 reject、標籤已寫入', async () => {
    const { r, pushed } = setup(['a', 'b']);
    let calls = 0;
    const push = async (p: WebPushPayload) => { if (calls++ === 0) throw new Error('boom'); pushed.push(p); return true; };
    const res = await applyLabels(r, { labels: [lab('a', 'high', 'bull'), lab('b', 'high', 'bull')] }, push, NOW);
    expect(res).toMatchObject({ ok: true, accepted: 2, pushed: 1 });
    expect(pushed).toHaveLength(1);
    expect(r.hashes.get(NEWS_KEYS.labels)!.has('a')).toBe(true);
    expect(r.kv.get(NEWS_KEYS.push('2026-12-04'))).toBe('2');
  });

  it('push 回 false（沒有任何裝置送達）：不計入 pushed，但計數不回滾', async () => {
    const { r } = setup(['a']);
    const res = await applyLabels(r, { labels: [lab('a', 'high', 'bull')] }, async () => false, NOW);
    expect(res).toMatchObject({ ok: true, accepted: 1, pushed: 0 });
    expect(r.kv.get(NEWS_KEYS.push('2026-12-04'))).toBe('1');
  });

  it('push 為 null：寫標籤但不推播、不動每日計數', async () => {
    const { r } = setup(['a']);
    const res = await applyLabels(r, { labels: [lab('a', 'high', 'bull')] }, null, NOW);
    expect(res).toMatchObject({ ok: true, accepted: 1, pushed: 0 });
    expect(r.kv.has(NEWS_KEYS.push('2026-12-04'))).toBe(false);
  });

  it('body 錯 → ok false，不寫入', async () => {
    const { r, push } = setup(['a']);
    const res = await applyLabels(r, { nope: 1 }, push, NOW);
    expect(res.ok).toBe(false);
    expect(r.hashes.get(NEWS_KEYS.labels)).toBeUndefined();
  });
});

describe('pushPayload', () => {
  it('標題依方向、內容是中文標題加幣種、tag 每則不同、點擊開 /news', () => {
    const l = { direction: 'bear', impact: 'high', coins: ['BTC', 'ETH'], titleZh: '交易所遭駭', summaryZh: 's', labeledAt: 0 } as NewsLabel;
    expect(pushPayload('x1', l)).toEqual({ title: '📰 利空', body: '交易所遭駭（BTC、ETH）', tag: 'news-x1', url: '/news' });
    expect(pushPayload('x', { ...l, direction: 'bull' }).title).toBe('📰 利多');
    expect(pushPayload('x', { ...l, direction: 'neutral' }).title).toBe('📰 重大消息');
  });
});
