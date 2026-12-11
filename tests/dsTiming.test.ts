// DS 帳本的時點：只能處理「進場那根 1H 已收盤」的決策時點。
// 2026-12-12 實測：DS 在每小時 03～15 分跑，進場那根（決策時點 t 開盤）還沒收盤，
// deps.klines 只回已收盤 K 線 → 229 個訊號 100% 被「缺進場那根 1H」跳過，而且 ds.lastT 照樣前進，永遠不重看。
import { describe, expect, it } from 'vitest';
import { runDS, type Deps, type Store } from '../src/lib/s3s1/engine';
import type { Bar } from '../src/lib/s3s1/rules';

const H = 3_600_000, DAY = 86_400_000;

function memStore(kv: Record<string, string>): Store & { h: Record<string, Record<string, string>> } {
  const h: Record<string, Record<string, string>> = {};
  return {
    h,
    get: async k => kv[k] ?? null,
    set: async (k, v) => { kv[k] = v; },
    hgetall: async k => h[k] ?? null,
    hset: async (k, x) => { h[k] = { ...(h[k] ?? {}), ...x }; },
    hdel: async (k, ...f) => { for (const x of f) delete h[k]?.[x]; },
    lpush: async () => 0,
    ltrim: async () => 'OK',
  };
}

function bars(from: number, to: number): Bar[] {
  const out: Bar[] = [];
  for (let t = from, i = 0; t + H <= to; t += H, i++) {
    const c = 100 + Math.sin(i / 7);
    out.push({ t, o: c, h: c + 0.5, l: c - 0.5, c, qv: 1e6 } as Bar);
  }
  return out;
}

describe('runDS 決策時點', () => {
  it('ds.lastT 的進場那根 1H 在執行當下已收盤', async () => {
    const D = Date.UTC(2026, 11, 10);
    const now = D + 15 * H + 5 * 60_000; // 15:05 UTC
    const snap = { uni: { [String(D)]: [{ symbol: 'XUSDT', vol: 1 }] }, breadth: 0.5 };
    const store = memStore({ [`s3s1:prep:${D}`]: JSON.stringify(snap), [`s3s1:prep:${D - DAY}`]: JSON.stringify({ uni: { [String(D - DAY)]: [{ symbol: 'XUSDT', vol: 1 }] }, breadth: 0.5 }) });
    const deps: Deps = {
      exchange: async () => new Map(),
      klines: async (_s, _i, limit, start) => {
        const all = bars(now - 1200 * H, now);
        return (start != null ? all.filter(b => b.t >= start) : all.slice(-limit)).slice(0, limit);
      },
      funding: async () => [],
      listingHour: async () => 0,
    };
    await runDS(store, deps, now);
    const lastT = Number(store.h['s3s1:meta']['ds.lastT']);
    expect(Number.isFinite(lastT)).toBe(true);
    expect(lastT + H).toBeLessThanOrEqual(now);
  });
});
