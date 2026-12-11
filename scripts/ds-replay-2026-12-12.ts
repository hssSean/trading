#!/usr/bin/env npx tsx
/**
 * 一次性補救（2026-12-12）：DS 時點 bug（commit ae0710d）修好後，DS 帳本從追蹤起點重播。
 *
 * 12-01～12-12 的 DS 訊號全部因「缺進場那根 1H」被跳過，帳本 0 筆、ds.lastT 已前進。
 * 重播：帳戶狀態歸零、ds.lastT 退回追蹤起點前一小時，用修好的 runDS 一次補完。
 * 每個決策點只用當時已收盤的資料（K 線依時間切、prep 快照是當天的），跟「程式當時就正確」會做的事一樣。
 * 只動 DS：s3s1:meta 的 acct.ds／ds.lastT／ds.lastRunT／ds.replayedAt、s3s1:ds:open、s3s1:ds:done，
 * 以及在 s3s1:signals 前面加上重播的 DS 紀錄（舊的「缺進場那根 1H」紀錄保留不刪）。
 *
 *   ENV_FILE=env.txt npx tsx scripts/ds-replay-2026-12-12.ts            # 試跑：寫在記憶體，印結果、匯出比對檔
 *   ENV_FILE=env.txt npx tsx scripts/ds-replay-2026-12-12.ts --apply    # 寫回 Redis（先備份到 reports/）
 */
import { writeFileSync, mkdirSync } from 'fs';
import { Redis } from '@upstash/redis';
import { loadEnvFile, reportEnvLoad } from './loadEnvFile';
import { runDS, type Store, type PrepSnapshot } from '../src/lib/s3s1/engine';
import { binanceS3S1Deps } from '../src/lib/s3s1/deps';

const H = 3_600_000, DAY = 86_400_000;
const apply = process.argv.includes('--apply');
const parse = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);

/** 讀 Redis、寫記憶體 */
function overlay(r: Redis): Store & { writes: Map<string, unknown> } {
  const w = new Map<string, unknown>();
  const hash = async (k: string) => (w.has(k) ? (w.get(k) as Record<string, unknown>) : { ...((await r.hgetall(k)) ?? {}) });
  return {
    writes: w,
    get: async k => (w.has(k) ? w.get(k) : r.get(k)),
    set: async (k, v) => { w.set(k, v); return 'OK'; },
    hgetall: async k => hash(k),
    hset: async (k, kv) => { w.set(k, { ...(await hash(k)), ...kv }); return 1; },
    hdel: async (k, ...f) => { const h = await hash(k); for (const x of f) delete h[x]; w.set(k, h); return f.length; },
    lpush: async (k, ...v) => { w.set(k, [...v.reverse(), ...((w.get(k) as string[]) ?? [])]); return v.length; },
    ltrim: async () => 'OK',
  };
}

