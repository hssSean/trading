import { describe, expect, it } from 'vitest';
import { makePortfolioCheck, readPositions, type PortfolioStore } from '../src/engine/portfolioLive';
import { SHADOW_LIMITS } from '../src/engine/portfolioGuard';

function store(h: Record<string, Record<string, string>> = {}): PortfolioStore & { h: typeof h } {
  return { h, async hgetall(k) { return h[k] ?? null; }, async hset(k, kv) { h[k] = { ...(h[k] ?? {}), ...kv }; return 1; } };
}
const s3 = (entry: number, stop: number, qty0: number, partial = false) => JSON.stringify({ entry, stop, qty0, tpQty: qty0 / 3, partial });
const sb = (acct: string, symbol: string, side: 1 | -1, entry: number, stop: number, qty0: number) => JSON.stringify({ acct, symbol, side, entry, stop, qty0, tpQty: 0, partial: false });
const cand = { strategy: 's1', symbol: 'NEWUSDT', side: 1 as const, riskUsdt: 10 };

describe('readPositions', () => {
  it('S3 與 S1/BR 的持倉都讀，止盈後扣掉已平的 1/3', async () => {
    const st = store({ 's3a-live:pos': { AUSDT: s3(100, 90, 3), BUSDT: s3(100, 90, 3, true) }, 's1br-live:pos': { x: sb('br', 'CUSDT', -1, 100, 110, 2) } });
    const ps = await readPositions(st);
    expect(ps.map(p => [p.symbol, p.side, p.riskUsdt])).toEqual([['AUSDT', 1, 30], ['BUSDT', 1, 20], ['CUSDT', -1, 20]]);
  });
});

describe('makePortfolioCheck', () => {
  const full = () => store({ 's3a-live:pos': Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`S${i}USDT`, s3(100, 80, 1)])) }); // 8 × 20 = 160
  it('有設上限：超過就擋', async () => {
    const notes: string[] = [];
    const chk = makePortfolioCheck({ store: full(), equity: async () => 1000, limits: SHADOW_LIMITS, log: () => undefined, notify: async t => { notes.push(t); }, now: () => 1 });
    const r = await chk(cand);
    expect(r.ok).toBe(false);
    expect(notes).toEqual([]);
  });
  it('沒設上限（影子）：不擋，但推播一次（同原因不重複）', async () => {
    const notes: string[] = [];
    const st = full();
    const chk = makePortfolioCheck({ store: st, equity: async () => 1000, limits: null, log: () => undefined, notify: async t => { notes.push(t); }, now: () => 1 });
    expect((await chk(cand)).ok).toBe(true);
    expect((await chk(cand)).ok).toBe(true);
    expect(notes).toHaveLength(1);
    expect(JSON.parse(st.h['portfolio:meta'].last)).toMatchObject({ ok: false, enforce: false });
  });
  it('記帳戶高點；回撤超過上限就擋', async () => {
    const st = store();
    let eq = 1000;
    const chk = makePortfolioCheck({ store: st, equity: async () => eq, limits: SHADOW_LIMITS, log: () => undefined, notify: async () => undefined, now: () => 1 });
    expect((await chk(cand)).ok).toBe(true);
    expect(st.h['portfolio:meta'].peak).toBe('1000');
    eq = 700;
    expect((await chk(cand)).reason).toMatch(/回撤/);
  });
  it('讀不到權益：有設上限 = 擋；影子 = 放行', async () => {
    const bad = async () => { throw new Error('timeout'); };
    expect((await makePortfolioCheck({ store: store(), equity: bad, limits: SHADOW_LIMITS, log: () => undefined, notify: async () => undefined, now: () => 1 })(cand)).ok).toBe(false);
    expect((await makePortfolioCheck({ store: store(), equity: bad, limits: null, log: () => undefined, notify: async () => undefined, now: () => 1 })(cand)).ok).toBe(true);
  });
});
