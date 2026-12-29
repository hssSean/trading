import { createSign, generateKeyPairSync } from 'crypto';
import { describe, expect, it } from 'vitest';
import type { NineData } from '../src/lib/books/types';
import { AUDIENCE, checkGithubToken, DATA_REPO, ISSUER, type Jwk } from '../src/lib/books/ghOidc';
import { DATA_KEY, readNine, saveNine } from '../src/lib/books/store';
import { isOwner, OWNER_KEY } from '../src/lib/owner';
import { bookGap, booksIn, curveOf, exitRule, filterBookTrades, hasTrades, parseNine, sharedRange, staleHours, tradesOf } from '../src/lib/books/view';

const H = 3_600_000, T0 = Date.UTC(2030, 0, 1);
const book = (key: string, x: object) => ({ key, name: key, blurb: '', note: '', showMult: false, capital: 1000, retPct: 0, maxDdPct: 0, ddPct: 0, until: T0 + 48 * H, n: 0, avgR: null, sumR: 0, open: 0, byStrat: [], rules: [], basket: false, curve: [], ...x });
// 全部是編出來的資料
const base = (): NineData => ({
  v: 1, test: false, generatedAt: T0, start: T0, startCapital: 1000, until: T0 + 48 * H, warnings: [], groups: [{ title: '甲', keys: ['one', 'none', 'two'] }], howto: [], basketInfo: { title: '', text: '', note: '' },
  strategies: { A: { name: 'A', short: 'A', rule: '', exit: '甲出場', exitNew: '乙出場' }, B: { name: 'B', short: 'B', rule: '', exit: '丙出場' } },
  books: [book('one', { capital: 1003, n: 1, avgR: 2, sumR: 2, open: 1, curve: [[T0, 1000], [T0 + 48 * H, 1003]] }), book('two', { capital: 999, basket: true })],
  trades: [
    { id: 'a', s: 'A', c: 'XXX', d: -1, ti: T0, to: null, pi: 100, st: 110, px: 95, R: 0.5, open: true, new: true, tag: '', why: [], exit: '', b: { one: [1, 1] } },
    { id: 'b', s: 'B', c: 'YYY', d: 1, ti: T0, to: T0 + H, pi: 100, st: 95, px: 110, R: 2, open: false, new: false, tag: '', why: [], exit: 'x', b: { one: [2, 3] } },
  ],
  baskets: [{ ti: T0, to: null, open: true, pct: -1, u: -1, long: [], short: [] }],
});

describe('新九本：畫面計算', () => {
  it('格式不對就當讀不到，不畫一半', () => {
    expect(parseNine(base())).not.toBeNull();
    const noStrat = base(); noStrat.trades[0].s = 'Z';
    for (const bad of [null, {}, [], 'x', { ...base(), v: 2 }, { ...base(), books: null }, { ...base(), until: 'x' }, { ...base(), books: [{}] }, noStrat]) expect(parseNine(bad)).toBeNull();
  });
  it('每單損益相加＝資金變化；有籃子的要再加籃子', () => {
    const d = base();
    expect(bookGap(d, d.books[0])).toBeCloseTo(0, 9); expect(bookGap(d, d.books[1])).toBeCloseTo(0, 9);
    d.books[0].capital = 1010; expect(bookGap(d, d.books[0])).toBeCloseTo(7, 9);
  });
  it('分組照資料的順序，沒有的帳略過', () => expect(booksIn(base(), base().groups[0].keys).map(b => b.key)).toEqual(['one', 'two']));
  it('只列這本帳有的單，篩選照狀態和策略', () => {
    const d = base(), ts = tradesOf(d, 'one');
    expect(ts).toHaveLength(2); expect(tradesOf(d, 'two')).toHaveLength(0);
    expect(filterBookTrades(ts, { s: 'all', status: 'open' }).map(t => t.id)).toEqual(['a']);
    expect(filterBookTrades(ts, { s: 'B', status: 'all' }).map(t => t.id)).toEqual(['b']);
    expect(filterBookTrades(ts, { s: 'B', status: 'open' })).toEqual([]);
  });
  it('出場規則：用另一種出場的單顯示另一種', () => { const d = base(); expect(exitRule(d, d.trades[0])).toBe('乙出場'); expect(exitRule(d, d.trades[1])).toBe('丙出場'); });
  it('漏了一晚以上才提醒；起算日之前不提醒', () => {
    const d = base();
    expect(staleHours(d, d.until + 37 * H)).toBeNull(); expect(staleHours(d, d.until + 63 * H)).toBe(63);
    d.until = T0 - 24 * H; expect(staleHours(d, T0 + 40 * H)).toBeNull();
  });
  it('還沒有單：曲線只有起點，刻度不會變成 0', () => {
    const d = base(); d.trades = []; d.baskets = []; d.books.forEach(b => { b.curve = []; });
    expect(hasTrades(d)).toBe(false); expect(curveOf(d.books[0], d)).toEqual([{ t: T0, equity: 1000 }]);
    const [lo, hi] = sharedRange(d.books, 1000); expect(hi).toBeGreaterThan(lo);
  });
});

