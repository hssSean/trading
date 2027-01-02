// 推薦單：用編出來的規則和 K 線測（真的規則不在這個 repo）。
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { evalExpr, resample, linkTf } from '@/lib/alerts/expr';
import { herdCount, pickOf, pickLive, dueRules, DAY, HOUR, choose, follow, followMine, pushBatch, pushText, scan, buildPrep, tpFrom, type Deps } from '@/lib/alerts/scan';
import { badConfig, readQuick, runQuick, readChart, readList, readPrefs, readStatus, runAlerts, saveConfig, savePrefs, sendTest, setMine, type Store } from '@/lib/alerts/store';
import { canEnter, fp, plan, tally } from '@/lib/alerts/view';
import { DEFAULT_PREFS, type Alert, type AlertConfig, type Bars } from '@/lib/alerts/types';

const T0 = Date.UTC(2026, 0, 1), NOW0 = T0 + 40 * DAY;           // 整點
const mk = (n: number, end: number, step: number, close: (i: number) => number): Bars => {
  const t = Array.from({ length: n }, (_, i) => end - (n - i) * step), c = t.map((_, i) => close(i));
  return { t, c, o: c.map((x, i) => c[i - 1] ?? x), h: c.map((x, i) => Math.max(x, c[i - 1] ?? x) * 1.001), l: c.map((x, i) => Math.min(x, c[i - 1] ?? x) * 0.999), qv: c.map(() => 1e6) };
};
const cfg = (o: Partial<AlertConfig> = {}): AlertConfig => ({
  v: 1, version: 't', prep: { c1: ['c'], q30: ['sma', ['qv'], 3] } as never, share: { up: { top: 5, by: 'q30', at: ['gt', ['day', 'c1'], 0] } } as never,
  groups: { g: { perBar: 1, perDay: 2, maxOpen: 5 } }, cost: 0.001, needBingx: true, notes: [],
  rules: [{ id: 'toy', name: '範例', short: '範例', tf: '1h', side: -1, more: ['4h'], pre: ['ge', ['q24'], 1] as never, when: ['lt', ['c'], ['lag', ['min', ['l'], 10], 1]] as never,
    cooldown: 24, stop: ['max', ['h'], 3] as never, minStop: 0.02, maxStop: 0.2, rr: 2, holdH: 48, validMin: 120, chaseR: 0.5, group: 'g', priority: 1, vars: { 低: { at: ['l'] as never, fmt: 'px' } },
    why: ['跌破 {低}'], lines: [{ label: '線', at: ['lag', ['min', ['l'], 10], 1] as never, kind: 'level' }], chartBars: 30 }], ...o });
const drop = (i: number) => (i < 199 ? 100 + (i % 3) * 0.1 : 95);   // 最後一根跌破
function feed(syms: Record<string, (i: number) => number>, now: () => number, o: Partial<Deps> = {}): Deps {
  return {
    symbols: async () => Object.keys(syms), tickers: async () => new Map(Object.keys(syms).map((s, i) => [s, { last: 95, q24: 1e7 - i }])),
    bars: async (s, tf, _n, from) => { const st = { '15m': HOUR / 4, '1h': HOUR, '4h': 4 * HOUR, '12h': 12 * HOUR, '1d': DAY, '5m': 300_000 }[tf]!, end = Math.floor(now() / st) * st; return tf === '5m' ? mk(Math.max(0, (end - from!) / st), end, st, () => 95) : mk(200, end, st, tf === '1h' ? syms[s] ?? drop : () => 100); },
    funding: async () => ({ t: [], r: [] }), bingx: async () => null, ...o };
}
function mem(): Store & { m: Map<string, unknown> } {
  const m = new Map<string, unknown>();
  return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: unknown, o?: { nx?: boolean }) => { if (o?.nx && m.has(k)) return null; m.set(k, v); return 'OK'; }, del: async (k: string) => (m.delete(k) ? 1 : 0) } as never;
}
const A = (o: Partial<Alert> = {}): Alert => ({ id: 'x', rule: 'toy', name: '範例', sym: 'AAAUSDT', side: -1, tf: '1h', ts: NOW0, sentAt: NOW0, ref: 100, stop: 105, tp: 90, rr: 2, chase: 97.5, giveUp: 102.5, validUntil: NOW0 + 2 * HOUR, endAt: NOW0 + 48 * HOUR, q24: 1, bingx: true, why: [], chart: { tf: '1h', bars: [], lines: [] }, state: 'open', checked: NOW0, ...o });
const five = (from: number, px: [number, number, number][]): Bars => ({ t: px.map((_, i) => from + i * 300_000), o: px.map(p => p[0]), h: px.map(p => p[1]), l: px.map(p => p[2]), c: px.map(p => p[0]), qv: px.map(() => 1) });

describe('算式', () => {
  const b = mk(48, T0 + 2 * DAY, HOUR, i => 100 + i);
  it('最高、最低、位移、前一根都不偷看後面', () => {
    const v = evalExpr(['lag', ['max', ['c'], 3], 1] as never, { bars: b }); expect(v[10]).toBe(109); expect(Number.isNaN(v[0])).toBe(true);
  });
  it('大週期只用已經收完的那根', () => {
    const d = resample(b, '1h', '4h'), l = linkTf(b, '4h', d, '1h', {}); expect(d.t.length).toBe(12);
    for (let i = 3; i < 48; i++) expect(d.t[l.idx(i)] + 4 * HOUR).toBeLessThanOrEqual(b.t[i] + HOUR);
  });
});

