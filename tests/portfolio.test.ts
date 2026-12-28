import { describe, expect, it } from 'vitest';
import type { Position, SignalLog } from '@/lib/s3s1/engine';
import { buildCurve, buildPortfolio, type AcctInput, type PfTrade } from '@/lib/portfolio/build';
import { changeSince, drawdown, equityAt, filterTrades, localDayStart, localMonthStart, openR, openRStatus, signed, sliceCurve, strategyStats } from '@/lib/portfolio/metrics';
import { entryReason, exitPlan, exitReason } from '@/lib/portfolio/explain';

const H = 3_600_000, D = 24 * H;
const T0 = Date.UTC(2026, 11, 1);

function pos(p: Partial<Position> & Pick<Position, 'id' | 'acct' | 'symbol'>): Position {
  return {
    kind: 'BR', signalT: T0, entryT: T0 + H, stop: 110, entry: 100, f: 0.01, equityAtEntry: 100, qty: 1, riskUsdt: 1,
    minQtyUsed: false, vol: 1, dist: 0.1, breadth: 0.2, funding: 0, status: 'done', ...p,
  } as Position;
}
const done = (id: string, acct: Position['acct'], exitT: number, netR: number, pnl: number, extra: Partial<Position> = {}) =>
  pos({ id, acct, symbol: id.toUpperCase() + 'USDT', status: 'done', exitT, netR, exitReason: 'stop', pnlUsdt: pnl, ...extra });

const inputs: AcctInput[] = [
  { key: 'br', state: { equity: 103, peak: 103, trades: 2, wins: 2, lossStreak: 0, recent: [], halted: null, lastExit: {} },
    positions: [done('a', 'br', T0 + 2 * D, 1, 1, { side: -1 }), done('b', 'br', T0 + 4 * D, 2, 2, { side: -1 })] },
  { key: 'ds', state: { equity: 98, peak: 100, trades: 1, wins: 0, lossStreak: 1, recent: [], halted: null, lastExit: {} },
    positions: [done('c', 'ds', T0 + 3 * D, -2, -2, { kind: 'DS' }), pos({ id: 'd', acct: 'ds', symbol: 'DUSDT', kind: 'DS', status: 'open', entryT: T0 + 5 * D })] },
];
const NOW = T0 + 6 * D;

describe('資金曲線', () => {
  it('總資金 = 各帳戶權益相加，事件依平倉時間排序，各帳戶只在自己的單平倉時更新', () => {
    const { curve, check } = buildCurve(inputs, NOW);
    expect(curve.map(p => p.equity)).toEqual([200, 201, 199, 201, 201]);
    expect(curve[0].equity).toBe(200);
    expect(check.diff).toBeCloseTo(0, 9);
    expect(check.stateSum).toBe(201);
    expect(check.missingEquity).toBe(0);
  });
  it('結算順序與平倉時間不同時，曲線仍照平倉時間累加損益（不用 equityAfter）', () => {
    const x: AcctInput[] = [{ key: 'br', state: { equity: 103, peak: 103, trades: 2, wins: 2, lossStreak: 0, recent: [], halted: null, lastExit: {} },
      positions: [done('p', 'br', T0 + 4 * D, 2, 2, { equityAfter: 101 }), done('q', 'br', T0 + 2 * D, 1, 1, { equityAfter: 103 })] }];
    const { curve, check } = buildCurve(x, NOW);
    expect(curve.map(p => p.equity)).toEqual([100, 101, 103, 103]);
    expect(check.diff).toBeCloseTo(0, 9);
  });
  it('缺損益的已平倉單不編造，計入 missingEquity，最後一點以帳戶權益為準', () => {
    const bad: AcctInput[] = [{ key: 'br', state: { equity: 105, peak: 105, trades: 1, wins: 1, lossStreak: 0, recent: [], halted: null, lastExit: {} },
      positions: [pos({ id: 'x', acct: 'br', symbol: 'XUSDT', status: 'done', exitT: T0 + D, netR: 1 })] }];
    const { curve, check } = buildCurve(bad, NOW);
    expect(check.missingEquity).toBe(1);
    expect(curve[curve.length - 1].equity).toBe(105);
    expect(check.diff).toBeCloseTo(5, 9);
  });
});

