// 驗收：DS 單幣特徵（只用最近 1200 根 1H）vs 研究端 panel.py（全歷史）。比最後 200 根。
import { readFileSync } from 'fs';
import { dsCoinFeatures } from '../src/lib/s3s1/ds';
const fx = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const [sym, d] of Object.entries<any>(fx)) {
  const bars = d.bars.map(([t, o, h, l, c, qv]: number[]) => ({ t, o, h, l, c, qv }));
  const f: any = dsCoinFeatures(bars);
  const res: string[] = [];
  for (const k of Object.keys(d.ref)) {
    let m = 0;
    for (let i = bars.length - 200; i < bars.length; i++) m = Math.max(m, Math.abs(f[k][i] - d.ref[k][i]));
    res.push(`${k} ${m.toExponential(1)}`);
  }
  console.log(sym, res.join(' | '));
}
