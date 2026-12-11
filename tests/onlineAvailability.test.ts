// 「線上當下」與「歷史回放」等價測試（2026-12-12）。
//
// 兩次事故同型：S1 空幣池（prep 在 00:05 要求當天日線存在）、DS 0 成交（進場那根 1H 還沒收盤）。
// 驗收測試用完整歷史資料，所以都抓不到。這支模擬一個「只回已收盤 K 線」的市場，照 route.ts 的排程
// 逐小時跑 prep／S3／S1／BR／SQ／DS（線上），再用同一段資料在最後一次補跑（回放，快照也重建），要求：
//   1. 兩邊每個帳本的候選（幣, 訊號時間）與決定（開／跳過＋原因）完全相同
//   2. 兩邊每天的幣池相同、而且不是空的
//   3. 線上沒有任何「技術原因」的跳過（缺 K 線之類）
//   4. 每個帳本都有候選（否則這個測試沒有驗到東西）
// 新策略加進 engine.ts 後，把它的 job 加進 JOBS 就會被檢查。
import { describe, expect, it } from 'vitest';
import { runPrep, runS3, runS1, runBR, runSQ, runDS, dueS3S1Job, type Deps, type Store } from '../src/lib/s3s1/engine';
import type { Bar, FundingPoint } from '../src/lib/s3s1/rules';
import { isDesignReason } from '../src/lib/health/health';

const H = 3_600_000, H12 = 12 * H, DAY = 24 * H;

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/** 合成市場：1H 資料，BTC 長期上漲；最後幾天在部分幣注入急跌（DS）與急漲突破（S1／S3／SQ）、BTC 回落（BR）。 */
function makeMarket(end: number, days: number, nSym: number) {
  const r = rng(7);
  const start = end - days * DAY;
  const syms = ['BTCUSDT', ...Array.from({ length: nSym - 1 }, (_, i) => `C${i}USDT`)];
  const h1 = new Map<string, Bar[]>();
  syms.forEach((s, si) => {
    let p = 100 * (1 + si), vol = 0.008 + 0.004 * r();
    const scale = 1e7 * (nSym - si);
    const bars: Bar[] = [];
    for (let t = start, k = 0; t < end; t += H, k++) {
      const left = (end - t) / DAY;
      let drift = s === 'BTCUSDT' ? (left > 6 ? 0.0004 : -0.0012) : 0.0002 * Math.sin(si + k / 300);
      let v = vol, qm = 1;
      if (left < 5 && left > 4.2) { drift = -0.004; }                                  // 全市場急跌（DS 要的是整個市場一起崩）
      if (left < 4.2 && left > 4.0) { drift = -0.045; v = vol * 2; qm = 8; }
      if (si % 4 === 2 && left < 8 && left > 7) { drift = 0.006; v = vol * 0.6; qm = 3; } // 突破
      if (si % 5 === 3 && left < 30 && left > 12) { v = vol * 0.35; }                    // 壓縮
      if (si % 5 === 3 && left < 12 && left > 11.5) { drift = 0.01; qm = 4; }
      const o = p;
      const c = o * Math.exp(drift + v * gauss(r));
      const hi = Math.max(o, c) * (1 + Math.abs(v * gauss(r)) * 0.5), lo = Math.min(o, c) * (1 - Math.abs(v * gauss(r)) * 0.5);
      bars.push({ t, o, h: hi, l: lo, c, qv: scale * qm * Math.exp(0.3 * gauss(r)) });
      p = c;
    }
    h1.set(s, bars);
  });
  const agg = (bars: Bar[], ms: number) => {
    const out: Bar[] = [];
    for (const b of bars) {
      const g = Math.floor(b.t / ms) * ms, last = out[out.length - 1];
      if (last && last.t === g) { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; last.qv = (last.qv ?? 0) + (b.qv ?? 0); }
      else out.push({ ...b, t: g });
    }
    return out;
  };
  const tf = new Map<string, Record<string, Bar[]>>();
  for (const s of syms) { const b = h1.get(s)!; tf.set(s, { '1h': b, '12h': agg(b, H12), '1d': agg(b, DAY) }); }
  const fund: FundingPoint[] = [];
  for (let t = Math.ceil(start / (8 * H)) * 8 * H; t < end; t += 8 * H) {
    const left = (end - t) / DAY;
    fund.push({ t, rate: left < 4.6 && left > 3.5 ? -0.002 : 0.0001 });                 // 崩跌時資金費轉負
  }
  return { syms, tf, fund, start };
}

/** 只回「now 之前已收盤」的 K 線——跟 fetchClosedBars 一樣 */
function marketDeps(m: ReturnType<typeof makeMarket>, clock: { now: number }): Deps {
  const dur: Record<string, number> = { '1h': H, '12h': H12, '1d': DAY };
  return {
    exchange: async () => new Map(m.syms.map(s => [s, { stepSize: 0.001, minQty: 0.001, minNotional: 1 }])),
    klines: async (s, interval, limit, startTime) => {
      const all = (m.tf.get(s)?.[interval] ?? []).filter(b => b.t + dur[interval] <= clock.now);
      return startTime != null ? all.filter(b => b.t >= startTime).slice(0, limit) : all.slice(-limit);
    },
    funding: async (_s, startTime) => m.fund.filter(f => f.t >= startTime && f.t <= clock.now),
    listingHour: async () => m.start,
  };
}

