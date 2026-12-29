// 新九本模擬帳：讀 Redis books:nine。要登入，而且只有本人看得到。
import { NextRequest, NextResponse } from 'next/server';
import { checkOwner, getRedisOrNull } from '@/lib/apiAuth';
import { readNine } from '@/lib/books/store';
import type { NineResp } from '@/lib/books/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;
const send = (b: Omit<NineResp, 'now'>, status = 200) => NextResponse.json({ ...b, now: Date.now() }, { status });
const no = (reason: string, status: number) => send({ ok: false, reason, data: null }, status);

export async function GET(req: NextRequest) {
  const c = await checkOwner(req);
  if (!c.ok) return no(c.reason, c.status);
  const r = getRedisOrNull();
  if (!r) return no('資料庫未設定', 500);
  try {
    const d = await readNine(r);
    return d === 'bad' ? no('新九本的資料格式不對，要等下一次更新', 502) : send({ ok: true, data: d });
  } catch { return no('新九本的資料暫時讀不到，晚點再試', 502); }
}
