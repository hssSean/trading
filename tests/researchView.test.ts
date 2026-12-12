import { describe, expect, it } from 'vitest';
import { researchList, ledgerReview, prettyName } from '../src/lib/s3s1/researchView';
import type { PipelineState } from '../src/lib/pipeline/alert';

const v = (stage: string, extra: Record<string, unknown> = {}) => ({ stage, risk_factor: null, paperN: null, paperMeanR: null, paperNeed: 30, liveN: null, liveMeanR: null, failed: null, note: null, ...extra });
const P: PipelineState = { at: 1, weeklyAt: 1, nTrials: 251, versions: {
  'ds@ledger': v('paper') as never,
  'pool-trend@trend-aaa': v('paper', { paperN: 12, paperMeanR: 0.31 }) as never,
  'xstrend@v2': v('rejected', { failed: ['沒碰過的幣池 Sharpe', '依試驗次數校正'] }) as never,
  's4@v1': v('rejected', { failed: ['交易筆數（開發幣種）'] }) as never,
  'idea-x@abc': v('awaiting_approval') as never,
} };
const shadow = { start: '2026-12-12', at: 0, names: { 'xstrend-v2': 'XSTREND v2' }, results: { 'xstrend-v2': { all: { days: 3, cum: 0.012 }, crypto: { days: 3, cum: -0.004 } } } };

describe('researchList', () => {
  it('合格（等核准、紙上、前向追蹤）排前面，沒通過的附原因，帳本不重複列', () => {
    const { qualified, rejected } = researchList(P, shadow as never);
    expect(qualified.map(i => i.id)).toEqual(['idea-x@abc', 'pool-trend@trend-aaa', 'shadow:xstrend-v2']);
    expect(qualified[1]).toMatchObject({ stageLabel: '紙上', progress: { have: 12, need: 30 }, detail: '紙上 12／30 筆・平均 +0.31R' });
    expect(qualified[2].detail).toMatch(/含傳統金融 \+1\.2%・只含加密 -0\.4%/);
    expect(rejected.map(i => i.id)).toEqual(['s4@v1', 'xstrend@v2']);
    expect(rejected[1].detail).toBe('沒過：沒碰過的幣池 Sharpe、依試驗次數校正');
    expect([...qualified, ...rejected].some(i => i.id.endsWith('@ledger'))).toBe(false);
  });
  it('沒有資料也不壞', () => {
    expect(researchList(null, null)).toEqual({ qualified: [], rejected: [] });
  });
  it('prettyName', () => {
    expect(prettyName('pool-trend@trend-aaa')).toBe('候選池 trend-aaa');
    expect(prettyName('xsmom@v2-guarded')).toBe('XSMOM v2-guarded');
  });
});

describe('ledgerReview', () => {
  const review = { 's3a@ledger': { conclusion: 'keep', tier: 'small', reason: '可小額' }, 'br@ledger': { conclusion: 'keep', tier: 'paper', reason: '紙上；前向有獲利但比回測弱：照跑' } };
  it('分級標籤；S3-B 跟著 S3-A；比回測弱有標記', () => {
    expect(ledgerReview(review as never, 's3b')).toMatchObject({ label: '可小額實盤', tier: 'small' });
    expect(ledgerReview(review as never, 'br')).toMatchObject({ label: '紙上', weaker: true });
    expect(ledgerReview(review as never, 'sq')).toBeNull();
  });
});
