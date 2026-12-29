// 推薦單的健康檢查：掃描停了要講，每天報一次平安。
// 掃描自己停掉時送不出通知，所以 watch() 有三條路會叫它：平常的外部排程、Vercel 每天一次的排程、私人 repo 的 GitHub 排程。
import { HOUR, inQuiet } from './scan';
import { readList, readPrefs, readStatus, type Push, type Store } from './store';
import type { AlertStatus } from './types';

/** 整點過多久還沒檢查成功就算停了（平常約半分鐘，失敗會每 5 分鐘重試） */
export const LATE = 20 * 60_000;
const DAY = 24 * HOUR, KEY = 'alerts:watch';
interface Watch { down?: number; day?: number }
export interface Health { state: 'ok' | 'down' | 'new'; due: number; last: number | null; ok: number; total: number; missed: number[] }

export function health(st: AlertStatus | null, now: number): Health {
  const due = Math.floor((now - LATE) / HOUR) * HOUR, done = st?.done?.length ? st.done : st?.lastScan ? [Math.floor(st.lastScan / HOUR) * HOUR] : [];
  if (!done.length) return { state: 'new', due, last: null, ok: 0, total: 0, missed: [] };
  const set = new Set(done), first = Math.min(...done), last = Math.max(...done), want: number[] = [];
  for (let t = Math.max(first, due - DAY + HOUR); t <= due; t += HOUR) want.push(t);
  const missed = want.filter(t => !set.has(t));
  return { state: last < due ? 'down' : 'ok', due, last, ok: want.length - missed.length, total: want.length, missed };
}
const hm = (t: number) => `${String(Math.floor(t / HOUR + 8) % 24).padStart(2, '0')}:00`;
const some = (x: number[]) => (x.length > 4 ? `${x.slice(0, 4).map(hm).join('、')} 等 ${x.length} 次` : x.map(hm).join('、'));
const URL = '/alerts#health';

/** 該講才講：停了講一次、恢復講一次、每天一則平安。不吵的時段先不講，過了再講 */
export async function watch(r: Store, now: number, push: Push): Promise<{ state: Health['state']; told: string | null }> {
  const [st, prefs, w0] = await Promise.all([readStatus(r), readPrefs(r), r.get<Watch>(KEY)]), h = health(st, now), w = w0 ?? {};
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
    next = { day: w.day }; told = 'up';
  } else if (dueDaily) {
    const n = (await readList(r)).filter(a => !a.test && a.sentAt != null && now - a.sentAt < DAY).length;
    msg = h.state === 'down' ? { title: '推薦單檢查還是停的', body: `最近一次成功是 ${hm(h.last!)}，現在有單也不會通知你。`, tag: 'alerts-daily' }
      : { title: '平安：推薦單檢查正常', body: `${h.total >= 24 ? '過去一天' : '上線後'}檢查 ${h.total} 次，成功 ${h.ok} 次${h.missed.length ? `，漏了 ${some(h.missed)}` : ''}。${n ? `一天內出了 ${n} 張單。` : '一天內沒有單。'}`, tag: 'alerts-daily' };
    next = { ...w, day }; told = 'daily';
  }
  if (!msg) return { state: h.state, told: null };
  if ((await r.set(`${KEY}:lock`, now, { nx: true, ex: 60 })) === null) return { state: h.state, told: null };   // 兩條路同時來，只講一次
  if ((await push({ ...msg, url: URL })) === false) return { state: h.state, told: null };                        // 沒送到就不記，下次再試
  await r.set(KEY, next);
  return { state: h.state, told };
}
