// 推薦單掃描：每小時（有 15 分 K 的規則就每 15 分鐘）收盤後算一次，找到就回一張單。只讀公開行情、只通知，不下單。
// 規則、名稱、說明都在私人設定裡（types.ts 的 AlertConfig）；這裡只負責照設定算。
import { dedupe, evalExpr, linkTf, tfMs, type Ctx, type Expr } from './expr';
import type { Herd, Hold, Alert, AlertConfig, AlertPrefs, AlertRule, Bars, Tf } from './types';

export const HOUR = 3_600_000, DAY = 86_400_000;
export interface Deps {
  symbols(): Promise<string[]>;
  tickers(): Promise<Map<string, { last: number; q24: number }>>;
  /** 已收盤的 K 線，舊到新 */
  bars(sym: string, tf: Tf | '5m', limit: number, from?: number): Promise<Bars>;
  funding(sym: string, limit: number): Promise<{ t: number[]; r: number[] }>;
  /** 使用者的交易所有哪些合約；查不到回 null（就不擋） */
  bingx(): Promise<string[] | null>;
}
export interface Prep { day: number; vals: Record<string, Record<string, number>>; share: Record<string, number>; rank: Record<string, string[]>; pick?: Record<string, string[]>; born?: Record<string, number>; bingx: string[] | null; miss: number }

/** 一次最多 n 個同時跑；單一個失敗回 null */
export async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (k < items.length) { const i = k++; try { out[i] = await f(items[i]); } catch { out[i] = null; } }
  }));
  return out;
}
const lastOf = (s: ArrayLike<number>) => (s.length ? s[s.length - 1] : NaN);

/** 每日數值：昨天日線收完後算一次 */
export async function buildPrep(cfg: AlertConfig, d: Deps, now: number): Promise<Prep> {
  const day = Math.floor(now / DAY), skip = new Set(cfg.skip ?? []), syms = (await d.symbols()).filter(s => !skip.has(s)), vals: Prep['vals'] = {}, all: Prep['vals'] = {};
  const picks = Object.entries(cfg.pick ?? {}), live = picks.some(([, q]) => q.live), born: Record<string, number> = {};
  let lost: string[] = [];
  if (cfg.pick && now % DAY < 5_000) await new Promise(ok => setTimeout(ok, 5_000 - (now % DAY)));   // 剛換日：等昨天的日線定下來再比
  const load = async (s: string) => {
    let b: Bars;
    try { b = await d.bars(s, '1d', 499); } catch { lost.push(s); return; }
    while (b.t.length && lastOf(b.t) >= day * DAY) for (const k of Object.keys(b) as (keyof Bars)[]) b[k].pop();
    if (!b.t.length || lastOf(b.t) !== (day - 1) * DAY) return;              // 今天剛上市或停牌：沒有昨天的日線
    const memo = new Map(), v: Record<string, number> = {};
    for (const [k, e] of Object.entries(cfg.prep)) { const x = lastOf(evalExpr(e, { bars: b }, memo)); if (Number.isFinite(x)) v[k] = x; }
    all[s] = v;
    if (live) {                                                               // 上市時間：日線只知道哪一天，剛上市的再問第一根 1 小時 K
      born[s] = b.t[0];
      if (b.t.length <= 40) born[s] = (await d.bars(s, '1h', 1, b.t[0]).catch(() => null))?.t[0] ?? b.t[0] + DAY;
    }
    if (cfg.universe !== undefined && !(one(cfg.universe, { day: k => v[k] ?? NaN }) > 0)) return;
    vals[s] = v;
  };
  await pool(syms, 30, load);
  if (cfg.pick && lost.length) { const again = lost; lost = []; await pool(again, 10, load); }               // 少一個幣名次就會變，再抓一次
  const miss = lost.length;
  if (syms.length && miss > syms.length * 0.05) throw new Error(`日線有 ${miss} 個幣抓不到`);
  const rank: Prep['rank'] = {}, share: Prep['share'] = {};
  const by = new Set([...Object.values(cfg.share).map(x => x.by), ...(cfg.rules.some(r => r.top) ? [Object.values(cfg.share)[0]?.by ?? 'q30'] : [])]);
  for (const k of Array.from(by)) rank[k] = Object.keys(vals).filter(s => vals[s][k] != null).sort((a, b) => vals[b][k] - vals[a][k]);
  for (const [k, q] of Object.entries(cfg.share)) {
    const S = rank[q.by].slice(0, q.top).filter(s => q.of === undefined || one(q.of, { day: dayOf(cfg, vals, s) }) > 0);
    share[k] = S.length ? S.filter(s => one(q.at, { day: dayOf(cfg, vals, s) }) > 0).length / S.length : NaN;
  }
  return { day, vals, share, rank, ...(cfg.pick ? { pick: Object.fromEntries(picks.filter(([, q]) => !q.live).map(([k, q]) => [k, pickOf(q, all)])) } : {}), ...(live ? { born } : {}), bingx: await d.bingx().catch(() => null), miss };
}
/** 跟全部的幣比過再挑幾個；看的是全部抓得到日線的幣（不先拿掉 universe 不要的，名次才對） */
type Pick1 = NonNullable<AlertConfig['pick']>[string];
export const pickOf = (q: Pick1, all: Prep['vals']) => topOf(q, Object.keys(all), (s, e) => one(e, { day: (k, o) => all[o ?? s]?.[k] ?? NaN }));
function topOf(q: Pick1, syms: string[], at: (s: string, e: Expr) => number): string[] {
  const S = syms.filter(s => at(s, q.min) > 0).map(s => ({ s, by: at(s, q.by), order: at(s, q.order) })).filter(x => Number.isFinite(x.by) && Number.isFinite(x.order)).sort((a, b) => b.by - a.by).slice(0, q.top);
  return S.length < q.least ? [] : S.sort((a, b) => a.order - b.order).slice(0, q.n).map(x => x.s);
}
const dayOf = (cfg: AlertConfig, vals: Prep['vals'], s: string) => (name: string, sym?: string) => vals[sym ?? s]?.[name] ?? cfg.seed?.[sym ?? s]?.[name] ?? NaN;
const ONE: Bars = { t: [0], o: [0], h: [0], l: [0], c: [0], qv: [0] };
const one = (e: Expr, x: Omit<Ctx, 'bars'>) => evalExpr(e, { ...x, bars: ONE })[0];

