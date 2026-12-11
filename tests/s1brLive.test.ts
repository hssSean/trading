import { describe, it, expect } from 'vitest';
import { planActions, sizeSb, capSkip, checkSb, netR, type LedgerPos, type SbPos } from '../src/engine/s1brLive';

const H = 3_600_000;
const lp = (o: Partial<LedgerPos> = {}): LedgerPos => ({ id: 'XUSDT:0', acct: 's1', symbol: 'XUSDT', entryT: 0, stop: 90, entry: 100, ...o });
const sp = (o: Partial<SbPos> = {}): SbPos => ({
  id: 'XUSDT:0', acct: 's1', symbol: 'XUSDT', side: 1, ledgerEntry: 100, entry: 100, stop0: 90, stop: 90, qty0: 9, tpQty: 3,
  stopAlgoId: 1, tpAlgoId: 2, stopQty: 9, partial: false, entryAt: 0, miss: 0, stopFailures: 0, ...o,
});
const flt = { stepSize: 1, minQty: 1, minNotional: 5 };

describe('planActions', () => {
  it('新倉、太晚、已處理、帳本出場', () => {
    const ledger = new Map([
      ['A:0', lp({ id: 'A:0', entryT: 0 })],
      ['B:0', lp({ id: 'B:0', entryT: -4 * H })],
      ['C:0', lp({ id: 'C:0' })],
    ]);
    const live = new Map([['D:0', sp({ id: 'D:0' })], ['C:0', sp({ id: 'C:0' })]]);
    const r = planActions(ledger, live, new Set(['C:0']), 1 * H);
    expect(r.open.map(x => x.id)).toEqual(['A:0']);
    expect(r.late.map(x => x.id)).toEqual(['B:0']);
    expect(r.exit.map(x => x.id)).toEqual(['D:0']);
  });
  it('已 seen 的太晚單不重複記', () => {
    const r = planActions(new Map([['B:0', lp({ id: 'B:0', entryT: -4 * H })]]), new Map(), new Set(['B:0']), H);
    expect(r.late).toEqual([]);
  });
});

describe('sizeSb', () => {
  it('做多：權益 1% ÷ 止損距離', () => {
    expect(sizeSb(10000, 100, 90, 1, flt)).toEqual({ qty: 10, minQtyUsed: false });
  });
  it('做空：止損在上方', () => {
    expect(sizeSb(10000, 100, 110, -1, flt)).toEqual({ qty: 10, minQtyUsed: false });
  });
  it('止損在錯邊', () => {
    expect('skip' in sizeSb(10000, 100, 110, 1, flt)).toBe(true);
  });
  it('最小量：1.5 倍以內用最小量，否則 skip', () => {
    expect(sizeSb(800, 100, 90, 1, flt)).toEqual({ qty: 1, minQtyUsed: true }); // 預算 8，最小量風險 10 ≤ 12
    expect('skip' in sizeSb(100, 100, 90, 1, flt)).toBe(true);                  // 預算 1，最小量風險 10 > 1.5
  });
});

describe('capSkip', () => {
  it('20 筆上限', () => {
    const live = new Map(Array.from({ length: 20 }, (_, i) => [`${i}`, sp({ id: `${i}` })]));
    expect(capSkip('s1', live)).toMatch(/上限/);
    expect(capSkip('br', live)).toBeNull();
  });
});

describe('checkSb', () => {
  it('部位歸零 → closed', () => expect(checkSb(sp(), 0, new Set([1, 2]), 100).kind).toBe('closed'));
  it('止盈成交', () => expect(checkSb(sp(), 6, new Set([1]), 108).kind).toBe('tp_filled'));
  it('部位變小但止盈單還在 → 不當成交，只把止損數量改小', () => expect(checkSb(sp(), 6, new Set([1, 2]), 108).kind).toBe('stop_resize'));
  it('止損不見：做多價格穿過', () => expect(checkSb(sp(), 9, new Set([2]), 89)).toEqual({ kind: 'stop_missing', priceThrough: true }));
  it('止損不見：做空沒穿過', () => {
    expect(checkSb(sp({ side: -1, stop0: 110, stop: 110 }), 9, new Set([2]), 105)).toEqual({ kind: 'stop_missing', priceThrough: false });
  });
  it('止損數量不符 → stop_resize', () => expect(checkSb(sp({ stopQty: 8 }), 9, new Set([1, 2]), 100).kind).toBe('stop_resize'));
  it('止盈不見但部位沒變：第一次 wait、第二次 tp_missing', () => {
    expect(checkSb(sp(), 9, new Set([1]), 100).kind).toBe('wait');
    expect(checkSb(sp({ miss: 1 }), 9, new Set([1]), 108)).toEqual({ kind: 'tp_missing', priceThrough: true });
  });
  it('BR 沒有止盈單', () => expect(checkSb(sp({ acct: 'br', side: -1, stop: 110, stop0: 110, tpQty: 0, tpAlgoId: null }), 9, new Set([1]), 100).kind).toBe('ok'));
});

