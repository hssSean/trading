// 推薦單的存取（Redis）和一輪工作。只給本人看；只通知，不下單。
import { gunzipSync, gzipSync } from 'zlib';
import type { Redis } from '@upstash/redis';
import { DAY, HOUR, QUARTER, buildPrep, choose, follow, followMine, hasQuick, pool, pushBatch, pushText, rOf, scan, type Deps, type Prep, type Seen } from './scan';
import { evalExpr, type Expr } from './expr';
import { DEFAULT_PREFS, type Alert, type AlertConfig, type AlertPrefs, type AlertStatus, type QuickStatus } from './types';

const K = { cfg: 'alerts:config', prep: 'alerts:prep', list: 'alerts:list', prefs: 'alerts:prefs', status: 'alerts:status', hour: 'alerts:hour', quick: 'alerts:quick', statusQ: 'alerts:status:quick', seen: 'alerts:seen', lock: 'alerts:lock', chart: (id: string) => `alerts:chart:${id}` };
export type Store = Pick<Redis, 'get' | 'set' | 'del'>;
export type Push = (p: { title: string; body: string; tag: string; url: string }) => Promise<unknown>;   // 回 false＝沒有任何手機收到
const KEEP = 500, CHART_DAYS = 45;

const zip = (x: unknown) => gzipSync(JSON.stringify(x)).toString('base64');
const unzip = <T,>(s: string): T => JSON.parse(gunzipSync(Buffer.from(s, 'base64')).toString('utf8')) as T;
async function readZ<T>(r: Store, k: string): Promise<T | null> { const s = await r.get<string>(k); return s ? unzip<T>(s) : null; }

export const readConfig = (r: Store) => readZ<AlertConfig>(r, K.cfg);
export const readList = async (r: Store) => (await readZ<Alert[]>(r, K.list)) ?? [];
export const readPrefs = async (r: Store): Promise<AlertPrefs> => { const p = (await r.get<Partial<AlertPrefs>>(K.prefs)) ?? {}; return { ...DEFAULT_PREFS, ...p, risk: { ...DEFAULT_PREFS.risk, ...(p.risk ?? {}) } }; };
export const readStatus = (r: Store) => r.get<AlertStatus>(K.status);
export const readQuick = (r: Store) => r.get<QuickStatus>(K.statusQ);
export const readChart = (r: Store, id: string) => readZ<Alert['chart']>(r, K.chart(id));
const EMPTY: Alert['chart'] = { tf: '', bars: [], lines: [] };
/** 舊的清掉，但還在跑的（單子或自己的紀錄）一定留著 */
async function writeList(r: Store, list: Alert[]) { await r.set(K.list, zip(list.filter((a, i) => i < KEEP || (a.state === 'open' && a.sentAt != null) || a.mine?.state === 'open').map(a => ({ ...a, chart: EMPTY })))); }