describe('掃描', () => {
  it('整點不是 4 小時收盤時，也抓得到 4 小時線', async () => {
    for (const h of [0, 1, 2, 3]) { const close = NOW0 + h * HOUR, now = () => close + 60_000, d = feed({ AAAUSDT: drop }, now), c = cfg(); const r = await scan(c, d, await buildPrep(c, d, now()), close); expect(r.failed, String(h)).toBe(0); expect(r.found).toHaveLength(1); }
  });
  it('價位：停損在上面、停利是停損的 2 倍、不追在半路', async () => {
    const d = feed({ AAAUSDT: drop }, () => NOW0 + 60_000), c = cfg(), a = (await scan(c, d, await buildPrep(c, d, NOW0 + 60_000), NOW0)).found[0], R = a.stop - a.ref;
    expect(R).toBeGreaterThan(0); expect(a.ref - a.tp).toBeCloseTo(2 * R); expect(a.ref - a.chase).toBeCloseTo(R / 2); expect(a.why[0]).toMatch(/^跌破 \d/); expect(a.chart.bars).toHaveLength(30);
    const p = pushText(a); expect(p.url).toBe(`/alerts/${a.id}`); expect(p.title).toContain('做空 AAA'); expect(p.body).toContain('停損');
  });
  it('名額：同一小時只通知最優先的，其他留下原因；關掉、沒有合約、不吵時段都不通知', () => {
    const c = cfg(), f = [A({ id: '1', sym: 'A', q24: 5 }), A({ id: '2', sym: 'B', q24: 9 })], off = (o: object) => choose(c, [f[0]], [], { ...DEFAULT_PREFS, ...o }, NOW0)[0].muted;
    const r = choose(c, f, [], DEFAULT_PREFS, NOW0); expect(r.map(x => [x.sym, !!x.muted])).toEqual([['B', false], ['A', true]]);
    expect(off({ off: ['toy'] })).toContain('關掉'); expect(off({ quiet: [7, 9] })).toContain('不吵'); expect(off({ quiet: [23, 7] })).toBeUndefined();   // NOW0 是台北 8 點
    expect(choose(c, [A({ bingx: false })], [], DEFAULT_PREFS, NOW0)[0].muted).toContain('BingX');
    expect(choose(c, [A({ id: 'n', ts: NOW0 + HOUR })], [A()], DEFAULT_PREFS, NOW0)[0].muted).toContain('沒結束');
  });
});

describe('大盤條件、先後、合併通知', () => {
  it('gate 不成立就沒有單；分母只算有值的幣', async () => {
    const now = () => NOW0 + 60_000, d = feed({ AAAUSDT: drop, BBBUSDT: drop }, now), n = async (g: unknown) => { const c = cfg(); c.rules[0].gate = g as never; return (await scan(c, d, await buildPrep(c, d, now()), NOW0)).found.length; };
    expect(await n(['gt', ['share', 'up'], 0.5])).toBe(2); expect(await n(['lt', ['share', 'up'], 0.5])).toBe(0);
    const c = cfg({ share: { up: { top: 5, by: 'q30', at: ['gt', ['day', 'c1'], 0], of: ['gt', ['day', 'none'], 0] } } as never }); expect(Number.isNaN((await buildPrep(c, d, now())).share.up)).toBe(true);
  });
  it('不看的合約不抓；幾乎不動的（像穩定幣）不看', async () => {
    const now = () => NOW0 + 60_000, asked: string[] = [], base = feed({ AAAUSDT: drop, BBBUSDT: drop }, now), d = { ...base, bars: (async (s, ...r) => { asked.push(s); return base.bars(s, ...r); }) as Deps['bars'] };
    expect(Object.keys((await buildPrep(cfg({ skip: ['AAAUSDT'] }), d, now())).vals)).toEqual(['BBBUSDT']); expect(asked).not.toContain('AAAUSDT');
    expect(Object.keys((await buildPrep(cfg({ universe: ['gt', ['day', 'c1'], 1e9] as never }), d, now())).vals)).toEqual([]);
  });
  it('有分數就照分數，不看成交額', () => { expect(choose(cfg(), [A({ id: '1', sym: 'A', q24: 9, score: 1 }), A({ id: '2', sym: 'B', q24: 1, score: 2 })], [], DEFAULT_PREFS, NOW0).filter(a => !a.muted).map(a => a.sym)).toEqual(['B']); });
  it('3 張以內各一則，超過就合成一則', () => {
    const l = (k: number) => Array.from({ length: k }, (_, i) => A({ id: `${i}`, sym: `C${i}USDT`, side: i ? -1 : 1 })); expect(pushBatch([])).toHaveLength(0); expect(pushBatch(l(3))).toHaveLength(3);
    const m = pushBatch(l(9)); expect(m).toHaveLength(1); expect(m[0]).toMatchObject({ title: '有 9 張新的推薦單', url: '/alerts' }); expect(m[0].body).toContain('做多 1 張：C0'); expect(m[0].body).toContain('等');
  });
});