describe('變化與回撤', () => {
  const { curve } = buildCurve(inputs, NOW);
  it('equityAt 取該時間點之前最後一個點', () => {
    expect(equityAt(curve, T0 + 3.5 * D)).toBe(199);
    expect(equityAt(curve, T0 - D)).toBe(200);
  });
  it('changeSince：金額與相對當時權益的百分比', () => {
    const c = changeSince(curve, T0 + 3.5 * D, 201);
    expect(c.abs).toBe(2);
    expect(c.pct).toBeCloseTo(2 / 199 * 100, 9);
  });
  it('drawdown：離歷史高點掉多少；在高點 = 0', () => {
    expect(drawdown(curve, 199).ddPct).toBeCloseTo(2 / 201 * 100, 9);
    expect(drawdown(curve, 201).ddPct).toBe(0);
  });
  it('本地時間的日界線與月界線（台灣 +480 分）', () => {
    const t = Date.UTC(2026, 11, 28, 20, 0);   // UTC 20:00 = 台灣 12/29 04:00
    expect(localDayStart(t, 480)).toBe(Date.UTC(2026, 11, 28, 16, 0));
    expect(localMonthStart(Date.UTC(2026, 11, 31, 17, 0), 480)).toBe(Date.UTC(2026, 11, 31, 16, 0));   // 台灣已是 1/1
  });
  it('sliceCurve：起點補區間開始時的權益', () => {
    const s = sliceCurve(curve, '1w', T0 + 8 * D);
    expect(s[0].t).toBe(T0 + D);
    expect(s[0].equity).toBe(200);
    expect(sliceCurve(curve, 'all', NOW)).toBe(curve);
  });
});

describe('持倉 R 與統計', () => {
  it('openR：做多、做空、無停損距離', () => {
    expect(openR({ entry: 100, stop: 90, side: 1 }, 115)).toBeCloseTo(1.5);
    expect(openR({ entry: 100, stop: 110, side: -1 }, 115)).toBeCloseTo(-1.5);
    expect(openR({ entry: 100, stop: 100, side: 1 }, 110)).toBeNull();
    expect(openR({ entry: 100, stop: 90, side: 1 }, null)).toBeNull();
  });
  it('strategyStats：只算已平倉；沒單的策略 n = 0、avgR = null', () => {
    const p = buildPortfolio({ inputs, signals: [], now: NOW, retired: {}, dsHi: 4, ledgerRunAt: { s3: null, s1: null, br: null, ds: null, sq: null } });
    const s = strategyStats(p.trades, ['br', 'ds', 'sq']);
    expect(s[0]).toMatchObject({ n: 2, wins: 2, sumR: 3, avgR: 1.5 });
    expect(s[1]).toMatchObject({ n: 1, sumR: -2 });
    expect(s[2]).toMatchObject({ n: 0, avgR: null });
  });
  it('filterTrades：策略、多空、持倉／已平倉', () => {
    const p = buildPortfolio({ inputs, signals: [], now: NOW, retired: {}, dsHi: 4, ledgerRunAt: { s3: null, s1: null, br: null, ds: null, sq: null } });
    expect(filterTrades(p.trades, { acct: 'br', side: 'all', status: 'all' })).toHaveLength(2);
    expect(filterTrades(p.trades, { acct: 'all', side: 'short', status: 'all' })).toHaveLength(2);
    expect(filterTrades(p.trades, { acct: 'all', side: 'all', status: 'open' })).toHaveLength(1);
    expect(filterTrades(p.trades, { acct: 'ds', side: 'long', status: 'done' })).toHaveLength(1);
  });
  it('signed：正負號與真減號，−0 不帶號', () => {
    expect(signed(1.234, 2, 'R')).toBe('+1.23R');
    expect(signed(-0.5, 2, 'U')).toBe('−0.50U');
    expect(signed(-0.001, 2)).toBe('0.00');
    expect(signed(null)).toBe('—');
  });
});

