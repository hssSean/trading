import { describe, expect, it } from 'vitest';
import { strategyBoard, healthSummary, type StatusResp } from '../src/lib/s3s1/statusView';

const base = (): StatusResp => ({
  ok: true, now: 10 * 3_600_000, retired: {}, review: {}, pipelineAt: null, health: null, autopilot: null, shadow: null,
});

describe('strategyBoard', () => {
  it('淘汰、待觀察（含進度）、未檢查；排序：待修 > 保留 > 待觀察 > 追蹤 > 未檢查 > 淘汰', () => {
    const s = base();
    s.retired = { s1: { reason: '要 9 年' }, ctrend: { reason: '要 4.6 年' } };
    s.review = { 'ds@ledger': { conclusion: 'observe', reason: '還差 10 個', fwdDays: 2, needDays: 12 }, 's1@ledger': { conclusion: 'eliminate', reason: 'x' } };
    s.shadow = { start: '2026-12-12', at: 0, names: { a: 'XSTREND v2' }, results: { a: { all: { days: 3 }, crypto: { days: 3 } } } };
    const rows = strategyBoard(s);
    expect(rows.find(r => r.key === 'ds')).toMatchObject({ status: 'observe', progress: { have: 2, need: 12 } });
    expect(rows.find(r => r.key === 's1')).toMatchObject({ status: 'retired', reason: '要 9 年' });
    expect(rows.find(r => r.key === 'shadow:a')).toMatchObject({ status: 'shadow', name: 'XSTREND v2' });
    expect(rows.at(-1)!.status).toBe('retired');
    expect(rows.find(r => r.key === 'sq')!.status).toBe('unknown');
  });
  it('review v2：keep 依分級顯示、優化中／待提出方案、前向進度', () => {
    const s = base();
    s.review = {
      'ds@ledger': { conclusion: 'keep', tier: 'paper', reason: '紙上', fwdDays: 2, needDays: 10 },
      's1@ledger': { conclusion: 'keep', tier: 'small', reason: '可小額', fwdDays: 13, needDays: 10 },
      'br@ledger': { conclusion: 'needs_proposals', reason: '沒登記方案' },
      'sq@ledger': { conclusion: 'optimizing', reason: '方案驗證中' },
    };
    const rows = strategyBoard(s);
    expect(rows.find(r => r.key === 'ds')).toMatchObject({ status: 'keep', label: '紙上', progress: { have: 2, need: 10 } });
    expect(rows.find(r => r.key === 's1')).toMatchObject({ status: 'keep', label: '可小額實盤', progress: null });
    expect(rows.find(r => r.key === 'br')).toMatchObject({ status: 'optimizing', label: '待提出方案' });
    expect(rows.find(r => r.key === 'sq')).toMatchObject({ status: 'optimizing', label: '優化中' });
    expect(rows[0].status).toBe('optimizing');
  });
  it('健康檢查 bad 優先於其他狀態（先修程式再判策略）', () => {
    const s = base();
    s.retired = { ds: { reason: 'x' } };
    s.health = { at: 0, findings: [{ key: 'ds.tech', level: 'bad', msg: '缺進場那根 1H' }] };
    expect(strategyBoard(s).find(r => r.key === 'ds')).toMatchObject({ status: 'error', reason: '缺進場那根 1H' });
  });
});

describe('healthSummary', () => {
  it('bad／warn／ok／沒跑過', () => {
    expect(healthSummary(null, 0).level).toBe('none');
    expect(healthSummary({ at: 0, findings: [] }, 3_600_000).text).toMatch(/都正常（1 小時前/);
    expect(healthSummary({ at: 0, findings: [{ key: 'x', level: 'warn', msg: 'w' }] }, 0).level).toBe('warn');
    const b = healthSummary({ at: 0, findings: [{ key: 'x', level: 'bad', msg: 'b' }, { key: 'y', level: 'warn', msg: 'w' }] }, 0);
    expect(b).toMatchObject({ level: 'bad', items: ['b'] });
  });
});