describe('往後追', () => {
  it('同一根碰到兩邊算停損；停利；時間到', () => {
    expect(follow(A(), five(NOW0, [[100, 106, 89]]), 0).r).toBeCloseTo(-1);
    expect(follow(A(), five(NOW0, [[100, 101, 99], [95, 96, 89]]), 0).r).toBeCloseTo(2);
    const e = follow(A({ endAt: NOW0 + 600_000 }), five(NOW0, [[100, 101, 99], [100, 101, 99], [97.5, 98, 97]]), 0); expect(e.state).toBe('time'); expect(e.r).toBeCloseTo(0.5);
    expect(follow(A(), five(NOW0, [[100, 101, 99]]), 0)).toMatchObject({ state: 'open', checked: NOW0 + 300_000 });
  });
  it('自己記的單：停利照自己的進場價重算，跟原本的單分開結束', () => {
    const a = A({ mine: { px: 98, at: NOW0, checked: NOW0, state: 'open' } }); expect(tpFrom(a, 98)).toBe(84);
    const b = five(NOW0, [[98, 98, 89]]), n = followMine(follow(a, b, 0), b, 0); expect(n.state).toBe('win'); expect(n.mine!.state).toBe('open');
    expect(followMine(n, five(NOW0 + 300_000, [[89, 89, 83]]), 0).mine).toMatchObject({ state: 'win', exitPx: 84 });
  });
});