/** 格式對不對；不對回原因 */
export function badConfig(x: unknown): string | null {
  const c = x as AlertConfig;
  if (!c || c.v !== 1 || !Array.isArray(c.rules) || !c.prep || !c.groups || !c.share || typeof c.cost !== 'number') return '格式不對';
  const bars = { t: [0, HOUR], o: [1, 1], h: [1, 1], l: [1, 1], c: [1, 1], qv: [1, 1] };
  const x0 = { bars, day: () => 1, share: () => 1, last: 1, q24: 1, fund: { t: [0], r: [0] }, other: () => ({ ctx: x0 as never, idx: (i: number) => i }) };
  try {
    const run = (e: Expr | undefined) => { if (e !== undefined) evalExpr(e, x0 as never); };
    Object.values(c.prep).forEach(run); run(c.universe); Object.values(c.share).forEach(s => { run(s.at); run(s.of); });
    for (const [k, w] of Object.entries(c.pick ?? {})) { [w.min, w.by, w.order].forEach(run); if (w.live) run(w.live.gate?.at); if (!(w.top >= 1 && w.n >= 1 && w.least >= 1) || (w.live && !(w.live.bars >= 2 && w.live.bars <= 1500 && w.live.pool >= w.top && w.live.pool <= 200))) return `挑幣 ${k} 不對`; }
    if (c.risk && !(c.risk.many >= 1)) return '總風險的張數不對';
    const ids = new Set<string>();
    for (const q of c.rules) {
      if (!/^[A-Za-z0-9]+$/.test(q.id) || ids.has(q.id) || !(q.side === 1 || q.side === -1) || !['15m', '1h', '4h', '12h'].includes(q.tf) || !c.groups[q.group]) return `規則 ${q.id} 不對`;
      if (!(q.rr >= 2) || !(q.holdH === null || q.holdH > 0) || !(q.maxStop > 0) || !(q.validMin > 0) || !(q.cooldown >= 1)) return `規則 ${q.id} 的數字不對`;
      if (q.odds && !(q.odds.win > 0 && q.odds.win < 100 && q.odds.avgWin > 0 && q.odds.avgLoss < 0)) return `規則 ${q.id} 的勝率不對`;
      if (q.herd && !(q.tf === '15m' && q.herd.label && q.herd.hours > 0 && q.herd.hours <= 48 && q.herd.min >= 1)) return `規則 ${q.id} 的標示不對`;
      if (q.pick !== undefined && !c.pick?.[q.pick]) return `規則 ${q.id} 的挑幣不對`;
      if (q.hours && !(q.hours.length && q.hours.every(h => Number.isInteger(h) && h >= 0 && h < 24))) return `規則 ${q.id} 的時間不對`;
      if (q.from !== undefined && !(q.from > 1.7e12 && q.from < 4e12)) return `規則 ${q.id} 的開始時間不對`;
      if (q.hold && !(['short', 'long'].includes(q.hold.kind) && q.hold.typ > 0 && q.hold.typ <= (q.holdH ?? Infinity))) return `規則 ${q.id} 的短線長線不對`;
      ids.add(q.id); [q.pre, q.when, q.gate, q.score, q.stop, ...q.lines.map(l => l.at), ...Object.values(q.vars ?? {}).map(v => v.at)].forEach(run);
    }
  } catch (e) { return String(e).slice(0, 80); }
  return null;
}
export async function saveConfig(r: Store, raw: unknown): Promise<{ ok: boolean; reason: string }> {
  const bad = badConfig(raw);
  if (bad) return { ok: false, reason: bad };
  if ((raw as AlertConfig).test) return { ok: false, reason: '測試設定不收' };
  await r.set(K.cfg, zip(raw)); await r.del(K.prep);
  return { ok: true, reason: '已更新' };
}
export async function savePrefs(r: Store, p: Partial<AlertPrefs>): Promise<AlertPrefs> {
  const old = await readPrefs(r), hr = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 24;
  const u = (x: unknown, was: number | null) => (x === null ? null : typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 1e9 ? x : was), k = (p.risk ?? {}) as Partial<AlertPrefs['risk']>;
  const next: AlertPrefs = {
    push: typeof p.push === 'boolean' ? p.push : old.push, results: typeof p.results === 'boolean' ? p.results : old.results,
    off: Array.isArray(p.off) ? p.off.filter(x => typeof x === 'string').slice(0, 50) : old.off,
    quiet: p.quiet === null ? null : Array.isArray(p.quiet) && hr(p.quiet[0]) && hr(p.quiet[1]) ? [p.quiet[0], p.quiet[1]] : old.quiet,
    daily: p.daily === null ? null : hr(p.daily) ? p.daily as number : old.daily,
    risk: { capital: u(k.capital, old.risk.capital), per: u(k.per, old.risk.per), maxPct: typeof k.maxPct === 'number' && k.maxPct >= 0.5 && k.maxPct <= 100 ? k.maxPct : old.risk.maxPct },
  };
  await r.set(K.prefs, next); return next;
}
/** 記自己的進場價；exit 有值＝自己先出場了；px 是 null＝取消這筆紀錄 */
export async function setMine(r: Store, id: string, price: number | null, now: number, exit?: number, u?: number): Promise<{ a?: Alert; reason?: string }> {
  const list = await readList(r), a = list.find(x => x.id === id);
  if (!a) return { reason: '找不到這張單' };
  if (price === null) delete a.mine;
  else {
    if (a.side * (price - a.stop) <= 0) return { reason: '這個進場價已經超過停損了，檢查一下數字' };
    const M5 = 300_000, cost = (await readConfig(r))?.cost ?? 0.001, keep = a.mine?.px === price ? a.mine : null;
    a.mine = keep ?? { px: price, at: now, checked: Math.ceil(now / M5) * M5, state: 'open' };
    if (u != null) a.mine.u = u;
    if (exit != null) a.mine = { ...a.mine, state: 'manual', exitPx: exit, exitAt: now, r: rOf(a, price, exit, cost) };
  }
  await writeList(r, list); return { a };
}

