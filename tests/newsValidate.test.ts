import { describe, expect, it } from 'vitest';
import { validateLabels } from '@/lib/news/validate';
import { checkNewsSecret } from '@/lib/news/auth';

const NOW = 1_800_000_000_000;
const ok = { id: 'a', direction: 'bull', impact: 'high', coins: ['BTC'], titleZh: '比特幣 ETF 核准', summaryZh: 'SEC 核准現貨 ETF。' };

describe('validateLabels', () => {
  const pending = new Set(['a', 'b']);

  it('合法的收下並補 labeledAt', () => {
    const r = validateLabels({ labels: [ok] }, pending, NOW);
    expect(r.error).toBeUndefined();
    expect(r.accepted).toEqual([{ id: 'a', label: { direction: 'bull', impact: 'high', coins: ['BTC'], titleZh: '比特幣 ETF 核准', summaryZh: 'SEC 核准現貨 ETF。', labeledAt: NOW } }]);
  });

  it('body 格式錯或超過 40 筆 → error', () => {
    expect(validateLabels(null, pending, NOW).error).toBeDefined();
    expect(validateLabels({ labels: 'x' }, pending, NOW).error).toBeDefined();
    expect(validateLabels({ labels: Array(41).fill(ok) }, pending, NOW).error).toBeDefined();
  });

  it('逐筆拒絕：未知或已判讀的 id、重複、列舉錯、太長、coins 錯', () => {
    const r = validateLabels({ labels: [
      { ...ok, id: 'zzz' },
      { ...ok, id: 'b', direction: 'up' },
      { ...ok, id: 'b', impact: 'huge' },
      { ...ok, id: 'b', titleZh: '字'.repeat(81) },
      { ...ok, id: 'b', summaryZh: '' },
      { ...ok, id: 'b', coins: [] },
      { ...ok, id: 'b', coins: ['A', 'B', 'C', 'D', 'E', 'F'] },
      { ...ok, id: 'b', coins: ['TOOLONGCOIN1'] },
      ok,
      ok,
    ] }, pending, NOW);
    expect(r.accepted.map(x => x.id)).toEqual(['a']);
    expect(r.rejected.map(x => x.id)).toEqual(['zzz', 'b', 'b', 'b', 'b', 'b', 'b', 'b', 'a']);
    expect(r.rejected.at(-1)!.reason).toBe('重複');
  });

  it('字串前後空白會修掉；中文字數用字元算', () => {
    const r = validateLabels({ labels: [{ ...ok, titleZh: `  ${'字'.repeat(80)}  `, coins: [' ETH '] }] }, pending, NOW);
    expect(r.accepted[0].label.titleZh).toHaveLength(80);
    expect(r.accepted[0].label.coins).toEqual(['ETH']);
  });
});

describe('checkNewsSecret', () => {
  it('沒設密鑰 → missing；錯的 → bad；對的 → ok', () => {
    expect(checkNewsSecret('Bearer x', undefined)).toBe('missing');
    expect(checkNewsSecret('Bearer x', '')).toBe('missing');
    expect(checkNewsSecret(null, 's3cret')).toBe('bad');
    expect(checkNewsSecret('Bearer wrong', 's3cret')).toBe('bad');
    expect(checkNewsSecret('Bearer s3cret', 's3cret')).toBe('ok');
    expect(checkNewsSecret('Bearer s3cret', 's3cret\n')).toBe('ok');
    expect(checkNewsSecret('Bearer s3cret', ' \n')).toBe('missing');
    expect(checkNewsSecret('Bearer   s3cret', 's3cret')).toBe('ok');
    expect(checkNewsSecret('s3cret', 's3cret')).toBe('bad');
    expect(checkNewsSecret('bearer s3cret', 's3cret')).toBe('bad');
  });
});