describe('存取和通知', () => {
  const setup = async (o: Partial<Deps> = {}) => { const r = mem(); let now = NOW0 + 60_000; const sent: { title: string; body: string }[] = []; await saveConfig(r, cfg()); const d = feed({ AAAUSDT: drop, BBBUSDT: drop }, () => now, o); return { r, sent, d, at: (t: number) => { now = t; }, run: () => runAlerts(r, d, now, async p => { sent.push(p); }) }; };
  it('一個整點只通知一次，單子和圖都存起來', async () => {
    const s = await setup(); await s.run(); await s.run(); expect(s.sent).toHaveLength(1);
    const l = await readList(s.r); expect(l).toHaveLength(2); expect(l.filter(a => a.sentAt)).toHaveLength(1); expect((await readChart(s.r, l[0].id))!.bars).toHaveLength(30); expect(await readStatus(s.r)).toMatchObject({ lastScan: NOW0 + 60_000, done: [NOW0] });
  });
  it('抓不到行情就記錯誤、下一分鐘再試；過 40 分鐘就等下一個整點', async () => {
    let bad = true; const s = await setup({ tickers: async () => { if (bad) throw new Error('斷線'); return new Map([['AAAUSDT', { last: 95, q24: 9 }]]); } });
    await expect(s.run()).rejects.toThrow('斷線'); expect((await readStatus(s.r))!.error).toContain('斷線'); expect(s.r.m.has('alerts:lock')).toBe(false);
    bad = false; s.at(NOW0 + 120_000); await s.run(); expect(s.sent).toHaveLength(1); expect((await readStatus(s.r))!.error).toBeUndefined();
    s.at(NOW0 + HOUR + 41 * 60_000); expect(await s.run()).toBeNull();
  });
  it('勝率：跟賺賠大小一起進單子和通知；壞值不收；沒有就不寫', async () => {
    const c = cfg(); c.rules[0].odds = { win: 41.6, avgWin: 1.26, avgLoss: -0.81 }; expect(badConfig(c)).toBeNull();
    const d = feed({ AAAUSDT: drop }, () => NOW0 + 60_000), a = (await scan(c, d, await buildPrep(c, d, NOW0 + 60_000), NOW0)).found[0]; expect(a.odds).toEqual(c.rules[0].odds);
    expect(pushText(a).body).toContain('回測勝率 42%，賺平均 +1.3R、賠 −0.8R'); expect(pushText(A()).body).not.toContain('勝率');
    c.rules[0].odds = { win: 0.4, avgWin: 1, avgLoss: 1 }; expect(badConfig(c)).toContain('勝率');
  });
  it('短線長線：進單子和通知；抱滿的寫法；合成一則時分開數；沒標就不寫；亂填不收', async () => {
    const c = cfg(); c.rules[0].hold = { kind: 'long', typ: 20 }; expect(badConfig(c)).toBeNull(); const d = feed({ AAAUSDT: drop }, () => NOW0 + 60_000), a = (await scan(c, d, await buildPrep(c, d, NOW0 + 60_000), NOW0)).found[0]; expect(a.hold).toEqual({ kind: 'long', typ: 20, max: 48 });
    expect(pushText(a).title).toBe('做空 AAA　長線　範例'); expect(pushText(a).body).toContain('\n長線，通常抱約 20 小時，最久 48 小時'); expect(pushText(A({ hold: { kind: 'short', typ: 6, max: 6 } })).body).toContain('短線，多半抱滿 6 小時'); expect(pushText(A()).title).toBe('做空 AAA　範例'); expect(pushText(A()).body).not.toMatch(/短線|長線/);
    const s = { kind: 'short', typ: 3, max: 8 } as const, l = { kind: 'long', typ: 20, max: 48 } as const; expect(pushBatch([A({ hold: s }), A({ hold: l }), A({ hold: l }), A({ hold: l })])[0].body).toContain('短線 1 張、長線 3 張'); expect(pushBatch([A(), A(), A(), A()])[0].body).not.toMatch(/短線|長線/);
    c.rules[0].hold = { kind: 'long', typ: 99 }; expect(badConfig(c)).toContain('短線長線');
  });
  it('通知沒送到手機會留下紀錄，送到就清掉', async () => {
    const s = await setup(); await runAlerts(s.r, s.d, NOW0 + 60_000, async () => false); expect((await readStatus(s.r))!.pushFail).toBe(NOW0 + 60_000);
    const t = await setup(); await t.r.set('alerts:status', { lastScan: 1, lastPrep: 1, coins: 1, pushFail: 5 }); await runAlerts(t.r, t.d, NOW0 + 60_000, async () => true); expect((await readStatus(t.r))!.pushFail).toBeUndefined();
  });
  it('關掉通知：不推，但單子照樣留著', async () => { const s = await setup(); await savePrefs(s.r, { push: false }); await s.run(); expect(s.sent).toHaveLength(0); expect(await readList(s.r)).toHaveLength(2); });
  it('推播失敗不會讓單子不見，也不會重推', async () => {
    const s = await setup(); await expect(runAlerts(s.r, s.d, NOW0 + 60_000, async () => { throw new Error('推播壞了'); })).rejects.toThrow(); expect(await readList(s.r)).toHaveLength(2); s.at(NOW0 + 120_000); await s.run(); expect(s.sent).toHaveLength(0);
  });
  it('有幣一直抓不到：先重試，10 分鐘後照抓得到的做', async () => {
    const s = await setup(), old = s.d.bars; s.d.bars = async (sym, tf, n, f) => { if (sym === 'BBBUSDT' && tf === '1h') throw new Error('停牌'); return old(sym, tf, n, f); };
    await expect(s.run()).rejects.toThrow('抓不到'); s.at(NOW0 + 11 * 60_000); await s.run(); expect(s.sent).toHaveLength(1);
  });
  it('沒有設定就什麼都不做', async () => { const r = mem(); expect(await runAlerts(r, feed({}, () => NOW0), NOW0 + 1, async () => { throw new Error('不該推'); })).toBeNull(); });
  it('記進場：超過停損不收；自己出場算得出 R；拿掉', async () => {
    const s = await setup(); await s.run(); const a = (await readList(s.r))[0];
    expect((await setMine(s.r, a.id, a.stop * 1.01, NOW0)).reason).toContain('停損'); expect((await setMine(s.r, '沒有', 1, NOW0)).a).toBeUndefined();
    await setMine(s.r, a.id, a.ref, NOW0); const m = (await setMine(s.r, a.id, a.ref, NOW0 + HOUR, a.ref - (a.stop - a.ref))).a!.mine!; expect(m.state).toBe('manual'); expect(m.r!).toBeGreaterThan(0.9); expect(m.r!).toBeLessThan(1); expect(m.at).toBe(NOW0);
    await setMine(s.r, a.id, null, NOW0); await setMine(s.r, a.id, a.ref, NOW0, undefined, 7); await setMine(s.r, a.id, a.ref, NOW0 + 1); expect((await readList(s.r))[0].mine).toMatchObject({ u: 7, at: NOW0 }); await setMine(s.r, a.id, a.ref, NOW0 + 1, undefined, 8); s.at(NOW0 + 2 * HOUR + 60_000); await s.run(); expect((await readList(s.r)).find(x => x.id === a.id)!.mine!.u).toBe(8);
    await setMine(s.r, a.id, null, NOW0); expect((await readList(s.r))[0].mine).toBeUndefined();
  });
  it('設定亂填不收，壞值不蓋掉原本的', async () => {
    const r = mem(); expect(badConfig({})).toBeTruthy(); expect(badConfig(cfg())).toBeNull(); const c = cfg(); c.rules[0].rr = 1; expect((await saveConfig(r, c)).ok).toBe(false); expect((await saveConfig(r, cfg({ test: true }))).ok).toBe(false); expect(r.m.size).toBe(0);
    await savePrefs(r, { quiet: [1, 7] }); await savePrefs(r, { quiet: [1, 99] as never, push: 'x' as never }); expect(await readPrefs(r)).toMatchObject({ quiet: [1, 7], push: true });
  });
  it('測試單標測試，不進成績，也不擋真的單', async () => {
    const s = await setup(), a = await sendTest(s.r, s.d, NOW0, async p => { s.sent.push(p); }); expect(s.sent[0].title).toContain('測試'); expect(a.test).toBe(true); expect(a.stop).toBeGreaterThan(a.ref); await s.run(); expect((await readList(s.r)).filter(x => x.sentAt && !x.test)).toHaveLength(1);
  });
  it('測試單過了有效時間就從清單拿掉，真的單都留著，也不推通知', async () => {
    const s = await setup(), a = await sendTest(s.r, s.d, NOW0, async () => {}); await s.run();
    const real = (await readList(s.r)).filter(x => !x.test).map(x => x.id), n = s.sent.length; expect(real.length).toBeGreaterThan(0); expect((await readList(s.r)).some(x => x.test)).toBe(true);
    s.at(Math.ceil(a.validUntil / 3_600_000) * 3_600_000 + 60_000); await s.run();
    const after = await readList(s.r); expect(after.some(x => x.test)).toBe(false); expect(after.map(x => x.id)).toEqual(expect.arrayContaining(real)); expect(s.sent.some(x => x.title.includes('測試'))).toBe(false); expect(s.sent.length).toBeGreaterThanOrEqual(n);
  });
});