export const px = (p: number) => (!Number.isFinite(p) ? '—' : p >= 1000 ? p.toFixed(1) : p >= 1 ? p.toFixed(4) : p.toPrecision(4));
const show = (v: number, f: 'px' | 'pct' | 'n1' | 'int') => (f === 'px' ? px(v) : f === 'pct' ? `${v.toFixed(1)}%` : f === 'n1' ? v.toFixed(1) : String(Math.round(v)));

/** 這個整點有哪些週期收盤 */
export const dueRules = (cfg: AlertConfig, close: number, quick = false) => cfg.rules.filter(r => (r.tf === '15m') === quick && close % tfMs(r.tf) === 0 && (!r.hours || (close % HOUR === 0 && r.hours.includes((close / HOUR + 8) % 24))) && (r.from === undefined || close >= r.from) && (quick || !inQuiet(r.skipH ?? null, close)));
export const QUARTER = 900_000;
/** 有沒有 15 分 K 的規則 */
export const hasQuick = (cfg: AlertConfig) => cfg.rules.some(r => r.tf === '15m');

/** 15 分 K 的規則每個幣上次成立的時間；since = 從什麼時候開始每一根都有看；raw = 停損寬度也合格的那些（有 herd 的規則才記） */
export interface Seen { since: number; last: number; at: Record<string, number>; raw: Record<string, number> }
/** 一個幣、一條規則：最後一根收盤有沒有成立。成立就回一張單（還沒決定要不要通知） */
export function checkOne(cfg: AlertConfig, r: AlertRule, sym: string, close: number, set: Partial<Record<Tf, Bars>>, fund: { t: number[]; r: number[] } | undefined, p: Prep, q24: number, seen?: Seen): Alert | null {
  const b = set[r.tf], step = tfMs(r.tf);
  if (!b || b.t.length < 30 || lastOf(b.t) !== close - step) return null;
  const rest = { day: dayOf(cfg, p.vals, sym), share: (k: string) => p.share[k] ?? NaN, fund };
  const x: Ctx = { ...rest, bars: b, other: tf => linkTf(b, tf, set[tf] ?? { t: [], o: [], h: [], l: [], c: [], qv: [] }, r.tf, rest) };
  const memo = new Map(), n = b.t.length - 1;
  const ev = evalExpr(r.when, x, memo), wide = (i: number) => r.side * (1 - evalExpr(r.stop, x, memo)[i] / b.c[i]), fits = (i: number) => wide(i) > 0 && wide(i) <= r.maxStop;
  if (seen) {
    const k = `${r.id}|${sym}`, gap = r.cooldown * step;
    if (close - seen.since >= gap) {                                         // 每一根都看過了：照記下來的上一次算
      if (!(ev[n] > 0) || close - (seen.at[k] ?? -Infinity) < gap) return null;
      seen.at[k] = close; if (r.herd && fits(n)) seen.raw[k] = close;
    } else {                                                                  // 剛開始記：先用這段 K 線往回推
      const d = dedupe(ev, r.cooldown), j = d.lastIndexOf(true);
      if (j >= 0) { seen.at[k] = b.t[j] + step; if (r.herd && fits(j)) seen.raw[k] = b.t[j] + step; }
      if (j !== n) return null;
    }
    if (inQuiet(r.skipH ?? null, close)) return null;                         // 不出單的時段：訊號記著，單不出
  } else if (!dedupe(ev, r.cooldown)[n]) return null;
  if (r.gate !== undefined && !(evalExpr(r.gate, x, memo)[n] > 0)) return null;
  if (!fits(n)) return null;
  const ref = b.c[n], w = wide(n);
  const sw = Math.max(w, r.minStop), stop = ref * (1 - r.side * sw), R = ref - stop;
  const vars = Object.fromEntries(Object.entries(r.vars ?? {}).map(([k, v]) => [k, show(evalExpr(v.at, x, memo)[n], v.fmt)]));
  const from = Math.max(0, b.t.length - r.chartBars);
  return {
    id: `${r.id}-${sym}-${r.tf === '15m' ? close / QUARTER : close / HOUR}`, rule: r.id, name: r.name, badge: r.badge, sym, side: r.side, tf: r.tf, ts: close, sentAt: null,
    ref, stop, tp: ref + r.rr * R, rr: r.rr, chase: ref + r.chaseR * R, giveUp: ref - 0.5 * R,
    validUntil: close + r.validMin * 60_000, endAt: r.holdH === null ? null : close + r.holdH * HOUR, q24, bingx: p.bingx ? p.bingx.includes(sym) : true,
    why: r.why.map(s => s.replace(/\{(.+?)\}/g, (_, k: string) => vars[k] ?? '—')), record: r.record, odds: r.odds, hold: holdOf(r),
    chart: {
      tf: r.tf, bars: b.t.slice(from).map((t, i) => [t, b.o[from + i], b.h[from + i], b.l[from + i], b.c[from + i]]),
      lines: r.lines.map(l => { const s = evalExpr(l.at, x, memo); return l.kind === 'level' ? { label: l.label, v: s[n] } : { label: l.label, pts: b.t.slice(from).map((t, i) => [t, s[from + i]] as [number, number]).filter(q => Number.isFinite(q[1])) }; }),
    },
    state: 'open', checked: close, ...(r.score !== undefined ? { score: evalExpr(r.score, x, memo)[n] } : {}), ...(cfg.test ? { test: true } : {}),
  };
}

