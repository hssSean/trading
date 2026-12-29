// 這個 App 只給本人用：每個 API 都要先認本人，例外寫在下面。
import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const mem = new Map<string, unknown>();
let redisDown = false;
let users: Record<string, string> = {};   // token → user id
vi.mock('@supabase/supabase-js', () => ({
  createClient: (_u: string, _k: string, o?: { global?: { headers?: Record<string, string> } }) => ({
    auth: { getUser: async () => {
      const id = users[(o?.global?.headers?.Authorization ?? '').replace('Bearer ', '')];
      return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: 'bad' } };
    } },
    from: () => { throw new Error('測試不該碰資料庫'); },
  }),
}));
vi.mock('@upstash/redis', () => {
  class Redis {
    static fromEnv() { return new Redis(); }
    private chk() { if (redisDown) throw new Error('down'); }
    async get(k: string) { this.chk(); return mem.get(k) ?? null; }
    async set(k: string, v: unknown, o?: { nx?: boolean }) { this.chk(); if (o?.nx && mem.has(k)) return null; mem.set(k, v); return 'OK'; }
    async del(k: string) { this.chk(); mem.delete(k); return 1; }
    async keys() { this.chk(); return ['tlock:BTCUSDT']; }
    async hgetall() { this.chk(); return null; }
    async lrange() { this.chk(); return []; }
  }
  return { Redis };
});

const API = path.join(__dirname, '../src/app/api');
const PUBLIC: Record<string, string> = {
  build: '只回版本號',
  'books/ingest': '收私人專案送來的資料，用 GitHub 簽的短效證明，不看登入',
  'alerts/ingest': '收私人專案送來的設定，跟 books/ingest 同一套短效證明',
};
const routes = (fs.readdirSync(API, { recursive: true }) as string[]).filter(f => f.endsWith('route.ts')).map(f => path.dirname(f).split(path.sep).join('/')).sort();
const load = (r: string) => import(/* @vite-ignore */ path.join(API, r, 'route.ts')) as Promise<Record<string, (q: NextRequest) => Promise<Response>>>;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const req = (r: string, method: string, headers: Record<string, string> = {}, q = '') =>
  new NextRequest(`http://localhost/api/${r}${q}`, { method, headers, ...(method === 'GET' ? {} : { body: '{}' }) });

beforeEach(() => {
  mem.clear(); redisDown = false; users = { mine: 'me', theirs: 'stranger' };
  mem.set('books:owner', 'me'); mem.set('last_scan', { secretish: 1 });
  process.env = { ...process.env, VERCEL_ENV: 'production', WEBHOOK_SECRET: 'cron-pw', NEXT_PUBLIC_SUPABASE_URL: 'http://x', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', UPSTASH_REDIS_REST_URL: 'http://r', UPSTASH_REDIS_REST_TOKEN: 't' };
  for (const k of ['TRADING_USER_ID', 'SUPABASE_PROFILE_ID', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET']) delete process.env[k];
});

describe('只有本人能用', () => {
  it('例外清單裡的路徑都還在', () => { for (const p of Object.keys(PUBLIC)) expect(routes).toContain(p); expect(routes.length).toBeGreaterThan(12); });

  for (const r of routes.filter(x => !(x in PUBLIC))) {
    it(`${r}：沒登入 401、別的帳號 403、假 token 401、查不到本人是誰也不給`, async () => {
      const m = await load(r), methods = METHODS.filter(x => m[x]);
      expect(methods.length).toBeGreaterThan(0);
      for (const x of methods) {
        expect((await m[x](req(r, x))).status, x).toBe(401);
        expect((await m[x](req(r, x, { authorization: 'Bearer fake' }))).status, x).toBe(401);
        const s = await m[x](req(r, x, { authorization: 'Bearer theirs' }));
        expect(s.status, x).toBe(403); expect((await s.json()).ok, x).toBe(false);
        redisDown = true; expect((await m[x](req(r, x, { authorization: 'Bearer theirs' }))).status, x).toBe(503); redisDown = false;
        mem.delete('books:owner'); expect((await m[x](req(r, x, { authorization: 'Bearer theirs' }))).status, x).toBe(403); mem.set('books:owner', 'me');
        expect(mem.get('books:owner')).toBe('me');
      }
    });
    it(`${r}：本人不會被擋`, async () => {
      const m = await load(r);
      for (const x of METHODS.filter(k => m[k])) expect([401, 403, 503], x).not.toContain((await m[x](req(r, x, { authorization: 'Bearer mine' }))).status);
    });
    it(`${r}：排程密鑰只能用在 GET /api/analyze`, async () => {
      const m = await load(r);
      for (const x of METHODS.filter(k => m[k])) for (const q of [req(r, x, { 'x-webhook-secret': 'cron-pw' }), req(r, x, {}, '?secret=cron-pw')]) {
        if (r === 'analyze' && x === 'GET') continue;
        expect((await m[x](q)).status, x).toBe(401);
      }
    });
  }

  it('排程照樣跑得動，但回應不帶內容；密鑰錯就擋', async () => {
    const m = await load('analyze');
    const ok = await m.GET(req('analyze', 'GET', {}, '?secret=cron-pw'));
    expect(ok.status).toBe(200); expect(Object.keys(await ok.json()).sort()).toEqual(['analyzedAt', 'ok']);
    mem.delete('scan-run-lock'); process.env.CRON_SECRET = 'vc';
    expect((await m.GET(req('analyze', 'GET', { authorization: 'Bearer vc' }))).status).toBe(200);
    expect((await m.GET(req('analyze', 'GET', {}, '?secret=wrong'))).status).toBe(401);
  });
  it('別的帳號清不掉鎖', async () => {
    const m = await load('analyze'); mem.set('tlock:BTCUSDT', 1);
    await m.DELETE(req('analyze', 'DELETE', { authorization: 'Bearer theirs' })); expect(mem.has('tlock:BTCUSDT')).toBe(true);
  });
  it('登入頁沒有註冊', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    for (const f of walk(path.join(__dirname, '../src')).filter(x => /\.tsx?$/.test(x))) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/\.signUp\(/);
  });
});
