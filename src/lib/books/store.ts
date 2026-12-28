// 新九本模擬帳的存取：Redis 一個 key（gzip＋base64）。資料只有本人能看——註冊是開放的，所以登入還不夠。
import { gunzipSync, gzipSync } from 'zlib';
import type { Redis } from '@upstash/redis';
import type { NineData } from './types';
import { parseNine } from './view';

export const DATA_KEY = 'books:nine';
export const OWNER_KEY = 'books:owner';
type R = Pick<Redis, 'get' | 'set'>;

export async function readNine(r: R): Promise<NineData | null | 'bad'> {
  const x = await r.get<{ until: number; gz: string }>(DATA_KEY);
  if (!x) return null;
  try { return parseNine(JSON.parse(gunzipSync(Buffer.from(x.gz, 'base64')).toString('utf8'))) ?? 'bad'; } catch { return 'bad'; }
}

/** 存進去。測試資料、格式不對、比現有的舊都不收 */
export async function saveNine(r: R, raw: unknown): Promise<{ ok: boolean; reason: string }> {
  const d = parseNine(raw);
  if (!d) return { ok: false, reason: '格式不對' };
  if (d.test) return { ok: false, reason: '測試資料不收' };
  const old = await r.get<{ until: number }>(DATA_KEY);
  if (old && old.until > d.until) return { ok: false, reason: '比現有的資料舊' };
  await r.set(DATA_KEY, { until: d.until, gz: gzipSync(JSON.stringify(d)).toString('base64') });
  return { ok: true, reason: '已更新' };
}

/**
 * 是不是本人：設了 TRADING_USER_ID 就比對它；沒設就看 live-runner 的心跳是寫給誰的
 * （只有 EC2 上的 live-runner 會寫 live-runner:heartbeat:<本人 id>，別的帳號不會有），認過一次就記住。
 */
export async function isOwner(r: R, uid: string, runnerId = process.env.TRADING_USER_ID): Promise<'yes' | 'no' | 'unknown'> {
  if (runnerId) return uid === runnerId ? 'yes' : 'no';
  const owner = await r.get<string>(OWNER_KEY);
  if (owner) return owner === uid ? 'yes' : 'no';
  if (await r.get(`live-runner:heartbeat:${uid}`) == null) return 'unknown';
  await r.set(OWNER_KEY, uid, { nx: true });
  return (await r.get<string>(OWNER_KEY)) === uid ? 'yes' : 'no';
}
