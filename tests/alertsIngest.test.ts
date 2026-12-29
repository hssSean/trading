// 推薦單設定的入口：只認私人 repo 的證明；狀態不帶單子內容。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mem = new Map<string, unknown>(); let bad: string | null = null; const pushed: string[] = [];
vi.mock('@upstash/redis', () => ({ Redis: class { async get(k: string) { return mem.get(k) ?? null; } async set(k: string, v: unknown) { mem.set(k, v); return 'OK'; } async del(k: string) { mem.delete(k); return 1; } } }));
vi.mock('@/lib/books/ghOidc', () => ({ ISSUER: 'http://x', checkGithubToken: () => bad }));
vi.mock('@/lib/webpush', () => ({ sendWebPushToUser: async (u: string, p: { title: string }) => { pushed.push(`${u}:${p.title}`); return [{ ok: true }, { ok: false }]; } }));
vi.mock('@/lib/alerts/deps', () => ({ liveDeps: { bars: async () => { const t = Array.from({ length: 72 }, (_, i) => i * 3_600_000), c = t.map(() => 100); return { t, o: c, h: c, l: c, c, qv: c }; } } }));
beforeEach(() => { mem.clear(); bad = null; pushed.length = 0; vi.stubGlobal('fetch', async () => new Response('{"keys":[]}')); Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'http://r', UPSTASH_REDIS_REST_TOKEN: 't', SUPABASE_PROFILE_ID: 'me' }); });
const call = async (b: unknown, auth = 'Bearer t') => { const { POST } = await import('@/app/api/alerts/ingest/route'); const r = await POST(new NextRequest('http://localhost/api/alerts/ingest', { method: 'POST', headers: auth ? { authorization: auth } : {}, body: typeof b === 'string' ? b : JSON.stringify(b) })); return { s: r.status, j: await r.json() }; };
describe('推薦單設定入口', () => {
  it('沒有證明或證明不對：401，什麼都不做', async () => { expect((await call({ op: 'test' }, '')).s).toBe(401); bad = '不是指定的 repo'; for (const b of [{ op: 'test' }, { op: 'status' }, { v: 1 }]) expect((await call(b)).s).toBe(401); expect(pushed).toEqual([]); expect(mem.size).toBe(0); });
  it('壞的設定不存', async () => { expect((await call({ v: 1 })).s).toBe(409); expect((await call('不是 json')).s).toBe(400); expect(mem.size).toBe(0); });
  it('測試通知只送給本人，狀態不帶單子內容', async () => {
    expect((await call({ op: 'test' })).j).toEqual({ ok: true, sent: 1, devices: 2 }); expect(pushed).toHaveLength(1); expect(pushed[0]).toMatch(/^me:【測試】/);
    const { j } = await call({ op: 'status' }); expect(j).toMatchObject({ ok: true, rules: 0, alerts: 1, sent: 0 }); expect(JSON.stringify(j)).not.toMatch(/BTC|stop|測試單/);
  });
});
