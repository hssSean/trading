// 新九本模擬帳：讀 Redis books:nine。要登入，而且只有本人看得到。
import { NextRequest, NextResponse } from 'next/server';
import { checkUserSession, getRedisOrNull } from '@/lib/apiAuth';
import { isOwner, readNine } from '@/lib/books/store';
import type { NineResp } from '@/lib/books/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;
const send = (b: Omit<NineResp, 'now'>, status = 200) => NextResponse.json({ ...b, now: Date.now() }, { status });
const no = (reason: string, status: number) => send({ ok: false, reason, data: null }, status);

export async function GET(req: NextRequest) {
  const uid = await checkUserSession(req);
  if (!uid) return no('尚未登入', 401);
  const r = getRedisOrNull();
  if (!r) return no('資料庫未設定', 500);
  try {
    const who = await isOwner(r, uid);
    if (who === 'no') return no('這個帳號不能看新九本模擬帳', 403);
    if (who === 'unknown') return no('還認不出這是不是你的帳號，要等 live-runner 在跑的時候開一次', 403);
    const d = await readNine(r);
    return d === 'bad' ? no('新九本的資料格式不對，要等下一次更新', 502) : send({ ok: true, data: d });
  } catch { return no('新九本的資料暫時讀不到，晚點再試', 502); }
}