async function prepFor(r: Store, d: Deps, cfg: AlertConfig, now: number, before?: () => Promise<unknown>): Promise<{ p: Prep; built: boolean }> {
  const p = await readZ<Prep>(r, K.prep);
  if (p && p.day === Math.floor(now / DAY)) return { p, built: false };
  await before?.();
  const q = await buildPrep(cfg, d, now); await r.set(K.prep, zip(q)); return { p: q, built: true };
}
/** 掃一次收盤：挑單、先存再推、把還在跑的單往前追。整點和每 15 分鐘共用 */
async function round(r: Store, d: Deps, cfg: AlertConfig, p: Prep, close: number, now: number, t0: number, quick: boolean, push: Push, key: string, sn?: Seen) {
  const res = await scan(cfg, d, p, close, quick, sn);
  // 前 10 分鐘先重試；還是抓不到（例如那幾個幣停牌）就照抓得到的做，不要整次都沒有單
  if (res.failed > res.tried * 0.2 && now - close < 10 * 60_000) throw new Error(`${res.tried} 個幣有 ${res.failed} 個抓不到 K 線`);
  if (res.bad && now - close < 10 * 60_000) throw new Error('排名要用的幣有很多抓不到 K 線');
  const [was, prefs] = await Promise.all([readList(r), readPrefs(r)]), list = was.filter(a => !(a.test && now >= a.validUntil));
  if (list.length < was.length) await writeList(r, list);                    // 測試單過了有效時間就拿掉，不會一直留在清單上
  const seen = new Set(list.map(a => a.id)), fresh = choose(cfg, res.found.filter(a => !seen.has(a.id)), list, prefs, now + (Date.now() - t0));
  for (const a of fresh) await r.set(K.chart(a.id), zip(a.chart), { ex: CHART_DAYS * 86_400 });
  // 先存再推：推播失敗單子還在 App 裡，也不會因為重試推兩次
  const all = [...fresh, ...list]; if (fresh.length) await writeList(r, all);
  await r.set(key, close);
  let pushed = 0, fail: number | undefined | null = null;
  if (prefs.push) for (const m of pushBatch(fresh.filter(a => a.sentAt != null))) { fail = (await push(m)) === false ? now : undefined; pushed++; }
  const done = await track(cfg, d, all, now);
  if (done.changed) {
    const now2 = await readList(r), upd = new Map(done.list.map(a => [a.id, a]));   // 期間使用者可能剛記了進場價
    await writeList(r, now2.map(a => { const u = upd.get(a.id); return u ? { ...u, mine: a.mine && u.mine && a.mine.px === u.mine.px && a.mine.state === 'open' ? { ...u.mine, u: a.mine.u } : a.mine } : a; }));
    if (prefs.push && prefs.results) for (const a of done.mine) await push(resultText(a));
  }
  return { found: res.found.length, sent: pushed, tried: res.tried, failed: res.failed, closed: done.closed.length, fail };
}
/**
 * 每分鐘被叫一次也沒關係：這個整點做過就直接回（只花一次讀取）。
 * 掃描失敗不記「做過」，下一分鐘再試；整點過 40 分鐘還沒成功就等下一個整點。
 */
