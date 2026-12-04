// App 讀新聞（首頁「今日要聞」、/news）。Supabase 登入，跟 /api/s3/* 同一種驗證。唯讀。
import { NextRequest, NextResponse } from 'next/server';
import { checkUserSession, getRedisOrNull } from '@/lib/apiAuth';
import { loadNews, newsRedisFrom } from '@/lib/news/store';
import type { NewsResp } from '@/lib/news/types';
import { mergeNews } from '@/lib/news/view';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const uid = await checkUserSession(req);
  if (!uid) return NextResponse.json({ ok: false, reason: '尚未登入' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const { items, labels, meta } = await loadNews(newsRedisFrom(r));
  const body: NewsResp = { ok: true, items: mergeNews(items, labels), meta, now: Date.now() };
  return NextResponse.json(body);
}
