import { describe, expect, it } from 'vitest';
import { decidePipelinePush, parsePipelineState, pipelineStale, pipelineStatusLine, PIPELINE_STALE_MS, pipelineDigest, shortLabel } from '../src/lib/pipeline/alert';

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


describe('pipelineDigest（同一批合併成一則）', () => {
  const NI = (at: number, kind: string, id: string) => JSON.stringify({ at, kind, id, msg: `完整內容 ${id}` });
  it('一則摘要：標題寫幾則與類型、內文一行一個策略與結論、不含完整 msg', () => {
    const list = [NI(3, 'rejected', 'pool-trend@a'), NI(1, 'rejected', 's4@v1'), NI(2, 'review_keep_small', 's1@ledger')];
    const d = pipelineDigest(list, 0);
    expect(d.push!.title).toBe('策略流程 3 則：新策略沒通過驗證 2、可小額實盤 1');
    expect(d.push!.body.split('\n')).toEqual(['・s4@v1：新策略沒通過驗證', '・s1@ledger：可小額實盤', '・pool-trend@a：新策略沒通過驗證', '完整內容在 App 策略總覽']);
    expect(d.push!.body).not.toMatch(/完整內容 s4/);
    expect(d.push!.tag).toBe('pipeline-digest');
    expect(d.newSentAt).toBe(3);
    expect(d.count).toBe(3);
  });
  it('分批不跳過：超過上限時收最舊的、已推到停在最後一則，剩下的下次再合併', () => {
    const list = Array.from({ length: 25 }, (_, i) => NI(i + 1, 'rejected', `v${i + 1}`)).reverse();
    const d = pipelineDigest(list, 0, 20, 12);
    expect(d.count).toBe(20);
    expect(d.newSentAt).toBe(20);
    expect(d.remaining).toBe(5);
    expect(d.push!.body).toMatch(/・v1：/);
    expect(d.push!.body).toMatch(/…另 8 則/);
    expect(d.push!.body).toMatch(/還有 5 則下次推/);
    const d2 = pipelineDigest(list, d.newSentAt, 20, 12);
    expect(d2.count).toBe(5);
    expect(d2.push!.body.split('\n').slice(0, 5)).toEqual(['・v21：新策略沒通過驗證', '・v22：新策略沒通過驗證', '・v23：新策略沒通過驗證', '・v24：新策略沒通過驗證', '・v25：新策略沒通過驗證']);
    expect(d2.remaining).toBe(0);
    expect(pipelineDigest(list, d2.newSentAt).push).toBeNull();          // 推完了就沒有
  });
  it('緊急類型（停機、暫停）標題加 ⛔；類型超過 3 種只列前 3', () => {
    const list = [NI(1, 'halt', '全部'), NI(2, 'rejected', 'a'), NI(3, 'validated', 'b'), NI(4, 'paper_failed', 'c')];
    const d = pipelineDigest(list, 0);
    expect(d.push!.title.startsWith('⛔ 策略流程 4 則：')).toBe(true);
    expect(d.push!.title).toMatch(/等 4 類$/);
  });
  it('shortLabel 去掉表情與「每週檢查：」，未知類型照原字', () => {
    expect(shortLabel('review_eliminate')).toBe('淘汰（停開新倉）');
    expect(shortLabel('rejected')).toBe('新策略沒通過驗證');
    expect(shortLabel('something_new')).toBe('something_new');
  });
});
