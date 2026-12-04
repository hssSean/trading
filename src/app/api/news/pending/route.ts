// 判讀者（Claude 雲端排程）讀未判讀的新聞。密鑰 NEWS_LABEL_SECRET，只能讀新聞。
import { NextRequest, NextResponse } from 'next/server';
import { getRedisOrNull } from '@/lib/apiAuth';
import { checkNewsSecret } from '@/lib/news/auth';
import { pendingList } from '@/lib/news/label';
import { loadNews, newsRedisFrom } from '@/lib/news/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const auth = checkNewsSecret(req.headers.get('authorization'), process.env.NEWS_LABEL_SECRET);
  if (auth === 'missing') return NextResponse.json({ ok: false, reason: 'NEWS_LABEL_SECRET 未設定' }, { status: 503 });
  if (auth === 'bad') return NextResponse.json({ ok: false, reason: 'Unauthorized' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const { items, labels } = await loadNews(newsRedisFrom(r));
  const pending = pendingList(items, labels).map(({ id, title, summary, source, publishedAt }) => ({
    id, title, summary, source, publishedAt: new Date(publishedAt).toISOString(),
  }));
  return NextResponse.json({ ok: true, items: pending });
}