describe('netR', () => {
  it('做多：已實現－手續費＋資金費 ÷ 1R', () => {
    const r = netR(sp({ qty0: 10 }), [
      { side: 'BUY', price: '100', qty: '10', realizedPnl: '0', commission: '0.5', time: 1 },
      { side: 'SELL', price: '120', qty: '10', realizedPnl: '200', commission: '0.5', time: 2 },
    ], -1);
    expect(r.net).toBeCloseTo(198);
    expect(r.R).toBeCloseTo(1.98);
    expect(r.exitAvg).toBe(120);
  });
  it('做空：出場價看 BUY', () => {
    const r = netR(sp({ side: -1, stop0: 110, qty0: 10 }), [
      { side: 'SELL', price: '100', qty: '10', realizedPnl: '0', commission: '0', time: 1 },
      { side: 'BUY', price: '110', qty: '10', realizedPnl: '-100', commission: '0', time: 2 },
    ], 0);
    expect(r.R).toBeCloseTo(-1);
    expect(r.exitAvg).toBe(110);
  });
});

// ── 執行層：假交易所 ─────────────────────────────────────────────
import { runS1BrLive, newSbState, type SbClient, type SbStore, type SbCtx, type SbState } from '../src/engine/s1brLive';

function memStore(h: Record<string, Record<string, string>> = {}): SbStore & { h: typeof h; list: string[] } {
  const list: string[] = [];
  return {
    h, list,
    async hgetall(k) { return h[k] ?? null; },
    async hset(k, o) { h[k] = { ...(h[k] ?? {}), ...o }; return 1; },
    async hdel(k, ...f) { for (const x of f) delete h[k]?.[x]; return 1; },
    async lpush(_k, ...v) { list.push(...v); return 1; },
    async ltrim() { return 'OK'; },
  };
}

function fakeEx(o: { price?: number; otherPos?: string } = {}) {
  const amt: Record<string, number> = {};
  if (o.otherPos) amt[o.otherPos] = 5;
  const algos: { algoId: number; symbol: string; type: string; side: string; qty?: number; px?: number }[] = [];
  const placed: { symbol: string; side: string; type: string; quantity?: number; stopPrice?: number; reduceOnly?: boolean }[] = [];
  let id = 100;
  const price = o.price ?? 100;
  const c: SbClient = {
    async getBalance() { return [{ asset: 'USDT', balance: '10000' }]; },
    async getPositionRisk(s?: string) {
      const all = Object.entries(amt).map(([symbol, a]) => ({ symbol, positionAmt: String(a), entryPrice: a ? String(price) : '0' }));
      return s ? all.filter(x => x.symbol === s) : all;
    },
    async getOpenOrders() { return []; },
    async getOpenAlgoOrders() { return algos.map(a => ({ algoId: a.algoId, symbol: a.symbol })); },
    async getUserTrades() { return []; },
    async getIncome() { return []; },
    async setLeverage() { return {}; },
    async setMarginType() { return {}; },
    async placeOrder(p) {
      placed.push(p);
      if (p.type === 'MARKET') amt[p.symbol] = (amt[p.symbol] ?? 0) + (p.side === 'BUY' ? 1 : -1) * (p.quantity ?? 0);
      else algos.push({ algoId: ++id, symbol: p.symbol, type: p.type, side: p.side, qty: p.quantity, px: p.stopPrice });
      return { orderId: id };
    },
    async cancelOrder(_s, oid) { const i = algos.findIndex(a => a.algoId === oid); if (i >= 0) algos.splice(i, 1); return {}; },
    async tickerPrice() { return price; },
  };
  return { c, amt, algos, placed };
}