export async function runAlerts(r: Store, d: Deps, now: number, push: Push): Promise<Record<string, unknown> | null> {
  const close = Math.floor(now / HOUR) * HOUR;
  if (now - close > 40 * 60_000) return null;
  if (Number(await r.get(K.hour)) === close) return null;
  const cfg = await readConfig(r);
  if (!cfg) { await r.set(K.hour, close); return null; }
  if ((await r.set(K.lock, now, { nx: true, ex: 100 })) === null) return null;
  const st = (await readStatus(r)) ?? { lastScan: null, lastPrep: null, coins: 0 }, t0 = Date.now();
  const at = (stage: string) => r.set(K.status, { ...st, startedAt: now, stage } satisfies AlertStatus);
  try {
    const { p, built } = await prepFor(r, d, cfg, now, () => at('每日數值')); if (built) st.lastPrep = now;
    await at('掃描');
    const { fail, ...res } = await round(r, d, cfg, p, close, now, t0, false, push, K.hour);
    await r.set(K.status, { ...st, lastScan: now, coins: Object.keys(p.vals).length, ms: Date.now() - t0, error: undefined, done: [...(st.done ?? []).filter(t => t !== close), close].slice(-200), startedAt: now, stage: '完成', pushFail: fail === null ? st.pushFail : fail } satisfies AlertStatus);
    return res;
  } catch (e) {
    await r.set(K.status, { ...st, error: String(e).slice(0, 160), errorAt: now } satisfies AlertStatus);
    throw e;
  } finally { await r.del(K.lock); }
}
/** 每 15 分鐘那一輪：只看 15 分 K 的規則。跟整點那輪分開記，一邊壞掉不影響另一邊；失敗就下次再試，過了 15 分鐘看下一根 */
export async function runQuick(r: Store, d: Deps, now: number, push: Push): Promise<Record<string, unknown> | null> {
  const close = Math.floor(now / QUARTER) * QUARTER;
  if (Number(await r.get(K.quick)) === close) return null;
  const cfg = await readConfig(r);
  if (!cfg || !hasQuick(cfg)) { await r.set(K.quick, close); await r.del(K.statusQ); return null; }
  if ((await r.set(K.lock, now, { nx: true, ex: 100 })) === null) return null;
  const st = (await readQuick(r)) ?? { last: null, since: close, miss: [], lag: [] }, t0 = Date.now();
  try {
    const { p } = await prepFor(r, d, cfg, now), old = await r.get<Seen>(K.seen), max = Math.max(...cfg.rules.filter(q => q.tf === '15m').map(q => q.cooldown)) * QUARTER;
    // 中間斷超過一小時就重新開始記，不然斷掉那段成立過的會當成沒有過
    const sn: Seen = { since: old && close - old.last <= HOUR ? old.since : close, last: close, at: Object.fromEntries(Object.entries(old?.at ?? {}).filter(([, t]) => close - t < max)),
      raw: Object.fromEntries(Object.entries(old?.raw ?? old?.at ?? {}).filter(([k, t]) => close - t <= (cfg.rules.find(q => q.id === k.split('|')[0])?.herd?.hours ?? 0) * HOUR)) };
    const { fail, ...res } = await round(r, d, cfg, p, close, now, t0, true, push, K.quick, sn);
    await r.set(K.seen, sn);
    const miss = [...st.miss]; for (let t = (st.last ?? close) + QUARTER; t < close; t += QUARTER) miss.push(t);
    const ms = Date.now() - t0;
    await r.set(K.statusQ, { last: close, since: st.since, ms, miss: miss.slice(-200), lag: [...st.lag, Math.round((now + ms - close) / 1000)].slice(-50) } satisfies QuickStatus);
    if (fail !== null) { const h = await readStatus(r); if (h) await r.set(K.status, { ...h, pushFail: fail } satisfies AlertStatus); }
    return res;
  } catch (e) {
    await r.set(K.statusQ, { ...st, error: String(e).slice(0, 160), errorAt: now } satisfies QuickStatus);
    throw e;
  } finally { await r.del(K.lock); }
}
/** 還在跑的單往前走到現在。沒通知的也追，才知道錯過了什麼 */
async function track(cfg: AlertConfig, d: Deps, list: Alert[], now: number) {
  const from = (a: Alert) => Math.min(a.state === 'open' ? a.checked : Infinity, a.mine?.state === 'open' ? a.mine.checked : Infinity);
  const open = list.filter(a => !a.test && now - from(a) >= 300_000).sort((a, b) => from(a) - from(b)).slice(0, 60);
  const closed: Alert[] = [], mine: Alert[] = [], upd = new Map<string, Alert>();
  await pool(open, 10, async a => {
    const b = await d.bars(a.sym, '5m', 1000, from(a)), n = followMine(follow(a, b, cfg.cost), b, cfg.cost);
    upd.set(a.id, n);
    if (a.state === 'open' && n.state !== 'open') closed.push(n);
    if (a.mine?.state === 'open' && n.mine?.state !== 'open') mine.push(n);
  });
  return { changed: upd.size > 0, closed, mine, list: list.map(a => upd.get(a.id) ?? a) };
}
function resultText(a: Alert) {
  const m = a.mine?.r, how = a.mine?.state === 'win' ? '碰到停利' : a.mine?.state === 'loss' ? '碰到停損' : '時間到了';
  return { title: `${a.sym.replace(/USDT$/, '')} ${how}`, body: `你記的那單約 ${m == null ? '—' : `${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(2)}R`}。這是用幣安價格算的，請到交易所看實際狀況。`, tag: `alert-end-${a.id}`, url: `/alerts/${a.id}` };
}