async function main() {
  reportEnvLoad(loadEnvFile());
  const now = Date.now();
  const min = new Date(now).getUTCMinutes();
  if (min < 17) throw new Error(`現在是每小時第 ${min} 分；DS 排程在 03～15 分跑，請 17 分之後再執行，避免同時寫帳本`);
  const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
  const meta = (await r.hgetall<Record<string, unknown>>('s3s1:meta')) ?? {};
  const trackStart = Number(meta['trackStart.ds']);
  if (!Number.isFinite(trackStart)) throw new Error('沒有 trackStart.ds');
  const st = meta['acct.ds'] ? parse(meta['acct.ds']) : null;
  if (st && st.trades > 0) throw new Error(`DS 帳本已有 ${st.trades} 筆交易，這支只處理「從沒開過單」的情況`);

  // ── 備份（完整的 DS 狀態） ──
  const sig = ((await r.lrange('s3s1:signals', 0, -1)) as unknown[]).map(parse);
  const backup = {
    at: now,
    meta: Object.fromEntries(Object.entries(meta).filter(([k]) => k === 'acct.ds' || k.startsWith('ds.') || k === 'trackStart.ds')),
    open: (await r.hgetall('s3s1:ds:open')) ?? {},
    done: (await r.hgetall('s3s1:ds:done')) ?? {},
    signals: sig.filter((x: any) => x.acct === 'ds'),
  };
  mkdirSync('reports', { recursive: true });
  const day = new Date(now).toISOString().slice(0, 10);
  const bf = `reports/ds-replay-backup-${day}${apply ? '' : '-dryrun'}.json`;
  writeFileSync(bf, JSON.stringify(backup), { encoding: 'utf-8' });
  console.log(`備份 → ${bf}（meta ${Object.keys(backup.meta).length} 欄、open ${Object.keys(backup.open).length}、done ${Object.keys(backup.done).length}、DS 訊號紀錄 ${backup.signals.length}）`);

  // ── 快照是否齊全 ──
  const uni: Record<string, string[]> = {};
  for (let d = Math.floor((trackStart - H) / DAY) * DAY; d <= now; d += DAY) {
    const sn = parse(await r.get(`s3s1:prep:${d}`)) as PrepSnapshot | null;
    const u = sn?.uni[String(d)];
    uni[String(d)] = u ? u.slice(0, 50).map(x => x.symbol) : [];
    console.log(`  prep ${new Date(d).toISOString().slice(0, 10)}  前 50：${u ? Math.min(50, u.length) : '缺'}`);
  }

  // ── 重播 ──
  const store: Store = apply ? (r as unknown as Store) : overlay(r);
  await store.hdel('s3s1:meta', 'acct.ds');
  await store.hset('s3s1:meta', { 'ds.lastT': String(trackStart - H), 'ds.replayedAt': String(now) });
  const backfillH = Math.ceil((now - trackStart) / H) + 2;
  const res = await runDS(store, binanceS3S1Deps, now, backfillH);
  console.log('DS 重播', JSON.stringify(res));

  // ── 匯出比對檔（研究端 ds_fresh_xcheck.py 讀） ──
  const after = apply ? null : (store as ReturnType<typeof overlay>).writes;
  const logs = apply
    ? ((await r.lrange('s3s1:signals', 0, 5000)) as unknown[]).map(parse).filter((x: any) => x.acct === 'ds' && x.at === now)
    : ((after!.get('s3s1:signals') as string[]) ?? []).map(v => JSON.parse(v)).filter((x: any) => x.acct === 'ds');
  const hOpen = apply ? ((await r.hgetall('s3s1:ds:open')) ?? {}) : ((after!.get('s3s1:ds:open') as Record<string, unknown>) ?? {});
  const hDone = apply ? ((await r.hgetall('s3s1:ds:done')) ?? {}) : ((after!.get('s3s1:ds:done') as Record<string, unknown>) ?? {});
  const out = {
    at: now, trackStart, lastT: Number(((apply ? await r.hgetall('s3s1:meta') : after!.get('s3s1:meta')) as any)['ds.lastT']),
    uni, logs, open: Object.values(hOpen).map(parse), done: Object.values(hDone).map(parse),
  };
  const xf = `reports/ds-replay-${day}${apply ? '' : '-dryrun'}.json`;
  writeFileSync(xf, JSON.stringify(out), { encoding: 'utf-8' });
  const opened = logs.filter((l: any) => l.decision === 'open');
  const why: Record<string, number> = {};
  for (const l of logs) if (l.decision !== 'open') why[l.reason] = (why[l.reason] ?? 0) + 1;
  console.log(`候選 ${logs.length}、進場 ${opened.length}、已出場 ${out.done.length}、持倉 ${out.open.length}；跳過原因 ${JSON.stringify(why)}`);
  console.log(`比對檔 → ${xf}`);
  if (!apply) console.log('\n（試跑，沒寫入 Redis。確認後加 --apply）');
}

main().catch(e => { console.error(e); process.exit(1); });