describe('每天先排名再挑的規則', () => {
  const q = { min: ['ge', ['day', 'q'], 10] as never, by: ['day', 'q'] as never, top: 3, least: 2, order: ['day', 'r'] as never, n: 2 };
  const all = { A: { q: 50, r: 3 }, B: { q: 40, r: -1 }, C: { q: 30, r: 2 }, D: { q: 20, r: -9 }, E: { q: 5, r: -99 }, F: { q: 99 } } as never;
  it('先看門檻和名次，再照順序取；算不出來的不佔名次；不夠多就不挑', () => {
    expect(pickOf(q, all)).toEqual(['B', 'C']); expect(pickOf({ ...q, top: 4 }, all)).toEqual(['D', 'B']); expect(pickOf({ ...q, least: 4 }, all)).toEqual([]);
  });
  const pc = () => { const c = cfg({ prep: { c1: ['c'], r: ['div', ['c'], ['lag', ['c'], 1]], q30: ['sma', ['qv'], 3] } as never, pick: { low: { min: 1, by: ['day', 'q30'] as never, top: 9, least: 2, order: ['day', 'r'] as never, n: 1 } } }); c.rules[0] = { ...c.rules[0], pick: 'low', hours: [8], when: 1 as never, cooldown: 1 }; return c; };
  const day = (asked: Record<string, number>, lose = 0): Partial<Deps> => ({ bars: async (s, tf, _n, from) => { if (tf === '1d') { asked[s] = (asked[s] ?? 0) + 1; if (s === 'BBBUSDT' && asked[s] <= lose) throw new Error('斷線'); }
    const st = { '15m': HOUR / 4, '1h': HOUR, '4h': 4 * HOUR, '12h': 12 * HOUR, '1d': DAY, '5m': 300_000 }[tf]!, end = Math.floor((NOW0 + 60_000) / st) * st; return mk(tf === '5m' ? Math.max(0, (end - from!) / st) : 200, end, st, i => (tf === '1d' && i === 199 ? { AAAUSDT: 99, BBBUSDT: 90, CCCUSDT: 101 }[s]! : 100)); } });
  it('只有指定的時間看，只看挑到的幣；漏抓的日線會再抓一次', async () => {
    const asked = {}, d = feed({ AAAUSDT: drop, BBBUSDT: drop, CCCUSDT: drop }, () => NOW0 + 60_000, day(asked, 1)), c = pc(), p = await buildPrep(c, d, NOW0 + 60_000);
    expect(p.pick).toEqual({ low: ['BBBUSDT'] }); expect(p.miss).toBe(0); expect(asked).toEqual({ AAAUSDT: 1, BBBUSDT: 2, CCCUSDT: 1 });
    const r = await scan(c, d, p, NOW0); expect(r.found.map(a => a.sym)).toEqual(['BBBUSDT']); expect(r.tried).toBe(1);
    expect(dueRules(c, NOW0)).toHaveLength(1); for (let h = 1; h < 24; h++) expect(dueRules(c, NOW0 + h * HOUR)).toHaveLength(0);
  });
  it('名次要跟全部的幣比，universe 不要的幣照樣佔名次但不出單', async () => {
    const d = feed({ AAAUSDT: drop, BBBUSDT: drop, CCCUSDT: drop }, () => NOW0 + 60_000, day({})), c = { ...pc(), universe: ['gt', ['day', 'c1'], 95] as never }, p = await buildPrep(c, d, NOW0 + 60_000);
    expect(p.pick!.low).toEqual(['BBBUSDT']); expect((await scan(c, d, p, NOW0)).found).toHaveLength(0);
  });
  it('設定寫錯不收', () => { expect(badConfig(pc())).toBeNull(); const a = pc(); a.rules[0].pick = 'x'; expect(badConfig(a)).toContain('挑幣'); const b = pc(); b.rules[0].hours = [24]; expect(badConfig(b)).toContain('時間'); const e = pc(); e.pick!.low.n = 0; expect(badConfig(e)).toContain('挑幣'); });
});

