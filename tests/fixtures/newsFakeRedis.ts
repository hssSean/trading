// 記憶體版 Redis，只實作新聞用到的指令。值一律存字串（跟真的 Redis 一樣），不自動解 JSON。
import type { NewsRedis } from '@/lib/news/store';

export class FakeRedis implements NewsRedis {
  kv = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  calls: string[] = [];

  async get(k: string) { this.calls.push(`get ${k}`); return this.kv.get(k) ?? null; }
  async set(k: string, v: string) { this.calls.push(`set ${k}`); this.kv.set(k, v); return 'OK'; }
  async hgetall(k: string) {
    this.calls.push(`hgetall ${k}`);
    const h = this.hashes.get(k);
    return h && h.size ? Object.fromEntries(h) : null;
  }
  async hset(k: string, o: Record<string, string | number>) {
    this.calls.push(`hset ${k}`);
    const h = this.hashes.get(k) ?? new Map<string, string>();
    for (const [f, v] of Object.entries(o)) h.set(f, String(v));
    this.hashes.set(k, h);
    return Object.keys(o).length;
  }
}
