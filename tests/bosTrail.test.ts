// BOS 移損影子（2026-11-29）。逐筆驗收：研究端 bos_trail2.py 隨機抽 2025 年後 S1（4H）8 筆、BR（1H）8 筆，
// 用進場前 30 天～後 62 天的 1H K 重算（與全歷史結果差 < 1e-9），fixture 由研究端匯出。
import { describe, it, expect } from 'vitest';
import ref from './fixtures/bos_trail_ref.json';
import { aggBars, bosUpdates, simulateBos, summarizeBos, type BosShadow } from '../src/lib/s3s1/bosTrail';
import { H, COST, type Bar } from '../src/lib/s3s1/rules';

type Ref = { strat: string; tf: number; sym: string; side: 1 | -1; entryT: number; stop: number; entry: number;
  bars: number[][]; fund: number[][]; expR: number; expExitT: number; expMoves: number };

describe('simulateBos 對研究端參考交易', () => {
  for (const r of ref as Ref[]) {
    it(`${r.strat} ${r.sym} ${new Date(r.entryT).toISOString().slice(0, 10)}`, () => {
      const hourly: Bar[] = r.bars.map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 } as Bar));
      const fund = r.fund.map(([t, rate]) => ({ t, rate }));
      const s = simulateBos({ side: r.side, entryT: r.entryT, stop: r.stop, hourly, tf: r.tf, fund, now: Number.MAX_SAFE_INTEGER })!;
      expect(s.entry).toBeCloseTo(r.entry, 9);
      expect(s.exitT).toBe(r.expExitT);
      expect(s.moves).toBe(r.expMoves);
      expect(Math.abs(s.netR - r.expR)).toBeLessThan(1e-6);
    });
  }
});

describe('邊界', () => {
  const T0 = Date.UTC(2026, 0, 1);
  it('aggBars：4H 少於一半根數丟掉', () => {
    const b = [0, 1, 2, 3, 4].map(i => ({ t: T0 + i * H, o: i, h: i + 1, l: i - 1, c: i } as Bar));
    const a = aggBars(b, 4 * H);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ t: T0, o: 0, h: 4, l: -1, c: 3 });
  });
  it('沒有 BOS：只碰原止損 −1R 扣成本', () => {
    const hourly = [{ t: T0, o: 100, h: 101, l: 99, c: 100 }, { t: T0 + H, o: 100, h: 100, l: 89, c: 90 }] as Bar[];
    const s = simulateBos({ side: 1, entryT: T0, stop: 90, hourly, tf: H, fund: [], now: T0 + 2 * H })!;
    expect(s.done).toBe(true);
    expect(s.netR).toBeCloseTo(-1 - COST * 190 / 10, 9);
  });
  it('還沒出場、未滿 60 天 → done=false', () => {
    const hourly = [{ t: T0, o: 100, h: 101, l: 99, c: 100 }] as Bar[];
    expect(simulateBos({ side: 1, entryT: T0, stop: 90, hourly, tf: H, fund: [], now: T0 + H })!.done).toBe(false);
  });
  it('bosUpdates：未收盤的突破不產生更新（只用給進來的已收盤 K）', () => {
    expect(bosUpdates([], H)).toEqual({ long: [], short: [] });
  });
  it('summarizeBos 只算兩種都結束的', () => {
    const x = (acct: 's1' | 'br', status: 'open' | 'done', baseR?: number, bosR?: number): BosShadow =>
      ({ id: String(Math.random()), acct, symbol: 'X', signalT: 0, entryT: 0, stop: 0, side: 1, opened: true, status, baseR, bosR });
    const s = summarizeBos([x('s1', 'done', 1, 3), x('s1', 'done', -1, -1), x('s1', 'open'), x('br', 'open')]);
    expect(s.s1).toMatchObject({ n: 2, base: 0, bos: 1, diff: 1, bosWin: 0.5, open: 1 });
    expect(s.br.n).toBe(0);
  });
});