describe('收盤時才排名再挑的規則', () => {
  // 五個幣：成交額 A>B>C>D>E；一天漲跌 A +1%、B −3%、C −5%、D −9%、E −20%
  const V: Record<string, number> = { A: 50, B: 40, C: 30, D: 20, E: 10 }, R: Record<string, number> = { A: 1.01, B: 0.97, C: 0.95, D: 0.91, E: 0.8 }, H0 = NOW0 + 4 * HOUR;
  const q = { min: ['and', ['ge', ['day', 'age'], 100], ['ge', ['sum', ['qv'], 6], 1]] as never, by: ['sum', ['qv'], 6] as never, top: 4, least: 2, order: ['sub', ['div', ['c'], ['lag', ['c'], 6]], 1] as never, n: 2, live: { bars: 9, pool: 5, gate: { sym: 'A', at: ['gt', ['c'], 0] as never } } };
  const born = Object.fromEntries(Object.keys(V).map(s => [s, H0 - 200 * HOUR])), prep = (b = born) => ({ day: 0, vals: {}, share: {}, rank: {}, born: b, bingx: null, miss: 0 });
  const dep = (o: { dead?: string[]; flaky?: string; asked?: string[]; late?: boolean } = {}) => { const n: Record<string, number> = {}; return { bars: async (s: string, tf: string, lim: number) => {
    o.asked?.push(`${s} ${tf} ${lim}`); n[s] = (n[s] ?? 0) + 1; if (o.dead?.includes(s) || (o.flaky === s && n[s] === 1)) throw new Error('斷線');
    const b = mk(9 + (o.late ? 1 : 0), H0 + (o.late ? HOUR : 0), HOUR, i => (i < 8 ? 100 : 100 * R[s])); return { ...b, qv: b.qv.map(() => V[s]) }; } } as unknown as Deps; };
  const tick = new Map(Object.keys(V).map(s => [s, { last: 1, q24: V[s] }]));
  it('照這次收盤的成交額取前幾名，再挑跌最多的；多抓到的下一根不看', async () => {
    const asked: string[] = []; expect(await pickLive(q, dep({ asked }), prep() as never, tick, H0)).toEqual({ syms: ['D', 'C'], bad: false }); expect(asked.sort()).toEqual(['A 1h 9', 'B 1h 9', 'C 1h 9', 'D 1h 9', 'E 1h 9']);
    expect((await pickLive(q, dep({ late: true }), prep() as never, tick, H0)).syms).toEqual(['D', 'C']);
  });
  it('上市不夠久的不佔名次；先看的那個幣條件不成立就不挑', async () => {
    expect((await pickLive(q, dep(), prep({ ...born, D: H0 - 99 * HOUR }) as never, tick, H0)).syms).toEqual(['E', 'C']); expect((await pickLive(q, dep(), prep({ ...born, D: H0 - 100 * HOUR }) as never, tick, H0)).syms).toEqual(['D', 'C']);
    expect(await pickLive({ ...q, live: { ...q.live, gate: { sym: 'A', at: ['gt', ['c'], 999] as never } } }, dep(), prep() as never, tick, H0)).toEqual({ syms: [], bad: false });
  });
  it('漏抓的再抓一次；抓不到太多就不挑，不拿錯的名次出單', async () => {
    expect((await pickLive(q, dep({ flaky: 'D' }), prep() as never, tick, H0)).syms).toEqual(['D', 'C']); expect(await pickLive(q, dep({ dead: ['D'] }), prep() as never, tick, H0)).toEqual({ syms: [], bad: true }); expect((await pickLive(q, dep({ dead: ['A'] }), prep() as never, tick, H0)).bad).toBe(true);
  });
  const lc = (o = {}) => { const c = cfg({ pick: { now: { min: 1, by: ['sum', ['qv'], 2] as never, top: 9, least: 1, order: ['c'] as never, n: 1, live: { bars: 5, pool: 9 } } } }); c.rules.push({ ...c.rules[0], id: 'live', tf: '4h', more: [], pick: 'now', when: 1 as never, cooldown: 1, group: 'z', priority: 9, ...o }); c.groups.z = { perBar: 9, perDay: 9, maxOpen: 9 }; return c; };
  it('整輪：只在規則要看的收盤才比；別的規則照舊；剛上市的問第一根 1 小時 K', async () => {
    const asked: string[] = [], now = () => NOW0 + 60_000, base = feed({ AAAUSDT: drop, BBBUSDT: i => drop(i) - 1 }, now), d = { ...base, bars: (async (s, tf, n, from) => { asked.push(`${s} ${tf} ${n}`); const b = await base.bars(s, tf, n, from); return tf === '1d' && s === 'BBBUSDT' ? { ...b, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.slice(-30)])) } : b; }) as Deps['bars'] }, c = lc(), p = await buildPrep(c, d, now());
    expect(Object.keys(p.born!)).toEqual(['AAAUSDT', 'BBBUSDT']); expect(asked.filter(x => x.endsWith('1h 1'))).toEqual(['BBBUSDT 1h 1']);
    const r = await scan(c, d, p, NOW0), old = await scan(cfg(), base, await buildPrep(cfg(), base, now()), NOW0); expect(r.found.filter(a => a.rule === 'live').map(a => a.sym)).toEqual(['BBBUSDT']); expect(r.found.filter(a => a.rule === 'toy')).toEqual(old.found); expect(r.bad).toBe(false);
    expect(dueRules(c, NOW0 + HOUR).map(x => x.id)).toEqual(['toy']);
  });
  it('排名抓不到：前 10 分鐘重來，之後別的規則照出', async () => {
    const r = mem(); await saveConfig(r, lc()); let now = NOW0 + 60_000; const base = feed({ AAAUSDT: drop }, () => now), d = { ...base, bars: (async (s, tf, n, from) => { if (tf === '1h' && n === 5) throw new Error('斷線'); return base.bars(s, tf, n, from); }) as Deps['bars'] };
    await expect(runAlerts(r, d, now, async () => {})).rejects.toThrow('排名'); expect(await readList(r)).toHaveLength(0); now = NOW0 + 11 * 60_000; await runAlerts(r, d, now, async () => {}); expect((await readList(r)).map(a => a.rule)).toEqual(['toy']);
  });
  it('開始時間以前不看；設定寫錯不收', () => {
    const c = lc({ from: NOW0 + 4 * HOUR }); expect(badConfig(c)).toBeNull(); expect(dueRules(c, NOW0).map(x => x.id)).toEqual(['toy']); expect(dueRules(c, NOW0 + 4 * HOUR).map(x => x.id)).toEqual(['toy', 'live']);
    expect(badConfig(lc({ from: 5 }))).toContain('開始時間'); const b = lc(); b.pick!.now.live!.pool = 3; expect(badConfig(b)).toContain('挑幣');
  });
  it('最高、最低離現在幾根：一樣高算比較早的；根數不夠就沒有值', () => {
    const b = mk(8, H0, HOUR, () => 1), x = { ...b, h: [1, 5, 2, 5, 3, 2, 1, 6], l: [3, 1, 2, 1, 4, 4, 4, 4] }; expect(Array.from(evalExpr(['sinceMax', ['h'], 4] as never, { bars: x }))).toEqual([NaN, NaN, NaN, 2, 3, 2, 3, 0]); expect(Array.from(evalExpr(['sinceMin', ['l'], 4] as never, { bars: x })).slice(3)).toEqual([2, 3, 2, 3, 3]);
  });
});