/** 測試單：用 BTC 最近的 K 線做一張，標「測試」，不算進任何成績 */
export async function sendTest(r: Store, d: Deps, now: number, push: Push): Promise<Alert> {
  const b = await d.bars('BTCUSDT', '1h', 72), n = b.t.length - 1, ref = b.c[n], hi = Math.max(...b.h.slice(-12)), sw = Math.min(0.08, Math.max(0.02, hi / ref - 1)), stop = ref * (1 + sw), R = stop - ref, ts = b.t[n] + HOUR;
  const a: Alert = { id: `test-BTCUSDT-${Math.floor(now / 1000)}`, rule: 'test', name: '測試單', sym: 'BTCUSDT', side: -1, tf: '1h', ts, sentAt: now, ref, stop, tp: ref - 2 * R, rr: 2, chase: ref - 0.5 * R, giveUp: ref + 0.5 * R,
    validUntil: ts + 2 * HOUR, endAt: ts + 48 * HOUR, q24: 0, bingx: true, why: ['這張是試通知用的，不是推薦單，不要照著下單。', '真的推薦單會在這裡寫為什麼進場。'],
    chart: { tf: '1h', bars: b.t.map((t, i) => [t, b.o[i], b.h[i], b.l[i], b.c[i]]), lines: [{ label: '範例線', v: Math.min(...b.l.slice(-24, -1)) }] }, state: 'open', checked: ts, test: true };
  await r.set(K.chart(a.id), zip(a.chart), { ex: 3 * 86_400 });
  await writeList(r, [a, ...(await readList(r)).filter(x => !x.test)]);
  await push(pushText(a)); return a;
}

/** 檢查用：外部排程上次什麼時候來、這個整點掃過沒 */
export async function probe(r: Store) { const [run, hour, lock] = await Promise.all([r.get('scan-run-lock'), r.get(K.hour), r.get(K.lock)]); return { ledgerRound: run ?? null, hourDone: hour ?? null, scanning: lock ?? null, now: Date.now() }; }