const fakeRedis = (init: Record<string, unknown> = {}) => {
  const m = new Map(Object.entries(init));
  return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: unknown, o?: { nx?: boolean }) => { if (!(o?.nx && m.has(k))) m.set(k, v); return 'OK'; } } as never as { m: Map<string, unknown> } & Parameters<typeof readNine>[0];
};
describe('新九本：存取', () => {
  it('存進去再讀出來一樣；存的內容不是明文', async () => {
    const r = fakeRedis(); expect(await readNine(r)).toBeNull();
    expect((await saveNine(r, base())).ok).toBe(true); expect(await readNine(r)).toEqual(base());
    expect(JSON.stringify(r.m.get(DATA_KEY))).not.toContain('甲出場');
  });
  it('測試資料、格式不對、比現有的舊都不收，原本的留著', async () => {
    const r = fakeRedis(); await saveNine(r, base());
    for (const bad of [{ ...base(), test: true }, { v: 1 }, null, { ...base(), until: T0 }]) expect((await saveNine(r, bad)).ok).toBe(false);
    expect(await readNine(r)).toEqual(base());
    r.m.set(DATA_KEY, { until: 1, gz: '壞掉' }); expect(await readNine(r)).toBe('bad');
  });
  it('只有本人：看 live-runner 的心跳是寫給誰的，認過就記住', async () => {
    const r = fakeRedis({ 'live-runner:heartbeat:me': 123 }), none = {};
    expect(await isOwner(r, 'other', none)).toBe('unknown'); expect(r.m.has(OWNER_KEY)).toBe(false);
    expect(await isOwner(r, 'me', none)).toBe('yes'); r.m.delete('live-runner:heartbeat:me');
    expect(await isOwner(r, 'me', none)).toBe('yes'); expect(await isOwner(r, 'other', none)).toBe('no');
    expect(await isOwner(r, 'me', { runnerId: 'someone' })).toBe('no'); expect(await isOwner(r, 'someone', { runnerId: 'someone' })).toBe('yes');
  });
  it('SUPABASE_PROFILE_ID 符合就是本人，Redis 壞了也認得；不符合還是照 Redis 判斷', async () => {
    const broken = { get: async () => { throw new Error('x'); }, set: async () => { throw new Error('x'); } } as never;
    expect(await isOwner(broken, 'me', { profileId: 'me' })).toBe('yes'); expect(await isOwner(null, 'me', { profileId: 'me' })).toBe('yes');
    await expect(isOwner(broken, 'other', { profileId: 'me' })).rejects.toThrow(); expect(await isOwner(null, 'other', { profileId: 'me' })).toBe('unknown');
    const r = fakeRedis({ [OWNER_KEY]: 'me' });
    expect(await isOwner(r, 'other', { profileId: 'old' })).toBe('no'); expect(await isOwner(r, 'me', { profileId: 'old' })).toBe('yes');
    expect(await isOwner(r, '', {})).toBe('no');
  });
});

describe('新九本：只收私人 repo 送來的', () => {
  const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
  const k = pair(), other = pair(), NOW = Date.UTC(2030, 0, 1);
  const keys: Jwk[] = [{ ...(k.publicKey.export({ format: 'jwk' }) as Jwk), kid: 'k1' }];
  const good = { iss: ISSUER, aud: AUDIENCE, repository: DATA_REPO, ref: 'refs/heads/main', exp: NOW / 1000 + 300, nbf: NOW / 1000 - 5 };
  const sign = (claims: object, head: object = { alg: 'RS256', kid: 'k1' }, key = k.privateKey) => {
    const s = [head, claims].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
    return `${s}.${createSign('RSA-SHA256').update(s).sign(key).toString('base64url')}`;
  };
  it('對的才收', () => expect(checkGithubToken(sign(good), keys, NOW)).toBeNull());
  it('別的 repo、別的分支、別的用途、別的發行者、過期、還沒生效都不收', () => {
    for (const x of [{ repository: 'someone/trading-paper-data' }, { ref: 'refs/heads/x' }, { ref: 'refs/pull/1/merge' }, { aud: 'x' }, { iss: 'https://evil.example' }, { exp: NOW / 1000 - 1 }, { exp: undefined }, { nbf: NOW / 1000 + 900 }]) expect(checkGithubToken(sign({ ...good, ...x }), keys, NOW)).not.toBeNull();
  });
  it('簽章不對、不簽、換鑰匙、亂打都不收', () => {
    const t = sign(good), [a, b, c] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...good, x: 1 })).toString('base64url');
    for (const x of [sign(good, undefined, other.privateKey), sign(good, { alg: 'none', kid: 'k1' }), sign(good, { alg: 'HS256', kid: 'k1' }), sign(good, { alg: 'RS256', kid: 'k2' }), `${a}.${forged}.${c}`, `${a}.${b}.`, `${a}.${b}`, '', 'x.y.z']) expect(checkGithubToken(x, keys, NOW)).not.toBeNull();
  });
});
