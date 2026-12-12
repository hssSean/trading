import { describe, expect, it } from 'vitest';
import { decidePipelinePush, parsePipelineState, pipelineStale, pipelineStatusLine, PIPELINE_STALE_MS } from '../src/lib/pipeline/alert';

const N = (at: number, kind: string, id = 's4@v1') => JSON.stringify({ at, kind, id, msg: `m${at}` });

describe('decidePipelinePush', () => {
  it('只推比上次新的，舊到新，回新的 sentAt', () => {
    const d = decidePipelinePush([N(30, 'paused'), N(20, 'ready_for_approval'), N(10, 'rejected')], 15);
    expect(d.push.map(p => p.body)).toEqual(['m20', 'm30']);
    expect(d.push[0].title).toMatch(/等你核准/);
    expect(d.newSentAt).toBe(30);
  });
  it('沒有新的 → 不推、sentAt 不變；壞資料略過', () => {
    const d = decidePipelinePush([N(10, 'rejected'), 'not json', { at: 'x' }], 10);
    expect(d.push).toEqual([]);
    expect(d.newSentAt).toBe(10);
  });
  it('一次最多推 max 則：先推最舊的，已推到停在最後推出的那則，剩下的下次推（不再跳過）', () => {
    const list = [7, 6, 5, 4, 3, 2, 1].map(t => N(t, 'rejected', `x${t}`));
    const d = decidePipelinePush(list, 0, 5);
    expect(d.push.map(p => p.body)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(d.newSentAt).toBe(5);
    expect(d.remaining).toBe(2);
    const d2 = decidePipelinePush(list, d.newSentAt, 5);
    expect(d2.push.map(p => p.body)).toEqual(['m6', 'm7']);
    expect(d2.remaining).toBe(0);
  });
  it('分級通知（review_keep_small）有對應標題', () => {
    expect(decidePipelinePush([N(1, 'review_keep_small', 's1@ledger')], 0).push[0].title).toMatch(/可小額實盤/);
  });
  it('Upstash 自動解析成物件也吃', () => {
    expect(decidePipelinePush([{ at: 5, kind: 'validated', id: 'a@v1', msg: 'ok' }], 0).push).toHaveLength(1);
  });
});

describe('pipeline 狀態', () => {
  const s = { at: 1000, weeklyAt: 1000, nTrials: 197, versions: {
    'br@ledger': { stage: 'paper', risk_factor: null, paperN: 53, paperMeanR: 0.284, paperNeed: 100, liveN: null, liveMeanR: null, failed: null, note: null },
    's4@v1': { stage: 'awaiting_approval', risk_factor: null, paperN: 31, paperMeanR: 0.2, paperNeed: 30, liveN: null, liveMeanR: null, failed: null, note: null },
  } };
  it('停擺判斷', () => {
    expect(pipelineStale(parsePipelineState(JSON.stringify(s)), 1000 + PIPELINE_STALE_MS + 1)).toBe(true);
    expect(pipelineStale(parsePipelineState(s), 1000 + 86_400_000)).toBe(false);
    expect(pipelineStale(null, 1e15)).toBe(false);
  });
  it('status 一行：等核准要標出來', () => {
    const line = pipelineStatusLine(parsePipelineState(s), 1000 + 86_400_000);
    expect(line).toMatch(/有策略等你核准/);
    expect(line).toMatch(/br@ledger 紙上 53\/100 \+0\.28R/);
    expect(pipelineStatusLine(null, 0)).toMatch(/還沒跑過/);
  });
});

import { shadowStatusLine } from '../src/lib/pipeline/alert';
describe('shadowStatusLine', () => {
  it('分別列出含傳統金融與只含加密、標明只追蹤', () => {
    const line = shadowStatusLine({ at: 0, start: '2026-12-12', note: '', names: { a: 'XSTREND v2' },
      results: { a: { all: { days: 5, cum: 0.03, crypto_contrib: 0.01, tradfi_contrib: 0.02 }, crypto: { days: 5, cum: 0.005 } } } }, 86_400_000);
    expect(line).toMatch(/門檻未過，只追蹤/);
    expect(line).toMatch(/含傳統金融 \+3\.0%（加密 \+1\.0%／傳統金融 \+2\.0%）、只含加密 \+0\.5%/);
    expect(shadowStatusLine(null, 0)).toMatch(/還沒跑過/);
  });
});