describe('15 分 K 的規則', () => {
  const Q = HOUR / 4, qc = (o: Record<string, unknown> = {}) => { const c = cfg(); c.groups.q = { perBar: 2, perHour: 2, perDay: 8, maxOpen: 8 }; c.rules.push({ ...c.rules[0], id: 'fast', name: '快的', tf: '15m', more: ['1h'], when: ['lt', ['c'], ['lag', ['min', ['l'], 10], 1]] as never, cooldown: 4, holdH: null, group: 'q', priority: 2, hold: { kind: 'short', typ: 5, p90: 20 }, ...o }); return c; };
  const D15 = Math.floor(NOW0 / DAY) * DAY + 4 * HOUR;                         // 台北中午
  const setup = async (c: AlertConfig, close: (i: number, end: number) => number, t0 = D15) => { const r = mem(); let now = t0 + 40_000; const sent: { title: string; body: string }[] = []; expect((await saveConfig(r, c)).reason).toBe('已更新');
    const d = feed({ AAAUSDT: () => 100 }, () => now, { bars: async (_s, tf, _n, from) => { const st = tf === '5m' ? 300_000 : tf === '15m' ? Q : tf === '1h' ? HOUR : tf === '4h' ? 4 * HOUR : DAY, end = Math.floor(now / st) * st; return mk(tf === '5m' ? Math.max(0, (end - from!) / st) : 200, end, st, i => (tf === '15m' ? close(i, end) : tf === '5m' ? 95 : 100)); } });
    return { r, sent, at: (t: number) => { now = t; }, run: () => runQuick(r, d, now, async p => { sent.push(p); }), hour: () => runAlerts(r, d, now, async p => { sent.push(p); }) }; };
  const fall = (i: number) => (i < 199 ? 100 + (i % 3) * 0.1 : 95);
  it('整點那輪不看它；每 15 分鐘看一次，只通知一次；沒有到期時間', async () => {
    const s = await setup(qc(), fall); await s.hour(); expect(s.sent).toHaveLength(0); await s.run(); await s.run(); expect(s.sent).toHaveLength(1); expect(s.sent[0].body).toContain('短線，通常抱約 5 小時，九成在 20 小時內，沒有時間限制');
    const a = (await readList(s.r))[0]; expect(a.endAt).toBeNull(); expect(a.id).toBe(`fast-AAAUSDT-${D15 / Q}`); expect(await readQuick(s.r)).toMatchObject({ last: D15, miss: [], lag: [40] });
    s.at(D15 + 3 * Q + 40_000); await s.run(); expect(await readQuick(s.r)).toMatchObject({ last: D15 + 3 * Q, miss: [D15 + Q, D15 + 2 * Q] });
  });
  it('沒有到期時間：幾天後還開著，碰到停利才結束', () => { const a = A({ endAt: null }); const b = five(NOW0 + 20 * DAY, [[100, 101, 99]]); expect(follow(a, b, 0.001).state).toBe('open'); expect(follow(a, five(NOW0 + 20 * DAY, [[100, 101, 99], [92, 93, 89]]), 0.001)).toMatchObject({ state: 'win', exitPx: 90 }); });
  it('不出單的時段：不出、不補，但算進冷卻', async () => {
    const t = Math.floor(NOW0 / DAY) * DAY + 15 * HOUR + 3 * Q, c = qc({ skipH: [0, 8], cooldown: 8 }), s = await setup(c, (i, end) => (end - (200 - i) * Q >= t ? 95 - (end - (200 - i) * Q - t) / Q : 100), t);   // 台北 23:45 起一路跌
    for (let k = 0; k <= 45; k++) { s.at(t + k * Q + 30_000); await s.run(); }
    const l = (await readList(s.r)).map(a => (a.ts - t) / Q); expect(l.every(k => { const h = (((t + k * Q) / HOUR) + 8) % 24; return h >= 8; })).toBe(true); expect(l.length).toBeGreaterThan(0); expect(l.map(k => k % 8)).toEqual(l.map(() => l[0] % 8));
  });
  it('一個小時的名額', () => { const c = qc(), x = (sym: string, k: number) => A({ id: sym, sym, rule: 'fast', ts: D15 + k * Q }); const p = choose(c, [x('A', 0), x('B', 0)], [], DEFAULT_PREFS, D15), o = p.map(a => ({ ...a, state: 'win' as const })); expect(p.filter(a => !a.muted)).toHaveLength(2); expect(choose(c, [x('C', 1)], o, DEFAULT_PREFS, D15)[0].muted).toContain('這個小時'); expect(choose(c, [x('C', 4)], o, DEFAULT_PREFS, D15)[0].muted).toBeUndefined(); });
  it('幾個幣一起出：含剛好滿的那一根，不含這一根；同一個幣算一次；別條不算', () => {
    const h = { label: '一起', hours: 6, min: 2 }, T = D15, n = (b: Record<string, number>, x: Record<string, number> = {}) => herdCount(h, 'fast', T, b, x);
    expect(n({ 'fast|A': T - 6 * HOUR, 'fast|B': T - 6 * HOUR - Q, 'fast|C': T, 'fast|D': T - Q, 'slow|E': T - Q })).toBe(2);
    expect(n({ 'fast|A': T - Q }, { 'fast|A': T, 'fast|B': T, 'fast|C': T - Q })).toBe(2);
  });
  it('多標的字只加標示：其他欄位、名額、順序都一樣', async () => {
    const h = { label: '一起', hours: 6, min: 3, why: '有 {n} 個' }, go = async (c: AlertConfig, k: number) => {
      const s = await setup(c, fall); await s.r.set('alerts:seen', { since: D15 - 99 * HOUR, last: D15 - Q, at: {}, raw: Object.fromEntries(Array.from({ length: k }, (_, i) => [`fast|X${i}`, D15 - (i + 1) * HOUR])) });
      await s.run(); return { a: { ...(await readList(s.r))[0], sentAt: 1 }, s }; };   // sentAt 含實際跑了幾毫秒
    const withHerd = () => { const c = qc(); c.rules.find(r => r.id === 'fast')!.herd = h; return c; };
    const p = await go(qc(), 5), y = await go(withHerd(), 3), z = await go(withHerd(), 2);
    expect(y.a).toEqual({ ...p.a, tag: '一起', herd: 3, why: [...p.a.why, '有 3 個'] }); expect(z.a).toEqual({ ...p.a, herd: 2 });
    expect(y.s.sent[0].title).toBe(`${p.s.sent[0].title}（一起）`); expect(y.s.sent[0].body).toBe(p.s.sent[0].body); expect(z.s.sent).toEqual(p.s.sent);
    expect((await y.s.r.get<{ raw: Record<string, number> }>('alerts:seen'))!.raw).toMatchObject({ 'fast|AAAUSDT': D15, 'fast|X0': D15 - HOUR });
    expect(pushBatch([1, 2, 3, 4].map(i => A({ id: `${i}`, sym: `${i}USDT`, ...(i > 2 ? { tag: '一起' } : {}) })))[0].body).toContain('一起 2 張');
    const bad = withHerd(); bad.rules[0].herd = h; expect(badConfig(bad)).toContain('標示');
  });
  it('沒有 15 分 K 的規則就什麼都不做；清單太長時還在跑的單不會被丟掉', async () => {
    const s = await setup(cfg(), fall); expect(await s.run()).toBeNull(); expect(await readQuick(s.r)).toBeNull();
    const z = await setup(qc(), fall), zip = (x: unknown) => gzipSync(JSON.stringify(x)).toString('base64'); await z.r.set('alerts:list', zip([...Array.from({ length: 600 }, (_, i) => A({ id: `m${i}`, state: 'win' })), A({ id: 'old', sym: 'ZZZ', endAt: null, checked: D15 })])); await z.run(); const l = await readList(z.r); expect(l.some(a => a.id === 'old')).toBe(true); expect(l.length).toBe(501);
  });
  it('換日用的 today：只有最後一根所在的那天是 1', () => { const b = mk(100, D15, Q, () => 1); const y = Array.from(evalExpr(['today'] as never, { bars: b })); expect(y.indexOf(1)).toBe(100 - 16 - 1); expect(y.slice(83).every(v => v === 1)).toBe(true); });
});
describe('畫面的計算', () => {
  it('能不能進', () => { const g = (p: number | null, t = NOW0 + 1) => canEnter(A(), p, t).go; expect([g(100), g(97), g(103), g(105), g(null), g(100, NOW0 + 3 * HOUR)]).toEqual(['ok', 'ran', 'back', 'done', 'wait', 'late']); });
  it('下單金額：碰到停損剛好虧掉填的錢（含手續費）', () => {
    const p = plan(A(), 100, 10, 5, 0.001)!; expect(p.notional * (0.05 + 0.001 * 2.05)).toBeCloseTo(10); expect(p.tp).toBe(90); expect(p.margin).toBeCloseTo(p.notional / 5); expect(p.gain).toBeLessThan(20); expect(p.warn).toBeNull();
    expect(plan(A(), 100, 10, 20, 0.001)!.warn).toContain('最多用 16 倍'); expect(plan(A(), 106, 10, null, 0.001)).toBeNull(); expect(plan(A(), 100, 0, null, 0.001)).toBeNull();
  });
  it('價格不用科學記號；成績加總', () => { expect(fp(0.00001234)).toBe('0.00001234'); expect(fp(95123.44)).toBe('95123.4'); expect(tally([1, undefined, -0.5])).toMatchObject({ n: 2, sum: 0.5, win: 1 }); expect(tally([])).toBeNull(); });
});
