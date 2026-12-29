// 推薦單：檢查停了要講、每天報平安、總風險。每 5 分鐘來一次的排程整段照著走。
import { describe, expect, it } from 'vitest';
import { health, quickHealth, watch } from '@/lib/alerts/health';
import { fu, level, mineRisk, openCount, perTrade } from '@/lib/alerts/risk';
import { badConfig, readPrefs, savePrefs, type Store } from '@/lib/alerts/store';
import type { Alert, AlertStatus } from '@/lib/alerts/types';

const HOUR = 3_600_000, M = 60_000, T0 = Date.UTC(2026, 5, 1, 0);   // 台北 08:00
const mem = (): Store & { m: Map<string, unknown> } => { const m = new Map<string, unknown>(); return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: unknown, o?: { nx?: boolean }) => { if (o?.nx && m.has(k)) return null; m.set(k, v); return 'OK'; }, del: async (k: string) => (m.delete(k) ? 1 : 0) } as never; };
type Msg = { at: number; title: string; body: string; tag: string };
/** 從 T0 走 n 小時：ok(h) 決定這個整點掃不掃得成；alive(t) 決定排程有沒有來 */
async function run(n: number, ok: (h: number) => boolean, o: { alive?: (h: number) => boolean; prefs?: object; push?: (at: number) => boolean; first?: number } = {}) {
  const r = mem(), out: Msg[] = []; if (o.prefs) await savePrefs(r, o.prefs);
  let st: AlertStatus = { lastScan: o.first ?? T0 - HOUR + 30_000, lastPrep: 0, coins: 1 } as AlertStatus;
  for (let t = T0; t < T0 + n * HOUR; t += 5 * M) {
    const h = Math.floor((t - T0) / HOUR), close = T0 + h * HOUR; if (o.alive && !o.alive(h)) continue;
    if (t === close) st = ok(h) ? { ...st, lastScan: t, error: undefined, done: [...(st.done ?? []), close].slice(-48) } : { ...st, error: '斷線', errorAt: t };
    await r.set('alerts:status', st); r.m.delete('alerts:watch:lock');
    await watch(r, t + 20_000, async p => { if (o.push && !o.push(t)) return false; out.push({ at: (t - T0) / HOUR, ...p }); return true; });
  }
  return out;
}
describe('檢查停了、恢復、報平安', () => {
  it('一切正常：每天 9 點一則平安，沒有別的', async () => {
    const m = await run(72, () => true); expect(m.map(x => x.at)).toEqual([1, 25, 49]); expect(m.every(x => x.tag === 'alerts-daily' && x.title.startsWith('平安'))).toBe(true); expect(m[1].body).toContain('過去一天整點檢查 24 次，成功 24 次。');
  });
  it('抓行情一直失敗：20 分後講一次，恢復講一次，講漏了哪幾次', async () => {
    const m = (await run(20, h => h < 5 || h > 7)).filter(x => x.tag === 'alerts-health'); expect(m).toHaveLength(2);
    expect(m[0].at).toBeCloseTo(5 + 20 / 60, 5); expect(m[0].title).toContain('停了'); expect(m[0].body).toContain('12:00'); expect(m[0].body).toContain('抓行情一直失敗'); expect(m[1].at).toBeCloseTo(8, 0); expect(m[1].body).toContain('漏檢 13:00、14:00、15:00');
  });
  it('排程整個沒來、別條路來看：說排程沒有來', async () => {
    const r = mem(), out: string[] = []; await r.set('alerts:status', { lastScan: T0 + 20_000, done: [T0] }); const w = (t: number) => { r.m.delete('alerts:watch:lock'); return watch(r, t, async p => { out.push(p.body); return true; }); };
    await savePrefs(r, { daily: null }); expect((await w(T0 + HOUR + 19 * M)).told).toBeNull(); expect((await w(T0 + HOUR + 21 * M)).told).toBe('down'); expect((await w(T0 + 3 * HOUR)).told).toBeNull(); expect(out).toHaveLength(1); expect(out[0]).toContain('排程沒有來');
  });
  it('漏一次：不到 20 分就補上不吵；真的漏掉寫進平安', async () => {
    expect((await run(12, h => h !== 5)).filter(x => x.tag === 'alerts-health')).toHaveLength(2);
    const d = (await run(30, h => h !== 5, { prefs: { quiet: null } })).filter(x => x.tag === 'alerts-daily').at(-1)!; expect(d.body).toContain('檢查 24 次，成功 23 次，漏了 13:00');
  });
  it('不吵的時段先不講，過了才講；期間就恢復了就不講', async () => {
    const m = await run(24, h => h < 13 || h > 18, { prefs: { quiet: [22, 8], daily: null } }); expect(m).toHaveLength(1); expect(m[0].title).toContain('停了'); expect(m[0].at).toBeLessThan(14);   // 停在 21:20，恢復在半夜
    const n = await run(26, h => h < 15 || h > 18, { prefs: { quiet: [22, 8], daily: null } }); expect(n).toHaveLength(0);
    const q = await run(28, h => h < 15, { prefs: { quiet: [22, 8], daily: null } }); expect(q).toHaveLength(1); expect(q[0].at).toBeCloseTo(24, 1);
    const p = await run(30, () => true, { prefs: { quiet: [0, 11], daily: 9 } }); expect(p.map(x => x.at)).toEqual([3, 27]);
  });
  it('手機沒收到就下次再試，收到才算講過；關掉通知就都不講', async () => {
    const m = await run(6, () => true, { push: t => t >= T0 + 1.5 * HOUR }); expect(m.map(x => x.at)).toEqual([1.5]);
    expect(await run(30, h => h < 3, { prefs: { push: false } })).toHaveLength(0); expect((await run(30, () => true, { prefs: { daily: null } }))).toHaveLength(0);
  });
  it('兩條路同時來只講一次；還沒開始記錄就不算停', async () => {
    const r = mem(); await r.set('alerts:status', { lastScan: T0, done: [T0] }); let n = 0; const push = async () => { n++; return true; };
    await Promise.all([watch(r, T0 + 5 * HOUR, push), watch(r, T0 + 5 * HOUR, push)]); expect(n).toBe(1);
    expect(health(null, T0).state).toBe('new'); expect((await watch(mem(), T0 + 5 * HOUR, push)).told).toBeNull(); expect(n).toBe(1);
  });
});
describe('每 15 分鐘那一輪', () => {
  const Q = 15 * M, q = (o: object = {}) => ({ last: T0 + 24 * HOUR, since: T0 - 48 * HOUR, miss: [] as number[], lag: [40, 30, 300], ...o });
  it('一天 96 次；漏一次不算停，連兩次才算', () => {
    const now = T0 + 24 * HOUR + 21 * M; expect(quickHealth(q(), now)).toMatchObject({ state: 'ok', ok: 96, total: 96, lag: 40 }); expect(quickHealth(q({ miss: [T0 + 20 * HOUR, T0 - 30 * HOUR] }), now)).toMatchObject({ ok: 95, total: 96 });
    expect(quickHealth(q(), now + Q)!.state).toBe('ok'); expect(quickHealth(q(), now + 2 * Q)).toMatchObject({ state: 'down', ok: 94 }); expect(quickHealth(null, now)).toBeNull();
  });
  it('只有這一輪壞：另外講一次、恢復講一次；整個停掉不會兩種都講', async () => {
    const r = mem(), out: string[] = []; await savePrefs(r, { daily: null }); const w = async (h: number, last: number) => { await r.set('alerts:status', { lastScan: T0 + h * HOUR, done: Array.from({ length: h + 1 }, (_, i) => T0 + i * HOUR) }); await r.set('alerts:status:quick', q({ last })); r.m.delete('alerts:watch:lock'); return (await watch(r, T0 + h * HOUR + 25 * M, async p => { out.push(p.title); return true; })).told; };
    expect(await w(5, T0 + 5 * HOUR)).toBeNull(); expect(await w(6, T0 + 5 * HOUR)).toBe('quick-down'); expect(await w(7, T0 + 5 * HOUR)).toBeNull(); expect(await w(8, T0 + 8 * HOUR)).toBe('quick-up'); expect(await w(9, T0 + 9 * HOUR)).toBeNull(); expect(out).toHaveLength(2);
    await r.set('alerts:status', { lastScan: T0 + 9 * HOUR, done: [T0 + 9 * HOUR] }); r.m.delete('alerts:watch:lock'); expect((await watch(r, T0 + 12 * HOUR, async p => { out.push(p.title); return true; })).told).toBe('down'); r.m.delete('alerts:watch:lock'); expect((await watch(r, T0 + 12 * HOUR + 5 * M, async p => { out.push(p.title); return true; })).told).toBeNull();
  });
});
const A = (o: Partial<Alert>): Alert => ({ id: 'x', side: -1, state: 'open', ...o } as Alert), mine = (u?: number) => ({ px: 1, at: 1, checked: 1, state: 'open' as const, u });
describe('總風險', () => {
  const p = { capital: 1000, per: null, maxPct: 4 };
  it('只算有進場、還沒結束的；沒填金額的另外數；測試單和這張自己不算', () => {
    const l = [A({ id: 'a', mine: mine(10) }), A({ id: 'b', mine: mine(35) }), A({ id: 'c', mine: mine() }), A({ id: 'd', mine: { ...mine(99), state: 'win' } }), A({ id: 'e' }), A({ id: 'f', test: true, mine: mine(9) }), A({ id: 'g', side: 1, muted: '關掉' })];
    expect(mineRisk(l)).toEqual({ n: 3, u: 45, unknown: 1 }); expect(mineRisk(l, 'b')).toEqual({ n: 2, u: 10, unknown: 1 }); expect(openCount(l)).toEqual({ n: 5, long: 0, short: 5 });
  });
  it('超過上限才提醒，剛好不算；算得出每張最多多少', () => {
    expect(level(45, 3, p)).toMatchObject({ pct: 4.5, limit: 40, over: true }); expect(level(45, 3, p).each).toBeCloseTo(40 / 3); expect(level(40, 2, p).over).toBe(false); expect(level(45, 3, { ...p, capital: null })).toMatchObject({ pct: null, over: false, each: null });
    expect(perTrade(p, 8)).toBe(5); expect(perTrade(p)).toBeNull(); expect(perTrade({ ...p, capital: null }, 8)).toBeNull(); expect([fu(1.234), fu(12.34), fu(1234.5)]).toEqual(['1.23', '12.3', '1235']);
  });
  it('設定：舊的沒有這幾項就用預設；亂填不收；只改一項不動別項', async () => {
    const r = mem(); await r.set('alerts:prefs', { push: true, off: ['x'], quiet: [1, 7], results: false }); expect(await readPrefs(r)).toMatchObject({ off: ['x'], quiet: [1, 7], results: false, daily: 9, risk: { capital: null, maxPct: 5 } });
    await savePrefs(r, { risk: { capital: 500, per: 2, maxPct: 6 } }); await savePrefs(r, { daily: 25, risk: { capital: -1, maxPct: 900 } } as never); await savePrefs(r, { daily: null }); expect(await readPrefs(r)).toMatchObject({ off: ['x'], daily: null, risk: { capital: 500, per: 2, maxPct: 6 } });
    expect(badConfig({ v: 1, rules: [], prep: {}, groups: {}, share: {}, cost: 0, risk: { many: 0 } })).toContain('總風險');
  });
});