const filters = new Map([['XUSDT', { stepSize: 1, tickSize: 0.01, minNotional: 5, minQty: 1 }], ['YUSDT', { stepSize: 1, tickSize: 0.01, minNotional: 5, minQty: 1 }]]);
const ledgerKey = (acct: 's1' | 'br', p: Partial<LedgerPos>) => ({ [`s3s1:${acct}:open`]: { [p.id!]: JSON.stringify({ acct, ...p }) } });
const ctxOf = (c: SbClient, store: SbStore, now: number, dryRun = false): SbCtx =>
  ({ client: c, store, filters, notify: async () => undefined, log: () => undefined, dryRun, now, entryConfirmWaitMs: 0 });

describe('runS1BrLive', () => {
  const T0 = 1000 * H;
  it('S1 新倉：市價買、止損＋1/3 止盈、存檔', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const st = newSbState();
    await runS1BrLive(ctxOf(ex.c, store, T0 + H), st);
    expect(ex.placed.map(p => `${p.type}:${p.side}:${p.quantity}`)).toEqual(['MARKET:BUY:10', 'STOP_MARKET:SELL:10', 'TAKE_PROFIT_MARKET:SELL:3']);
    expect(ex.placed[2].stopPrice).toBeCloseTo(107.5);
    expect(JSON.parse(store.h['s1br-live:pos']['XUSDT:1']).ledgerEntry).toBe(99);
    expect(JSON.parse(store.h['s1br-live:meta'].seen)['XUSDT:1']).toBe(T0 + H);
  });
  it('BR 新倉：市價賣、止損 BUY、沒有止盈', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('br', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 110, entry: 101 }));
    await runS1BrLive(ctxOf(ex.c, store, T0 + H), newSbState());
    expect(ex.placed.map(p => `${p.type}:${p.side}:${p.quantity}`)).toEqual(['MARKET:SELL:10', 'STOP_MARKET:BUY:10']);
    expect(ex.amt.XUSDT).toBe(-10);
  });
  it('試跑：不下單、不寫真倉 key，紙上部位記在 s1br-dry', async () => {
    const ex = fakeEx({ price: 100 });
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const st = newSbState();
    await runS1BrLive(ctxOf(ex.c, store, T0 + H, true), st);
    expect(ex.placed).toEqual([]);
    expect(store.h['s1br-live:pos']).toBeUndefined();
    expect(store.h['s1br-live:meta']).toBeUndefined();
    const d = JSON.parse(store.h['s1br-dry:pos']['XUSDT:1']);
    expect(d).toMatchObject({ ledgerEntry: 99, entry: 100, stop: 90, qty: 10, entryT: T0, entryAt: T0 + H });
    // 帳本出場 → 紙上平倉，記滑價與延遲
    store.h['s3s1:s1:open'] = {};
    await runS1BrLive(ctxOf(ex.c, store, T0 + H + 10 * 60_000, true), st);
    expect(ex.placed).toEqual([]);
    expect(store.h['s1br-dry:pos']['XUSDT:1']).toBeUndefined();
    const r = JSON.parse(store.h['s1br-dry:done']['XUSDT:1']);
    expect(r.entrySlipBps).toBeCloseTo(101.01, 1);
    expect(r.entryDelayMin).toBe(60);
    expect(r.grossR).toBeCloseTo(0);
  });
  it('試跑有訂單簿：進出場用走簿的均價，記點差與成本', async () => {
    const ex = fakeEx({ price: 100 });
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const book = { bids: [[99.9, 5], [99.5, 100]] as [number, number][], asks: [[100.1, 5], [100.5, 100]] as [number, number][] };
    const st = newSbState();
    const ctx = (now: number) => ({ ...ctxOf(ex.c, store, now, true), depth: async () => book });
    await runS1BrLive(ctx(T0 + H), st);
    const d = JSON.parse(store.h['s1br-dry:pos']['XUSDT:1']);
    expect(d.px).toBe('book');
    expect(d.entry).toBeCloseTo((5 * 100.1 + 5 * 100.5) / 10); // 10 顆：吃兩檔
    expect(d.spreadBps).toBeCloseTo(20);
    expect(d.tickerPx).toBe(100);
    store.h['s3s1:s1:open'] = {};
    await runS1BrLive(ctx(T0 + H + 10 * 60_000), st);
    const r = JSON.parse(store.h['s1br-dry:done']['XUSDT:1']);
    expect(r.exit).toBeCloseTo((5 * 99.9 + 5 * 99.5) / 10);
    expect(r.exitCostBps).toBeGreaterThan(0);
  });
  it('試跑訂單簿抓不到：退回 ticker', async () => {
    const ex = fakeEx({ price: 100 });
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    await runS1BrLive({ ...ctxOf(ex.c, store, T0 + H, true), depth: async () => { throw new Error('429'); } }, newSbState());
    expect(JSON.parse(store.h['s1br-dry:pos']['XUSDT:1'])).toMatchObject({ px: 'ticker', entry: 100 });
  });
  it('試跑：重啟後不重複紙上進場', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    await runS1BrLive(ctxOf(ex.c, store, T0 + H, true), newSbState());
    const n = store.list.length;
    await runS1BrLive(ctxOf(ex.c, store, T0 + H + 10 * 60_000, true), newSbState());
    expect(store.list.length).toBe(n);
    expect(Object.keys(store.h['s1br-dry:pos'])).toEqual(['XUSDT:1']);
  });
  it('帳戶層級風控擋下 → 不下單、記 skip', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const seen: number[] = [];
    const ctx = { ...ctxOf(ex.c, store, T0 + H), portfolio: async (c: { riskUsdt: number }) => { seen.push(c.riskUsdt); return { ok: false, reason: '帳戶總風險 30% > 15%' }; } };
    await runS1BrLive(ctx, newSbState());
    expect(ex.placed).toEqual([]);
    expect(seen).toEqual([100]); // 10 顆 ×（100 − 90）
    expect(JSON.parse(store.list[0]).reason).toMatch(/帳戶層級風控/);
  });
  it('該幣已有部位（例如 S3）→ 不進場、記 skip', async () => {
    const ex = fakeEx({ otherPos: 'XUSDT' });
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    await runS1BrLive(ctxOf(ex.c, store, T0 + H), newSbState());
    expect(ex.placed).toEqual([]);
    expect(JSON.parse(store.list[0]).reason).toMatch(/已有部位/);
  });
  it('太晚 → 不進場', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    await runS1BrLive(ctxOf(ex.c, store, T0 + 4 * H), newSbState());
    expect(ex.placed).toEqual([]);
    expect(JSON.parse(store.list[0]).reason).toMatch(/太晚/);
  });
  it('帳本出場 → 市價平剩餘；部位歸零後結算、刪 pos', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const st: SbState = newSbState();
    await runS1BrLive(ctxOf(ex.c, store, T0 + H), st);
    store.h['s3s1:s1:open'] = {}; // 帳本出場
    await runS1BrLive(ctxOf(ex.c, store, T0 + H + 10 * 60_000), st);
    expect(ex.placed.at(-1)).toMatchObject({ type: 'MARKET', side: 'SELL', quantity: 10, reduceOnly: true });
    expect(ex.amt.XUSDT).toBe(0);
    await runS1BrLive(ctxOf(ex.c, store, T0 + H + 11 * 60_000), st);
    expect(store.h['s1br-live:pos']['XUSDT:1']).toBeUndefined();
    expect(store.h['s1br-live:done']['XUSDT:1']).toBeDefined();
    expect(ex.algos).toEqual([]);
  });
  it('帳本讀不到 → 不當成出場', async () => {
    const ex = fakeEx();
    const store = memStore(ledgerKey('s1', { id: 'XUSDT:1', symbol: 'XUSDT', entryT: T0, stop: 90, entry: 99 }));
    const st = newSbState();
    await runS1BrLive(ctxOf(ex.c, store, T0 + H), st);
    store.hgetall = async (k: string) => { if (k.startsWith('s3s1:')) throw new Error('redis down'); return store.h[k] ?? null; };
    await runS1BrLive(ctxOf(ex.c, store, T0 + H + 10 * 60_000), st);
    expect(ex.amt.XUSDT).toBe(10);
  });
});