/** 這條做法的短線／長線標示，最久抱多久直接用規則的 */
export const holdOf = (r: Pick<AlertRule, 'hold' | 'holdH'>) => (r.hold ? { ...r.hold, max: r.holdH } : undefined);
export const KIND = { short: '短線', long: '長線' } as const;
export const holdText = (h: Hold) => { if (h.max === null) return `通常抱約 ${h.typ} 小時${h.p90 ? `，九成在 ${h.p90} 小時內` : ''}，沒有時間限制`; const m = h.max ?? h.typ; return h.typ >= m ? `多半抱滿 ${m} 小時` : `通常抱約 ${h.typ} 小時，最久 ${m} 小時`; };

/** 這次之前 hours 小時內（含剛好滿的那一根，不含這一根）有幾個幣成立過 */
export function herdCount(h: Herd, rule: string, close: number, before: Seen['raw'], after: Seen['raw']): number {
  const from = close - h.hours * HOUR, ok = (t: number | undefined) => t !== undefined && t >= from && t < close;
  return new Set([...Object.keys(before), ...Object.keys(after)].filter(k => k.startsWith(`${rule}|`) && (ok(before[k]) || ok(after[k])))).size;
}
/** 只加標示：價位、名額、先後都不看它 */
function markHerd(cfg: AlertConfig, found: Alert[], close: number, before: Seen['raw'], seen: Seen): Alert[] {
  return found.map(a => {
    const h = cfg.rules.find(r => r.id === a.rule)?.herd;
    if (!h) return a;
    const n = herdCount(h, a.rule, close, before, seen.raw);
    return n >= h.min ? { ...a, herd: n, tag: h.label, why: h.why ? [...a.why, h.why.replace('{n}', String(n))] : a.why } : { ...a, herd: n };
  });
}

