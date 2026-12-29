// 新九本模擬帳的存取：Redis 一個 key（gzip＋base64）。資料只有本人能看（route 用 checkOwner 擋）。
import { gunzipSync, gzipSync } from 'zlib';
import type { Redis } from '@upstash/redis';
import type { NineData } from './types';
import { parseNine } from './view';

export const DATA_KEY = 'books:nine';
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
