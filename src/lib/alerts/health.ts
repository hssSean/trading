// 推薦單的健康檢查：掃描停了要講，每天報一次平安。
// 掃描自己停掉時送不出通知，所以 watch() 有三條路會叫它：平常的外部排程、Vercel 每天一次的排程、私人 repo 的 GitHub 排程。
import { HOUR, QUARTER, inQuiet } from './scan';
import { readList, readPrefs, readQuick, readStatus, type Push, type Store } from './store';
import type { AlertStatus, AlertsResp, QuickStatus } from './types';

/** 整點過多久還沒檢查成功就算停了（平常約半分鐘，失敗會每 5 分鐘重試） */
export const LATE = 20 * 60_000;
const DAY = 24 * HOUR, KEY = 'alerts:watch';
interface Watch { down?: number; day?: number; quick?: number }
export interface Health { state: 'ok' | 'down' | 'new'; due: number; last: number | null; ok: number; total: number; missed: number[] }

export function health(st: AlertStatus | null, now: number): Health {
  const due = Math.floor((now - LATE) / HOUR) * HOUR, done = st?.done?.length ? st.done : st?.lastScan ? [Math.floor(st.lastScan / HOUR) * HOUR] : [];
  if (!done.length) return { state: 'new', due, last: null, ok: 0, total: 0, missed: [] };
  const set = new Set(done), first = Math.min(...done), last = Math.max(...done), want: number[] = [];
  for (let t = Math.max(first, due - DAY + HOUR); t <= due; t += HOUR) want.push(t);
  const missed = want.filter(t => !set.has(t));
  return { state: last < due ? 'down' : 'ok', due, last, ok: want.length - missed.length, total: want.length, missed };
}
/** 每 15 分鐘那一輪：連續漏兩次以上才算停，漏一次常常是下一次就補上了。沒有 15 分 K 的規則就回 null */
export function quickHealth(q: QuickStatus | null, now: number): AlertsResp['health']['quick'] {
  if (!q || q.last === null) return null;
  const due = Math.floor((now - LATE) / QUARTER) * QUARTER, from = Math.max(q.since, due - DAY + QUARTER), missed = q.miss.filter(t => t >= from);
  for (let t = Math.max(q.last + QUARTER, from); t <= due; t += QUARTER) missed.push(t);
  const total = Math.max(0, Math.round((due - from) / QUARTER) + 1), lag = [...q.lag].sort((a, b) => a - b);
  return { state: q.last < due - QUARTER ? 'down' : 'ok', ok: total - missed.length, total, missed, last: q.last, lag: lag.length ? lag[Math.floor(lag.length / 2)] : null };
}
const hm = (t: number) => { const m = Math.floor(t / 60_000) + 480; return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const some = (x: number[]) => (x.length > 4 ? `${x.slice(0, 4).map(hm).join('、')} 等 ${x.length} 次` : x.map(hm).join('、'));
const URL = '/alerts#health';

/** 該講才講：停了講一次、恢復講一次、每天一則平安。不吵的時段先不講，過了再講 */
export async function watch(r: Store, now: number, push: Push): Promise<{ state: Health['state']; told: string | null }> {
  const [st, prefs, w0, qs] = await Promise.all([readStatus(r), readPrefs(r), r.get<Watch>(KEY), readQuick(r)]), h = health(st, now), w = w0 ?? {}, q = quickHealth(qs, now);
  if (h.state === 'new' || !prefs.push || inQuiet(prefs.quiet, now)) return { state: h.state, told: null };
  const day = Math.floor((now + 8 * HOUR) / DAY), hour = Math.floor(now / HOUR + 8) % 24, dueDaily = prefs.daily !== null && hour >= prefs.daily && w.day !== day;
  let msg: { title: string; body: string; tag: string } | null = null, next: Watch = w, told: string | null = null;
  if (h.state === 'down' && !w.down) {
    const err = st?.error && (st.errorAt ?? 0) > (st.lastScan ?? 0);
    msg = { title: '注意：推薦單檢查停了', body: `最近一次成功是 ${hm(h.last!)}，現在有單也不會通知你。\n${err ? '原因：抓行情一直失敗。' : '原因：排程沒有來。'}恢復後會再跟你說。`, tag: 'alerts-health' };
    next = { ...w, down: h.last! }; told = 'down';
  } else if (h.state === 'ok' && w.down) {
    const lost = h.missed.filter(t => t > w.down!);
    msg = { title: '推薦單檢查恢復了', body: `${lost.length ? `漏檢 ${some(lost)}，那段時間的單不會補通知。` : '沒有漏掉整點。'}之後照常通知。`, tag: 'alerts-health' };
    next = { day: w.day, quick: q?.state === 'down' ? w.quick : undefined }; told = 'up';
  } else if (h.state === 'ok' && q?.state === 'down' && !w.quick) {   // 整個停掉時上面已經講了，這裡只講 15 分鐘那一輪自己壞掉
    msg = { title: '注意：短線的檢查停了', body: `每 15 分鐘那一輪最近一次成功是 ${hm(q.last!)}，看 15 分 K 的單現在不會通知你。\n整點那一輪目前沒有漏。恢復後會再跟你說。`, tag: 'alerts-quick' };
    next = { ...w, quick: q.last! }; told = 'quick-down';
  } else if (q?.state === 'ok' && w.quick) {
    msg = { title: '短線的檢查恢復了', body: '每 15 分鐘那一輪恢復了，停掉那段時間的單不會補通知。', tag: 'alerts-quick' };
    next = { ...w, quick: undefined }; told = 'quick-up';
  } else if (dueDaily) {
    const n = (await readList(r)).filter(a => !a.test && a.sentAt != null && now - a.sentAt < DAY).length;
    msg = h.state === 'down' ? { title: '推薦單檢查還是停的', body: `最近一次成功是 ${hm(h.last!)}，現在有單也不會通知你。`, tag: 'alerts-daily' }
      : { title: '平安：推薦單檢查正常', body: `${h.total >= 24 ? '過去一天' : '上線後'}整點檢查 ${h.total} 次，成功 ${h.ok} 次${h.missed.length ? `，漏了 ${some(h.missed)}` : ''}。${q ? `每 15 分鐘的 ${q.total} 次，成功 ${q.ok} 次。` : ''}${n ? `一天內出了 ${n} 張單。` : '一天內沒有單。'}`, tag: 'alerts-daily' };
    next = { ...w, day }; told = 'daily';
  }
  if (!msg) return { state: h.state, told: null };
  if ((await r.set(`${KEY}:lock`, now, { nx: true, ex: 60 })) === null) return { state: h.state, told: null };   // 兩條路同時來，只講一次
  if ((await push({ ...msg, url: URL })) === false) return { state: h.state, told: null };                        // 沒送到就不記，下次再試
  await r.set(KEY, next);
  return { state: h.state, told };
}