/** 抓到這次收盤為止的 K 線；交易所剛收盤、那根還沒出來就等一下再抓一次 */
async function closed(d: Deps, s: string, tf: Tf, lim: number, close: number): Promise<Bars> {
  const last = Math.floor(close / tfMs(tf)) * tfMs(tf) - tfMs(tf);            // 這個整點已經收完的最後一根（4 小時線不是每小時都收）
  let b = await d.bars(s, tf, lim);
  if (lastOf(b.t) < last) { await new Promise(ok => setTimeout(ok, 1500)); b = await d.bars(s, tf, lim); }
  if (lastOf(b.t) > last) { const n = b.t.findIndex(t => t > last); for (const k of Object.keys(b) as (keyof Bars)[]) b[k] = b[k].slice(0, n); }
  if (lastOf(b.t) !== last) throw new Error('那根 K 線還沒出來');
  return b;
}
/** 收盤時才比的挑幣。bad = 太多幣抓不到，名次不能信（就不挑，由呼叫的人決定要不要重來） */
export async function pickLive(q: Pick1, d: Deps, p: Prep, tick: Awaited<ReturnType<Deps['tickers']>>, close: number): Promise<{ syms: string[]; bad: boolean }> {
  const L = q.live!, near = Object.keys(p.born ?? {}).filter(s => tick.has(s)).sort((a, b) => tick.get(b)!.q24 - tick.get(a)!.q24).slice(0, L.pool);
  const want = Array.from(new Set([...near, ...(L.gate ? [L.gate.sym] : [])])), got = new Map<string, Bars>(), load = async (s: string) => { got.set(s, await closed(d, s, '1h', L.bars, close)); };
  await pool(want, 20, load); await pool(want.filter(s => !got.has(s)), 10, load);      // 少一個幣名次就會變，漏的再抓一次
  const at = (s: string, e: Expr) => lastOf(evalExpr(e, { bars: got.get(s)!, day: k => (k === 'age' ? (close - (p.born?.[s] ?? NaN)) / HOUR : p.vals[s]?.[k] ?? NaN) }));
  if (near.filter(s => !got.has(s)).length > near.length * 0.1 || (L.gate && !got.has(L.gate.sym))) return { syms: [], bad: true };
  if (L.gate && !(at(L.gate.sym, L.gate.at) > 0)) return { syms: [], bad: false };
  return { syms: topOf(q, near.filter(s => got.has(s)), at), bad: false };
}

