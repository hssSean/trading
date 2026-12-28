import { describe, expect, it } from 'vitest';
import { activeTab, TABS } from '../src/components/paper/Shell';
import { overviewHeadline, tradeSentence } from '../src/lib/portfolio/sentence';
import { gl, sgn } from '../src/components/paper/ui';

describe('報紙版：分頁與舊網址', () => {
  it('五個分頁，順序固定', () => {
    expect(TABS.map(t => t.label)).toEqual(['總覽', '交易', '訊號', '策略', '更多']);
    expect(TABS.map(t => t.href)).toEqual(['/', '/trades', '/signals', '/ledgers', '/more']);
  });
  it('舊網址對到正確的分頁（推播、書籤都要能用）', () => {
    expect(activeTab('/')).toBe('/');
    expect(activeTab('/portfolio')).toBe('/');
    expect(activeTab('/trades')).toBe('/trades');
    expect(activeTab('/signals')).toBe('/signals');
    expect(activeTab('/ledgers')).toBe('/ledgers');
    expect(activeTab('/strategies')).toBe('/ledgers');
    for (const p of ['/more', '/settings', '/legacy', '/legacy/signals', '/legacy/trades', '/health-check', '/news', '/office', '/analysis/BTCUSDT']) expect(activeTab(p)).toBe('/more');
  });
});

describe('一句話', () => {
  const t0 = Date.UTC(2026, 11, 26, 12) + 8 * 3_600_000;   // 讓本地日期在 12/26（避開時區換日）
  const base = { symbol: 'TAOUSDT', side: -1 as const, entryT: new Date(2026, 11, 26, 12).getTime(), exitT: undefined as number | undefined, status: 'open' as const };
  it('持倉：「做空 TAO，12/26 進場，還沒平倉。」', () => {
    expect(tradeSentence(base)).toBe('做空 TAO，12/26 進場，還沒平倉。');
    void t0;
  });
  it('已平倉：寫出平倉日', () => {
    expect(tradeSentence({ ...base, side: 1, status: 'done', exitT: new Date(2026, 11, 28, 9).getTime() })).toBe('做多 TAO，12/26 進場，12/28 平倉。');
  });
  it('總覽標題：賺、虧、持平都用數字寫成白話', () => {
    expect(overviewHeadline(5, 603.6261)).toBe('今天賺 5.00U，總資金來到 603.63U');
    expect(overviewHeadline(-2.631, 590)).toBe('今天虧 2.63U，總資金降到 590.00U');
    expect(overviewHeadline(0, 600)).toBe('今天沒有損益，總資金 600.00U');
    expect(overviewHeadline(0.001, 600)).toBe('今天沒有損益，總資金 600.00U');
  });
  it('賺虧一定有字或正負號', () => {
    expect(gl(1)).toBe('賺'); expect(gl(-1)).toBe('虧'); expect(gl(0)).toBe('平'); expect(gl(null)).toBe('平');
    expect(sgn(1.234, 2, 'U')).toBe('+1.23U'); expect(sgn(-0.5, 2, 'R')).toBe('−0.50R'); expect(sgn(-0.001, 2)).toBe('0.00');
  });
});

import { MASK, maskUrlSecret, maskValue } from '../src/lib/maskSecret';
describe('設定頁：密鑰預設遮住', () => {
  it('網址裡的 secret 整段遮住，其他部分照舊', () => {
    expect(maskUrlSecret('https://x.app/api/analyze?secret=abc%20123')).toBe(`https://x.app/api/analyze?secret=${MASK}`);
    expect(maskUrlSecret('https://x.app/api/analyze')).toBe('https://x.app/api/analyze');
  });
  it('按「顯示」才給原值', () => {
    expect(maskValue('my-secret', false)).toBe(MASK);
    expect(maskValue('my-secret', true)).toBe('my-secret');
  });
});
