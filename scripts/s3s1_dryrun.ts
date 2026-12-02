// 演練：記憶體 store ＋ 幣安正式站公開行情，依序跑 prep → sq → ds（不碰 Redis）。用法：npx tsx scripts/s3s1_dryrun.ts
import { runPrep, runSQ, runDS, type Store } from '../src/lib/s3s1/engine';
import { binanceS3S1Deps } from '../src/lib/s3s1/deps';
const kv = new Map<string, unknown>(), hs = new Map<string, Record<string, unknown>>(), ls = new Map<string, string[]>();
const store: Store = {
  get: async k => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); return 'OK'; },
  hgetall: async k => hs.get(k) ?? null, hset: async (k, o) => { hs.set(k, { ...(hs.get(k) ?? {}), ...o }); return 1; },
  hdel: async (k, ...f) => { const h = hs.get(k) ?? {}; f.forEach(x => delete h[x]); return f.length; },
  lpush: async (k, ...v) => { ls.set(k, [...v.reverse(), ...(ls.get(k) ?? [])]); return 1; }, ltrim: async () => 'OK',
};
(async () => {
  const now = Date.now();
  let t = Date.now(); console.log('prep', JSON.stringify(await runPrep(store, binanceS3S1Deps, now)).slice(0, 200), Date.now() - t, 'ms');
  t = Date.now(); console.log('sq', JSON.stringify(await runSQ(store, binanceS3S1Deps, now)), Date.now() - t, 'ms');
  t = Date.now(); console.log('ds', JSON.stringify(await runDS(store, binanceS3S1Deps, now)), Date.now() - t, 'ms');
  t = Date.now(); console.log('ds again', JSON.stringify(await runDS(store, binanceS3S1Deps, now + 3_600_000)), Date.now() - t, 'ms');
  const sig = (ls.get('s3s1:signals') ?? []).map(s => JSON.parse(s));
  for (const s of sig.slice(0, 8)) console.log(s.acct, s.symbol, new Date(s.signalT).toISOString(), s.decision, s.reason ?? '', s.ind?.score?.toFixed?.(2) ?? '');
})();
