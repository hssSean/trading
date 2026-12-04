// 判讀者（Claude 雲端排程）寫回判讀結果；高影響的推播給 SUPABASE_PROFILE_ID（每天最多 3 則）。
import { NextRequest, NextResponse } from 'next/server';
import { getRedisOrNull } from '@/lib/apiAuth';
import { checkNewsSecret } from '@/lib/news/auth';
import { applyLabels } from '@/lib/news/label';
import { newsRedisFrom } from '@/lib/news/store';
import { sendWebPushToUser, type WebPushPayload } from '@/lib/webpush';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function POST(req: NextRequest) {
  const auth = checkNewsSecret(req.headers.get('authorization'), process.env.NEWS_LABEL_SECRET);
  if (auth === 'missing') return NextResponse.json({ ok: false, reason: 'NEWS_LABEL_SECRET 未設定' }, { status: 503 });
  if (auth === 'bad') return NextResponse.json({ ok: false, reason: 'Unauthorized' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, reason: 'body 不是 JSON' }, { status: 400 }); }
  const profileId = process.env.SUPABASE_PROFILE_ID ?? '';
  // 沒設 profile 就不推播，也不消耗每日額度
  const push = profileId
    ? async (p: WebPushPayload) => (await sendWebPushToUser(profileId, p)).some((x) => x.ok)
    : null;
  const res = await applyLabels(newsRedisFrom(r), body, push, Date.now());
  if (!res.ok) return NextResponse.json({ ...res, reason: res.error }, { status: 400 });
  console.log(`[news] label accepted=${res.accepted} rejected=${res.rejected.length} pushed=${res.pushed}`);
  return NextResponse.json(res);
}
