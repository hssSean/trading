// 驗收：DS 分數（TS 分位表內插）vs 研究端 Python 精確百分位。用法：npx tsx scripts/ds_xcheck.ts <ds_score.json>
import { readFileSync } from 'fs';
import { dsScore, DS_HI } from '../src/lib/s3s1/ds';
const rows: Record<string, number>[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let maxd = 0, flip = 0, py = 0;
for (const r of rows) {
  const f: Record<string, number> = {};
  for (const [k, v] of Object.entries(r)) f[k] = v === null ? NaN : Number(v);
  const s = dsScore(f);
  maxd = Math.max(maxd, Math.abs(s - r.score));
  if ((s >= DS_HI) !== (r.score >= DS_HI)) flip++;
  if (r.score >= DS_HI) py++;
}
console.log('rows', rows.length, 'python signals', py, 'decision flips', flip, 'max |score diff|', maxd.toFixed(5));
