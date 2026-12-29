// API 共用：驗證登入（Supabase JWT）、認本人、取得 Redis。
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Redis } from '@upstash/redis';
import { isOwner } from './owner';

/** 回登入者的 user id；沒登入或驗證失敗回 null */
export async function checkUserSession(req: NextRequest): Promise<string | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url || !key) return null;
  // 一定要 no-store：Next 會把這個 GET 照 token 快取起來，過期或登出的 token 就會一直被當成有效（2026-12-29 實測）
  const noStore: typeof fetch = (u, i) => fetch(u, { ...i, cache: 'no-store' });
  const c = createClient(url, key, { global: { headers: { Authorization: `Bearer ${jwt}` }, fetch: noStore }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error } = await c.auth.getUser();
  return !error && user ? user.id : null;
}

export function getRedisOrNull(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

export const parseJson = <T,>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

export type OwnerCheck = { ok: true; uid: string } | { ok: false; status: number; reason: string };

/** 登入而且是本人才放行。這個 App 只給一個人用，所以只有登入還不夠。認不出來、查不到都不放行。 */
export async function checkOwner(req: NextRequest): Promise<OwnerCheck> {
  const uid = await checkUserSession(req);
  if (!uid) return { ok: false, status: 401, reason: '尚未登入' };
  try {
    const who = await isOwner(getRedisOrNull(), uid);
    if (who === 'yes') return { ok: true, uid };
    return { ok: false, status: 403, reason: who === 'no' ? '這個帳號不能看，請用本人的帳號登入' : '還認不出這是不是你的帳號，要等 live-runner 在跑的時候開一次' };
  } catch { return { ok: false, status: 503, reason: '暫時無法確認帳號，晚點再試' }; }
}

/** 給 route 用：不是本人就直接回這個 Response，是本人回 uid */
export async function requireOwner(req: NextRequest): Promise<string | NextResponse> {
  const c = await checkOwner(req);
  return c.ok ? c.uid : NextResponse.json({ ok: false, reason: c.reason, error: c.reason }, { status: c.status });
}
