import { describe, expect, it } from 'vitest';
import { estimateFill, parseDepth } from '../src/engine/bookFill';

const book = { bids: [[99, 1], [98, 2], [97, 5]] as [number, number][], asks: [[101, 1], [102, 2], [103, 5]] as [number, number][] };

describe('estimateFill', () => {
  it('小單：吃第一檔，成本 = 半個點差', () => {
    const f = estimateFill(book, 'BUY', 0.5)!;
    expect(f.avgPx).toBe(101);
    expect(f.costBps).toBeCloseTo(100);
    expect(f.spreadBps).toBeCloseTo(200);
    expect(f.filledFrac).toBe(1);
  });
  it('大單：走多檔，加上衝擊', () => {
    const f = estimateFill(book, 'BUY', 3)!; // 1@101 + 2@102
    expect(f.avgPx).toBeCloseTo((101 + 204) / 3);
    expect(f.costBps).toBeGreaterThan(100);
  });
  it('賣單吃 bids、成本也是正的', () => {
    const f = estimateFill(book, 'SELL', 2)!; // 1@99 + 1@98
    expect(f.avgPx).toBeCloseTo(98.5);
    expect(f.costBps).toBeCloseTo(150);
  });
  it('深度不夠：不夠的部分用最後一檔再加懲罰，filledFrac < 1', () => {
    const f = estimateFill(book, 'BUY', 10, 50)!;
    expect(f.filledFrac).toBeCloseTo(0.8);
    expect(f.avgPx).toBeCloseTo((101 + 204 + 515 + 2 * 103 * 1.005) / 10); // 不夠的 2 顆用 103 × 1.005
  });
  it('空簿或數量 0 → null；parseDepth 丟掉壞價位', () => {
    expect(estimateFill({ bids: [], asks: [] }, 'BUY', 1)).toBeNull();
    expect(estimateFill(book, 'BUY', 0)).toBeNull();
    expect(parseDepth({ bids: [['1', '2'], ['0', '1']], asks: [['2', 'x']] })).toEqual({ bids: [[1, 2]], asks: [] });
  });
});