class Mem implements Store {
  kv = new Map<string, unknown>(); h = new Map<string, Record<string, string>>(); l = new Map<string, string[]>();
  async get(k: string) { return this.kv.get(k) ?? null; }
  async set(k: string, v: string) { this.kv.set(k, v); return 'OK'; }
  async hgetall(k: string) { return this.h.has(k) ? { ...this.h.get(k)! } : null; }
  async hset(k: string, x: Record<string, string>) { this.h.set(k, { ...(this.h.get(k) ?? {}), ...x }); return 1; }
  async hdel(k: string, ...f: string[]) { const o = this.h.get(k); if (o) for (const x of f) delete o[x]; return f.length; }
  async lpush(k: string, ...v: string[]) { this.l.set(k, [...v.reverse(), ...(this.l.get(k) ?? [])]); return v.length; }
  async ltrim() { return 'OK'; }
  logs(acct: string) { return (this.l.get('s3s1:signals') ?? []).map(v => JSON.parse(v)).filter((x: { acct: string }) => x.acct === acct); }
}

const JOBS = { s1: runS1, br: runBR, sq: runSQ } as const;
const key = (x: { symbol: string; signalT: number; decision: string; reason?: string }) =>
  `${x.symbol}@${x.signalT}:${x.decision}${x.reason ? ':' + x.reason.replace(/[（(].*$/, '') : ''}`;

describe('線上當下 vs 歷史回放', () => {
  it('每個帳本的候選與決定相同、幣池不空、沒有技術原因的跳過', async () => {
    const END = Date.UTC(2026, 11, 10, 0, 0);
    const m = makeMarket(END + 2 * DAY, 420, 24);
    const clock = { now: 0 };
    const deps = marketDeps(m, clock);
    const online = new Mem();
    // 線上：照 route.ts 的排程，每小時 :05 跑該跑的 S3／S1 工作（時間窗外不跑），:10 跑 DS
    for (let t = END - 6 * DAY; t <= END; t += H) {
      clock.now = t + 5 * 60_000;
      const inDay = clock.now % DAY, inHalf = clock.now % H12;
      if (inDay < 4 * H || (inHalf >= H && inHalf < 4 * H)) {
        for (let guard = 0; guard < 6; guard++) {
          const job = dueS3S1Job((await online.hgetall('s3s1:meta')) ?? {}, clock.now);
          if (!job) break;
          await (job === 'prep' ? runPrep : job === 's3' ? runS3 : JOBS[job as keyof typeof JOBS])(online, deps, clock.now);
        }
      }
      clock.now = t + 10 * 60_000;
      await runDS(online, deps, clock.now);
    }

    // 回放：清掉帳本狀態與快照，在最後一刻一次補跑（快照也重建）
    const replay = new Mem();
    const meta = { ...(await online.hgetall('s3s1:meta'))! };
    const minSig = (a: string) => Math.min(...online.logs(a).map((x: { signalT: number }) => x.signalT));
    const keep = Object.fromEntries(Object.entries(meta).filter(([k]) => k.startsWith('listing') || k.startsWith('trackStart')));
    await replay.hset('s3s1:meta', keep);
    for (const [k, v] of Array.from(online.kv)) if (!k.startsWith('s3s1:prep:')) replay.kv.set(k, v);
    for (const a of ['s1', 'br', 'sq', 'ds']) await replay.hset('s3s1:meta', { [`${a}.lastT`]: String(minSig(a)) });
    clock.now = END + 10 * 60_000;
    const prepR = await runPrep(replay, deps, clock.now);
    expect(prepR.days).toBeGreaterThan(1);
    for (const a of ['s1', 'br', 'sq'] as const) await JOBS[a](replay, deps, clock.now);
    await runDS(replay, deps, clock.now, 24 * 7);

    // 幣池：每一天兩邊相同且不空
    for (const [k, v] of Array.from(online.kv)) {
      if (!k.startsWith('s3s1:prep:')) continue;
      const a = JSON.parse(v as string), b = JSON.parse((await replay.get(k)) as string ?? 'null');
      const d = k.split(':')[2];
      expect(a.uni[d]?.length ?? 0, `幣池 ${k}`).toBeGreaterThan(0);
      if (b) expect(b.uni[d], `幣池 ${k} 線上 vs 回放`).toEqual(a.uni[d]);
    }
    // 每個帳本：有候選、沒有技術原因、兩邊決定相同（只比回放涵蓋的時間）
    for (const a of ['s1', 'br', 'sq', 'ds']) {
      const on = online.logs(a), re = replay.logs(a);
      expect(on.length, `${a} 線上沒有候選，測試沒驗到東西`).toBeGreaterThan(0);
      const tech = on.filter((x: { decision: string; reason?: string }) => x.decision !== 'open' && !isDesignReason(x.reason));
      expect(tech.map(key), `${a} 線上有技術原因的跳過`).toEqual([]);
      const lo = Math.min(...re.map((x: { signalT: number }) => x.signalT));
      expect(on.filter((x: { signalT: number }) => x.signalT >= lo).map(key).sort(), `${a} 線上 vs 回放`).toEqual(re.map(key).sort());
    }
  }, 240_000);
});
