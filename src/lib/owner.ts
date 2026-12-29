// 認本人：這個 App 只給一個人用。所有會給資料或改東西的 API 都經過 apiAuth.ts 的 checkOwner → 這裡。
import type { Redis } from '@upstash/redis';

export const OWNER_KEY = 'books:owner';
type R = Pick<Redis, 'get' | 'set'>;
export interface OwnerEnv { runnerId?: string; profileId?: string }
const fromEnv = (): OwnerEnv => ({ runnerId: process.env.TRADING_USER_ID, profileId: process.env.SUPABASE_PROFILE_ID });

/**
 * 1. 設了 TRADING_USER_ID 就只比對它。
 * 2. SUPABASE_PROFILE_ID（伺服器推播告警的對象，只有本人能在 Vercel 設）符合就是本人，不用讀 Redis。
 * 3. 都不是就看 Redis 記住的本人；還沒記過就看 live-runner 的心跳是寫給誰的
 *    （只有 EC2 上的 live-runner 會寫 live-runner:heartbeat:<本人 id>，別的帳號不會有），認過一次就記住。
 * 認不出來回 'unknown'，呼叫端不放行。Redis 出錯會丟出去，呼叫端也不放行。
 */
export async function isOwner(r: R | null, uid: string, env: OwnerEnv = fromEnv()): Promise<'yes' | 'no' | 'unknown'> {
  if (!uid) return 'no';
  if (env.runnerId) return uid === env.runnerId ? 'yes' : 'no';
  if (env.profileId && uid === env.profileId) return 'yes';
  if (!r) return 'unknown';
  const owner = await r.get<string>(OWNER_KEY);
  if (owner) return owner === uid ? 'yes' : 'no';
  if (await r.get(`live-runner:heartbeat:${uid}`) == null) return 'unknown';
  await r.set(OWNER_KEY, uid, { nx: true });
  return (await r.get<string>(OWNER_KEY)) === uid ? 'yes' : 'no';
}
