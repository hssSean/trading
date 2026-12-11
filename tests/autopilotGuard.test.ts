import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { autopilotOrderAllowed, GUARDRAILS, type OrderCheckInput } from '../src/lib/autopilot/guard';

const NOW = 1_800_000_000_000;
const G = { ...GUARDRAILS, autopilot_enabled: true, total_capital_usdt: 1000, per_strategy_capital_usdt: 500, max_live_strategies: 2, risk_per_trade: 0.005, account_max_drawdown: 0.15, daily_loss_usdt: 0 };
const base = (): OrderCheckInput => ({
  guard: G, killSwitchActive: false, haltFlag: null, strategy: 'a@v1', riskUsdt: 0.25,
  alloc: { at: NOW - 86_400_000, enabled: true, halted: null, sha256: 'x', alloc: { 'a@v1': { tier: 1, capitalUsdt: 50, riskPerTradeUsdt: 0.25, family: 'a' } } },
  openRiskByStrategy: {}, equity: 1000, peakEquity: 1000, loss24hUsdt: 0,
});
const why = (o: Partial<OrderCheckInput>) => autopilotOrderAllowed({ ...base(), ...o }, NOW).reason;

describe('autopilotOrderAllowed', () => {
  it('全部合格才放行', () => expect(autopilotOrderAllowed(base(), NOW)).toEqual({ ok: true, reason: null }));
  it('出貨的護欄檔：總開關關、資金 0 → 一律不准', () => {
    expect(GUARDRAILS.autopilot_enabled).toBe(false);
    expect(GUARDRAILS.total_capital_usdt).toBe(0);
    expect(why({ guard: GUARDRAILS })).toMatch(/總開關/);
  });
  it('kill switch、停機旗標、研究端停機', () => {
    expect(why({ killSwitchActive: true })).toMatch(/kill switch/);
    expect(why({ haltFlag: '手動' })).toMatch(/停機/);
    expect(why({ alloc: { ...base().alloc!, halted: '回撤' } })).toMatch(/研究端已停機/);
  });
  it('分配被寫錯也突破不了護欄', () => {
    const big = { ...base().alloc!, alloc: { 'a@v1': { tier: 4, capitalUsdt: 5000, riskPerTradeUsdt: 999, family: 'a' } } };
    expect(why({ alloc: big })).toMatch(/總資金上限/);
    const many = { ...base().alloc!, alloc: Object.fromEntries(['a@v1', 'b@v1', 'c@v1'].map(k => [k, { tier: 1, capitalUsdt: 50, riskPerTradeUsdt: 0.25, family: k }])) };
    expect(why({ alloc: many })).toMatch(/上限 2/);
    const fat = { ...base().alloc!, alloc: { 'a@v1': { tier: 1, capitalUsdt: 50, riskPerTradeUsdt: 10, family: 'a' } } };
    expect(why({ alloc: fat, riskUsdt: 5 })).toMatch(/每筆上限 0\.25/);   // 每筆以 capital × risk_per_trade 為準
  });
  it('沒分到資金、分配過期', () => {
    expect(why({ strategy: 'z@v1' })).toMatch(/沒有分到資金/);
    expect(why({ alloc: { ...base().alloc!, at: NOW - 11 * 86_400_000 } })).toMatch(/10 天/);
  });
  it('持倉風險、帳戶回撤、每日虧損、讀不到損益', () => {
    expect(why({ openRiskByStrategy: { 'a@v1': 9.9 } })).toMatch(/資金 50 的 20%/);
    expect(why({ equity: 840, peakEquity: 1000 })).toMatch(/回撤/);
    expect(why({ loss24hUsdt: 30 })).toMatch(/近 24 小時虧損/);
    expect(why({ loss24hUsdt: null })).toMatch(/讀不到/);
  });
});

describe('config/guardrails.json 只有人能改', () => {
  it('src／scripts 沒有任何程式寫入它', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|js|mjs)$/.test(f)) files.push(p); } };
    walk('src'); walk('scripts');
    const bad = files.filter(p => { const s = readFileSync(p, 'utf8'); return /guardrails/.test(s) && /(writeFile|appendFile|createWriteStream)[^\n]*guardrails|guardrails[^\n]*(writeFile|appendFile)/.test(s); });
    expect(bad).toEqual([]);
  });
});
