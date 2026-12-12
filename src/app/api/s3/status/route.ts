// 首頁「策略總覽」用（2026-12-13）：每週檢查結論、淘汰標記、健康檢查、全自動總開關、前向影子追蹤。唯讀。
import { NextRequest, NextResponse } from 'next/server';
import { checkUserSession, getRedisOrNull, parseJson } from '@/lib/apiAuth';
import type { StatusResp, HealthDoc, ReviewEntry } from '@/lib/s3s1/statusView';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  if (!(await checkUserSession(req))) return NextResponse.json({ ok: false, reason: '尚未登入' }, { status: 401 });
  const r = getRedisOrNull();
  if (!r) return NextResponse.json({ ok: false, reason: 'Redis 未設定' }, { status: 500 });
  try {
    const [retired, pst, health, alloc, shadow] = await Promise.all([
      r.hgetall<Record<string, unknown>>('s3s1:retired'),
      r.get('pipeline:state'),
      r.get('health:last'),
      r.get('autopilot:alloc'),
      r.get('shadow:xs'),
    ]);
    const p = pst ? parseJson<{ at?: number; weeklyAt?: number; review?: Record<string, ReviewEntry> }>(pst) : null;
    const a = alloc ? parseJson<{ at: number; enabled: boolean; halted: string | null; alloc: Record<string, unknown> }>(alloc) : null;
    const body: StatusResp = {
      ok: true, now: Date.now(),
      retired: Object.fromEntries(Object.entries(retired ?? {}).map(([k, v]) => [k, parseJson<{ at?: number; reason?: string }>(v)])),
      review: p?.review ?? {},
      pipelineAt: p?.weeklyAt ?? p?.at ?? null,
      health: health ? parseJson<HealthDoc>(health) : null,
      autopilot: a ? { enabled: !!a.enabled, halted: a.halted ?? null, allocCount: Object.keys(a.alloc ?? {}).length, at: a.at ?? null } : null,
      shadow: shadow ? parseJson<StatusResp['shadow']>(shadow) : null,
    };
    return NextResponse.json(body);
  } catch (e) {
    return NextResponse.json({ ok: false, reason: `讀取 Redis 失敗：${String(e).slice(0, 120)}` }, { status: 500 });
  }
}