/** 抓資料、逐幣檢查。close = 剛收完的整點；quick = 只看 15 分 K 的規則 */
export async function scan(cfg: AlertConfig, d: Deps, p: Prep, close: number, quick = false, seen?: Seen): Promise<{ found: Alert[]; tried: number; failed: number; bad?: boolean }> {
  const rules = dueRules(cfg, close, quick), want = new Map<string, AlertRule[]>();
  if (!rules.length) return { found: [], tried: 0, failed: 0 };
  const tick = await d.tickers(), before = { ...seen?.raw };
  const picked: Record<string, string[]> = { ...p.pick };
  let bad = false;
  for (const k of Array.from(new Set(rules.flatMap(r => r.pick ?? [])))) if (cfg.pick?.[k]?.live) { const x = await pickLive(cfg.pick[k], d, p, tick, close); picked[k] = x.syms; bad ||= x.bad; }
  for (const r of rules) {
    const top = r.top ? new Set(Object.values(p.rank)[0]?.slice(0, r.top)) : null;
    for (const s of r.pick ? (picked[r.pick] ?? []).filter(x => p.vals[x]) : r.only ?? Object.keys(p.vals)) {
      const q = tick.get(s);
      if (!q || r.exclude?.includes(s) || (top && !top.has(s))) continue;
      if (r.pre && !(one(r.pre, { day: dayOf(cfg, p.vals, s), share: k => p.share[k] ?? NaN, last: q.last, q24: q.q24 }) > 0)) continue;
      want.set(s, [...(want.get(s) ?? []), r]);
    }
  }
  const res = await pool(Array.from(want), 20, async ([s, rs]) => {
    const need = new Set<Tf>(rs.flatMap(r => [r.tf, ...(r.more ?? [])])), set: Partial<Record<Tf, Bars>> = {};
    for (const tf of Array.from(need)) {
      const lim = Math.max(...rs.filter(r => r.tf === tf || r.more?.includes(tf as '1h')).map(r => (typeof r.bars === 'object' ? r.bars[tf] : r.bars) ?? 499));
      set[tf] = await closed(d, s, tf, lim, close);
    }
    const fund = rs.some(r => r.funding) ? await d.funding(s, 20) : undefined;
    return rs.map(r => checkOne(cfg, r, s, close, set, fund, p, tick.get(s)!.q24, quick ? seen : undefined)).filter((a): a is Alert => !!a);
  });
  const found = res.flatMap(x => x ?? []);
  return { found: quick && seen ? markHerd(cfg, found, close, before, seen) : found, tried: want.size, failed: res.filter(x => x === null).length, bad };
}

/** 在不吵的時段嗎（台北時間） */
export const inQuiet = (q: [number, number] | null, t: number) => {
  if (!q || q[0] === q[1]) return false;
  const h = Math.floor(t / HOUR + 8) % 24;       // 台北時間
  return q[0] < q[1] ? h >= q[0] && h < q[1] : h >= q[0] || h < q[1];
};
/** 決定哪幾張要通知。名額只算有通知的；沒通知的也留紀錄和原因 */
export function choose(cfg: AlertConfig, found: Alert[], old: Alert[], prefs: AlertPrefs, now: number): Alert[] {
  const rule = new Map(cfg.rules.map(r => [r.id, r])), sent = old.filter(a => a.sentAt != null && !a.test), out: Alert[] = [];
  const order = [...found].sort((a, b) => rule.get(a.rule)!.priority - rule.get(b.rule)!.priority || (b.score ?? b.q24) - (a.score ?? a.q24));
  for (const a of order) {
    const g = rule.get(a.rule)!.group, lim = cfg.groups[g], mine = [...sent, ...out.filter(x => x.sentAt != null)].filter(x => rule.get(x.rule)?.group === g);
    const why = prefs.off.includes(a.rule) ? '這條你關掉了'
      : cfg.needBingx && !a.bingx ? 'BingX 沒有這個合約'
      : [...sent, ...out].some(x => x.sym === a.sym && x.sentAt != null && x.state === 'open') ? '這個幣還有一張單沒結束'
      : lim && mine.filter(x => x.ts === a.ts).length >= lim.perBar ? '同一次檢查已經有更優先的單'
      : lim?.perHour && mine.filter(x => Math.floor(x.ts / HOUR) === Math.floor(a.ts / HOUR)).length >= lim.perHour ? '這個小時的名額用完了'
      : lim && mine.filter(x => Math.floor(x.ts / DAY) === Math.floor(a.ts / DAY)).length >= lim.perDay ? '今天的名額用完了'
      : lim && mine.filter(x => x.state === 'open').length >= lim.maxOpen ? '同時進行的單太多了'
      : inQuiet(prefs.quiet, a.ts) ? '在你設定的不吵時段' : null;
    out.push(why ? { ...a, muted: why } : { ...a, sentAt: now });
  }
  return out;
}

