// 研究端每週檢查淘汰的帳本（Redis s3s1:retired）：停開新倉、照樣記候選、淘汰旗標不存回帳戶狀態（清掉就還原）
import { describe, expect, it } from 'vitest';
import { stepAccount, runDS, type Candidate } from '../src/lib/s3s1/engine';
import { isDesignReason } from '../src/lib/health/health';

const H = 3_600_000;
const bars = (t0: number, n: number) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * H, o: 100, h: 101, l: 99, c: 100 }));

describe('淘汰的帳本', () => {
  it('stepAccount：retired 時不開新倉，跳過原因是設計原因（健康檢查不會當成故障）', async () => {
    const T = 1_000 * H;
    const c: Candidate = { symbol: 'XUSDT', signalT: T - H, entryT: T, stop: 90, close: 100, vol: 1, breadth: 0.5, btcOk: true, ind: {} };
    const s = { equity: 100, peak: 100, trades: 0, wins: 0, lossStreak: 0, recent: [], halted: null, lastExit: {}, retired: '證據撐不住' };
    const open = new Map();
    const r = await stepAccount('ds', s, open, [{ t: T, cands: [c] }], async () => null,
      new Map([['XUSDT', { stepSize: 0.001, minQty: 0.001, minNotional: 1 }]]), async () => [], async () => bars(T - 5 * H, 10), T + 2 * H);
    expect(open.size).toBe(0);
    expect(r.logs[0].decision).toBe('skip');
    expect(r.logs[0].reason).toMatch(/^帳戶已停用：淘汰（證據撐不住）/);
    expect(isDesignReason(r.logs[0].reason)).toBe(true);
    // 沒淘汰的同一個候選會開倉（確認上面不是被別的條件擋掉）
    const s2 = { ...s, retired: null }, open2 = new Map();
    await stepAccount('ds', s2, open2, [{ t: T, cands: [c] }], async () => null,
      new Map([['XUSDT', { stepSize: 0.001, minQty: 0.001, minNotional: 1 }]]), async () => [], async () => bars(T - 5 * H, 10), T + 2 * H);
    expect(open2.size).toBe(1);
  });

  it('saveAcct：淘汰旗標不寫進 s3s1:meta 的帳戶狀態（清掉 s3s1:retired 就還原）', async () => {
    const D = Date.UTC(2026, 0, 1);
    const now = D + 5 * H + 10 * 60_000;
    const snap = JSON.stringify({ uni: { [String(D)]: [{ symbol: 'XUSDT', vol: 1 }] }, breadth: 0.5 });
    const h: Record<string, Record<string, string>> = { 's3s1:retired': { ds: JSON.stringify({ reason: 'x' }) }, 's3s1:meta': { 'ds.lastT': String(D + 2 * H) } };
    const store = {
      get: async (k: string) => (k === `s3s1:prep:${D}` ? snap : null), set: async () => 'OK',
      hgetall: async (k: string) => h[k] ?? null,
      hset: async (k: string, x: Record<string, string>) => { h[k] = { ...(h[k] ?? {}), ...x }; },
      hdel: async () => 0, lpush: async () => 0, ltrim: async () => 'OK',
    };
    const deps = { exchange: async () => new Map(), klines: async () => [], funding: async () => [], listingHour: async () => 0 };
    const r = await runDS(store as never, deps as never, now);
    expect(Number(r.times)).toBeGreaterThan(0);                       // 真的跑到存檔
    const acct = JSON.parse(h['s3s1:meta']['acct.ds']);
    expect(acct.retired).toBeUndefined();
    expect(acct.halted).toBeNull();
  });
});
