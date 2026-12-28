// 收新九本模擬帳的每晚更新。只收私人 repo 的 GitHub Actions 送來的（身分用 GitHub 簽的短效證明，不用密鑰）。
import { NextRequest, NextResponse } from 'next/server';
import { getRedisOrNull } from '@/lib/apiAuth';
import { checkGithubToken, ISSUER, type Jwk } from '@/lib/books/ghOidc';
import { saveNine } from '@/lib/books/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;
const MAX = 4_000_000;

export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return NextResponse.json({ ok: false }, { status: 401 });
  let keys: Jwk[];
  try {
    const r = await fetch(`${ISSUER}/.well-known/jwks`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    keys = ((await r.json()) as { keys: Jwk[] }).keys;
  } catch { return NextResponse.json({ ok: false, reason: '暫時無法驗證' }, { status: 503 }); }
  const bad = checkGithubToken(token, keys, Date.now());
  if (bad) { console.warn(`[books] 不收：${bad}`); return NextResponse.json({ ok: false }, { status: 401 }); }
  const redis = getRedisOrNull();
  if (!redis) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  const text = await req.text();
  if (text.length > MAX) return NextResponse.json({ ok: false, reason: '太大' }, { status: 413 });
  let raw: unknown; try { raw = JSON.parse(text); } catch { return NextResponse.json({ ok: false, reason: '格式不對' }, { status: 400 }); }
  try {
    const s = await saveNine(redis, raw);
    return NextResponse.json(s, { status: s.ok ? 200 : 409 });
  } catch { return NextResponse.json({ ok: false, reason: '存不進去' }, { status: 502 }); }
}
