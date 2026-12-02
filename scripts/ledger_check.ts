// 檢查 SQ／DS 帳本是否在跑：ENV_FILE=env.txt npx tsx scripts/ledger_check.ts
import { readFileSync } from 'fs';
import { Redis } from '@upstash/redis';
for (const l of readFileSync(process.env.ENV_FILE ?? 'env.txt', 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
const iso = (v: unknown) => (v ? new Date(Number(v)).toISOString().replace('.000Z', 'Z') : '—');
(async () => {
  const meta = (await r.hgetall<Record<string, unknown>>('s3s1:meta')) ?? {};
  console.log('now', new Date().toISOString());
  for (const k of ['ds', 'sq', 'br', 's1']) {
    const acct = meta[`acct.${k}`] as any;
    const st = typeof acct === 'string' ? JSON.parse(acct) : acct;
    const open = Object.keys((await r.hgetall(`s3s1:${k}:open`)) ?? {}).length;
    const done = Object.keys((await r.hgetall(`s3s1:${k}:done`)) ?? {}).length;
    console.log(k, 'lastT', iso(meta[`${k}.lastT`]), 'lastRun', iso(meta[`${k}.lastRunT`]), 'trackStart', iso(meta[`trackStart.${k}`]),
      'equity', st?.equity?.toFixed?.(2) ?? '—', 'open', open, 'done', done);
  }
  const sig = ((await r.lrange('s3s1:signals', 0, 400)) as unknown[]).map(x => (typeof x === 'string' ? JSON.parse(x) : x) as any);
  for (const k of ['ds', 'sq']) {
    const s = sig.filter(x => x.acct === k);
    console.log(`${k} 最近訊號 ${s.length} 筆`, s.slice(0, 5).map(x => `${x.symbol} ${iso(x.signalT)} ${x.decision}${x.reason ? '(' + x.reason + ')' : ''}`).join(' | '));
  }
})();