/** 用 5 分 K 往前走：先碰停損算停損，時間到用那根開盤出場。r 已扣成本 */
export function follow(a: Alert, b: Bars, cost: number): Alert {
  if (a.state !== 'open') return a;
  const s = a.side, M5 = 300_000;
  const end = (state: Alert['state'], px: number, at: number): Alert => ({ ...a, state, exitPx: px, exitAt: at, checked: at, r: rOf(a, a.ref, px, cost) });
  let seen = a.checked;
  for (let i = 0; i < b.t.length; i++) {
    if (b.t[i] < a.checked) continue;
    if (a.endAt !== null && b.t[i] >= a.endAt) return end('time', b.o[i], a.endAt);
    if (s > 0 ? b.l[i] <= a.stop : b.h[i] >= a.stop) return end('loss', b.t[i] === a.ts ? a.stop : s > 0 ? Math.min(b.o[i], a.stop) : Math.max(b.o[i], a.stop), b.t[i] + M5);
    if (s > 0 ? b.h[i] > a.tp : b.l[i] < a.tp) return end('win', a.tp, b.t[i] + M5);
    seen = b.t[i] + M5;
  }
  return { ...a, checked: seen };
}

/** 從實際進場價算：停損不動，停利照同樣的倍數重算 */
export const tpFrom = (a: Pick<Alert, 'stop' | 'rr'>, entry: number) => entry + a.rr * (entry - a.stop);
/** 使用者自己記的那筆，用同一套走法往前追。進場那根 5 分 K 看不出先後，從下一根開始算 */
export function followMine(a: Alert, b: Bars, cost: number): Alert {
  const m = a.mine;
  if (!m || m.state !== 'open') return a;
  const n = follow({ ...a, state: 'open', ref: m.px, tp: tpFrom(a, m.px), ts: -1, checked: m.checked }, b, cost);
  return { ...a, mine: { ...m, checked: n.checked, state: n.state, exitPx: n.exitPx, exitAt: n.exitAt, r: n.r } };
}
/** 這筆扣掉成本後是幾倍停損 */
export const rOf = (a: Pick<Alert, 'side' | 'stop'>, entry: number, exit: number, cost: number) => (a.side * (exit / entry - 1) - cost * (1 + exit / entry)) / Math.abs(1 - a.stop / entry);

/** 同一次超過 3 張就合成一則，免得手機連響十幾聲 */
export function pushBatch(list: Alert[]): { title: string; body: string; tag: string; url: string }[] {
  if (list.length <= 3) return list.map(pushText);
  const names = (s: 1 | -1) => list.filter(a => a.side === s).map(a => a.sym.replace(/USDT$/, '')), L = names(1), S = names(-1);
  const show = (x: string[]) => (x.length > 6 ? `${x.slice(0, 6).join('、')} 等` : x.join('、'));
  return [{ title: `有 ${list.length} 張新的推薦單`, body: [L.length ? `做多 ${L.length} 張：${show(L)}` : '', S.length ? `做空 ${S.length} 張：${show(S)}` : '', (['short', 'long'] as const).map(k => [k, list.filter(a => a.hold?.kind === k).length] as const).filter(x => x[1]).map(([k, n]) => `${KIND[k]} ${n} 張`).join('、'), Array.from(new Set(list.flatMap(a => a.tag ?? []))).map(t => `${t} ${list.filter(a => a.tag === t).length} 張`).join('、')].filter(Boolean).join('\n') + '\n同方向的會一起賺賠，每張下小一點。', tag: `alerts-${list[0].ts}`, url: '/alerts' }];
}
/** 推播的字 */
export function pushText(a: Alert): { title: string; body: string; tag: string; url: string } {
  const hm = (t: number) => { const d = new Date(t + 8 * HOUR); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  return {
    title: `${a.test ? '【測試】' : ''}${a.side > 0 ? '做多' : '做空'} ${a.sym.replace(/USDT$/, '')}${a.hold && !a.name.startsWith(KIND[a.hold.kind]) ? `　${KIND[a.hold.kind]}` : ''}　${a.name}${a.tag ? `（${a.tag}）` : ''}`,
    body: `進場 ${px(a.ref)}｜停損 ${px(a.stop)}｜停利 ${px(a.tp)}\n${a.side > 0 ? '漲過' : '跌破'} ${px(a.chase)} 就不要追，${hm(a.validUntil)} 前有效${a.hold ? `\n${KIND[a.hold.kind]}，${holdText(a.hold)}` : ''}${a.odds ? `\n回測勝率 ${Math.round(a.odds.win)}%，賺平均 +${a.odds.avgWin.toFixed(1)}R、賠 −${Math.abs(a.odds.avgLoss).toFixed(1)}R` : ''}`,
    tag: `alert-${a.id}`, url: `/alerts/${a.id}`,
  };
}