describe('進場理由：只用真的存下來的數值', () => {
  const sig: SignalLog = { acct: 'br', symbol: 'AUSDT', signalT: T0, decision: 'open', close: 100, stop: 110, btcOk: true, breadth: 0.12, funding: -0.0001, at: T0,
    ind: { ema20: 99, ema50: 105, ema200: 130, rsi3: 85.4, atr14: 5, btcExt: -3.2 } };
  const mk = (signals: SignalLog[]) => buildPortfolio({
    inputs: [{ key: 'br', state: null, positions: [pos({ id: 'A', acct: 'br', symbol: 'AUSDT', side: -1 })] }],
    signals, now: NOW, retired: {}, dsHi: 4, ledgerRunAt: { s3: null, s1: null, br: null, ds: null, sq: null },
  }).trades[0];
  it('有訊號紀錄：寫出實際數值', () => {
    const r = entryReason(mk([sig]), 4);
    expect(r.recorded).toBe(true);
    expect(r.lines.join('')).toContain('85.4');
    expect(r.lines.join('')).toContain('EMA200');
  });
  it('沒有訊號紀錄：寫「當時沒有記錄」，不補編', () => {
    const r = entryReason(mk([]), 4);
    expect(r.recorded).toBe(false);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toContain('沒有記錄');
  });
  it('訊號只對 decision=open 且 acct／symbol／signalT 都相同的那一筆', () => {
    expect(mk([{ ...sig, decision: 'skip' }]).signal).toBeNull();
    expect(mk([{ ...sig, signalT: T0 + 1 }]).signal).toBeNull();
    expect(mk([{ ...sig, acct: 's1' }]).signal).toBeNull();
  });
  it('DS 缺欄位時寫破折號而不是 NaN', () => {
    const t: PfTrade = { ...mk([]), kind: 'DS', signal: { ind: { score: 4.2 }, btcOk: true, breadth: 0.1, close: 1, stop: 0.9, at: T0 } };
    const txt = entryReason(t, 4.077).lines.join('');
    expect(txt).toContain('4.20');
    expect(txt).not.toContain('NaN');
  });
  it('出場原因白話；持倉中的出場條件', () => {
    const t = mk([]);
    expect(exitReason({ ...t, exitReason: 'ema' })).toContain('反彈結束');
    expect(exitReason({ ...t, status: 'open' })).toBe('還沒出場。');
    expect(exitReason({ ...t, kind: 'DS', exitReason: 'time' })).toContain('24 小時');
    expect(exitPlan({ ...t, kind: 'DS' }).stopText).toBe('沒有停損');
    expect(exitPlan({ ...t, kind: 'S1', side: 1, entry: 100, stop: 90 }).tpText).toContain('107.5');
  });
});

describe('舊持倉不顯示誤導的目前 R', () => {
  const run = { s3: null, s1: null, br: NOW, ds: NOW, sq: null };
  it('帳本新鮮、DS 未到期 → 可以顯示', () => {
    expect(openRStatus({ acct: 'br', kind: 'BR', entryT: NOW - D }, run, NOW + H).ok).toBe(true);
    expect(openRStatus({ acct: 'ds', kind: 'DS', entryT: NOW - 5 * H }, run, NOW + 0.5 * H).ok).toBe(true);
  });
  it('帳本太久沒記帳 → 不顯示並說明（BTW 那種：快照 12/22、現在 12/28）', () => {
    const r = openRStatus({ acct: 'ds', kind: 'DS', entryT: NOW - 3 * H }, run, NOW + 6 * D);
    expect(r.ok).toBe(false);
    expect((r as { reason: string }).reason).toContain('沒記帳');
  });
  it('DS 已過 24 小時＋寬限還沒結算（帳本有在跑）→ 不顯示', () => {
    const r = openRStatus({ acct: 'ds', kind: 'DS', entryT: NOW - 27 * H }, run, NOW + 0.5 * H);
    expect(r.ok).toBe(false);
    expect((r as { reason: string }).reason).toContain('24 小時');
  });
  it('沒有記帳時間資料的帳本（例如從沒跑過）不誤報過期', () => {
    expect(openRStatus({ acct: 's1', kind: 'S1', entryT: NOW - D }, run, NOW).ok).toBe(true);
  });
});
