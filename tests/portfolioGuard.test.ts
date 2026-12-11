import { describe, expect, it } from 'vitest';
import { checkPortfolio, corrRisk, limitsFromEnv, openRiskUsdt, SHADOW_LIMITS, type RiskPos } from '../src/engine/portfolioGuard';

const L = { ...SHADOW_LIMITS };
const pos = (n: number, side: 1 | -1, risk: number, strategy = 's1'): RiskPos[] =>
  Array.from({ length: n }, (_, i) => ({ strategy, symbol: `C${i}${side}USDT`, side, riskUsdt: risk }));
const cand = (side: 1 | -1 = 1, risk = 10): RiskPos => ({ strategy: 'br', symbol: 'NEWUSDT', side, riskUsdt: risk });

describe('openRiskUsdt', () => {
  it('多：數量 ×（進場 − 止損）；止損移到保本以上 = 0', () => {
    expect(openRiskUsdt({ side: 1, entry: 100, stop: 90, qty: 2 })).toBe(20);
    expect(openRiskUsdt({ side: 1, entry: 100, stop: 101, qty: 2 })).toBe(0);
    expect(openRiskUsdt({ side: -1, entry: 100, stop: 110, qty: 1 })).toBe(10);
  });
});

describe('corrRisk', () => {
  it('完全相關 = 直接相加；多空互抵', () => {
    expect(corrRisk(pos(4, 1, 10), 1)).toBeCloseTo(40);
    expect(corrRisk([...pos(1, 1, 10), ...pos(1, -1, 10)], 1)).toBeCloseTo(0);
    expect(corrRisk(pos(4, 1, 10), 0)).toBeCloseTo(20);
  });
});

describe('checkPortfolio', () => {
  it('四個策略各自開滿 20%（同帳戶 80%）→ 擋', () => {
    const ps = [...pos(5, 1, 40, 's3a'), ...pos(5, 1, 40, 's3b'), ...pos(5, 1, 40, 's1'), ...pos(5, 1, 40, 'br')]; // 每個 4%
    const r = checkPortfolio({ equity: 1000, peakEquity: 1000, positions: ps, candidate: cand(), limits: L });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/總風險/);
  });
  it('總量還有空間但全同方向、相關性高 → 相關性擋', () => {
    const r = checkPortfolio({ equity: 1000, peakEquity: 1000, positions: pos(10, 1, 11), candidate: cand(1, 11), limits: { ...L, maxTotalRisk: 0.5, maxSideRisk: 0.5 } });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/相關性/);
  });
  it('同方向擋、反方向可以（對沖）', () => {
    const ps = pos(10, 1, 11);
    expect(checkPortfolio({ equity: 1000, peakEquity: 1000, positions: ps, candidate: cand(1, 11), limits: { ...L, maxTotalRisk: 1, maxCorrRisk: 1 } }).reason).toMatch(/同方向/);
    expect(checkPortfolio({ equity: 1000, peakEquity: 1000, positions: ps, candidate: cand(-1, 11), limits: { ...L, maxTotalRisk: 1, maxCorrRisk: 1 } }).ok).toBe(true);
  });
  it('帳戶回撤超過上限 → 全部停開', () => {
    const r = checkPortfolio({ equity: 740, peakEquity: 1000, positions: [], candidate: cand(1, 1), limits: L });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/回撤/);
  });
  it('空帳戶、小部位 → 過；讀不到權益 → 擋', () => {
    expect(checkPortfolio({ equity: 1000, peakEquity: 1000, positions: [], candidate: cand(1, 10), limits: L }).ok).toBe(true);
    expect(checkPortfolio({ equity: 0, peakEquity: 1000, positions: [], candidate: cand(1, 10), limits: L }).ok).toBe(false);
  });
});

describe('limitsFromEnv', () => {
  it('都沒設 = null（影子模式）；設一部分用保守預設補齊', () => {
    expect(limitsFromEnv({})).toBeNull();
    expect(limitsFromEnv({ PORTFOLIO_MAX_RISK: '0.2' })).toMatchObject({ maxTotalRisk: 0.2, maxSideRisk: 0.12, maxDrawdown: 0.25 });
    expect(limitsFromEnv({ PORTFOLIO_MAX_RISK: 'abc' })).toBeNull();
  });
});
