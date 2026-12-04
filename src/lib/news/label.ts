// 判讀結果寫回＋高影響推播。推播函數由呼叫端注入（route 用 sendWebPushToUser），方便測試。
import type { WebPushPayload } from '@/lib/webpush';
import { loadNews, type NewsRedis } from './store';
import { BATCH_MAX, NEWS_KEYS, type NewsItem, type NewsLabel } from './types';
import { validateLabels } from './validate';

export const PUSH_DAILY_MAX = 3;

export function pendingList(items: NewsItem[], labels: Record<string, NewsLabel>, max = BATCH_MAX): NewsItem[] {
  return items.filter((x) => !Object.hasOwn(labels, x.id)).slice(0, max);
}

export function pushPayload(id: string, l: NewsLabel): WebPushPayload {
  const title = l.direction === 'bull' ? '📰 利多' : l.direction === 'bear' ? '📰 利空' : '📰 重大消息';
  return { title, body: `${l.titleZh}（${l.coins.join('、')}）`, tag: `news-${id}`, url: '/news' };
}

export interface ApplyResult {
  ok: boolean;
  error?: string;
  accepted: number;
  rejected: { id: string; reason: string }[];
  pushed: number;
}

export async function applyLabels(
  redis: NewsRedis,
  body: unknown,
  push: ((p: WebPushPayload) => Promise<boolean>) | null, // null = 不推播（不佔每日額度）；true = 至少一個裝置送達
  now: number,
): Promise<ApplyResult> {
  const { items, labels } = await loadNews(redis);
  // 假設：只有單一排程呼叫；並行時可能重寫同一則，每日推播總數仍受 INCR 上限
  const pendingIds = new Set(items.filter((x) => !Object.hasOwn(labels, x.id)).map((x) => x.id));
  const v = validateLabels(body, pendingIds, now);
  if (v.error) return { ok: false, error: v.error, accepted: 0, rejected: [], pushed: 0 };

  if (v.accepted.length) {
    await redis.hset(NEWS_KEYS.labels, Object.fromEntries(v.accepted.map((a) => [a.id, JSON.stringify(a.label)])));
  }
  await redis.hset(NEWS_KEYS.meta, { labeledAt: now, labelError: v.rejected.length ? `上一批拒絕 ${v.rejected.length} 筆` : '' });

  // 推播：本批高影響的，依發布時間新到舊；計數先加再判斷，推播失敗不回滾（寧可少推不重推）
  const at = new Map(items.map((x) => [x.id, x.publishedAt]));
  const high = v.accepted.filter((a) => a.label.impact === 'high').sort((a, b) => (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0));
  const key = NEWS_KEYS.push(new Date(now).toISOString().slice(0, 10));
  let pushed = 0;
  for (const a of push ? high : []) {
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 2 * 86_400);
    if (n > PUSH_DAILY_MAX) break;
    try {
      if (await push!(pushPayload(a.id, a.label))) pushed++;
    } catch (e) {
      console.error(`[news] push failed id=${a.id}`, e instanceof Error ? e.message : e);
    }
  }
  return { ok: true, accepted: v.accepted.length, rejected: v.rejected, pushed };
}
