// 一次性驗收：SQ 訊號與模擬 vs 研究端 Python（research/custom_ind/round2.py）。用法：npx tsx scripts/sq_xcheck.ts <fixture.json>
import { readFileSync } from 'fs';
import { sqFeatures, sqSignalAt, simulateTrade, H12 } from '../src/lib/s3s1/rules';
const fx = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let bad = 0, n = 0, maxd = 0;
for (const [sym, d] of Object.entries<any>(fx)) {
  const bars = d.b12.map(([t, o, h, l, c]: number[]) => ({ t, o, h, l, c }));
  const hourly = d.h1.map(([t, o, h, l, c]: number[]) => ({ t, o, h, l, c }));
  const fund = d.fund.map(([t, rate]: number[]) => ({ t, rate }));
  const f = sqFeatures(bars);
  const ts = bars.map((b: any) => b.t).filter((t: number) => sqSignalAt(sym, f, t));
  const py = new Set<number>(d.sigT);
  const miss = d.sigT.filter((t: number) => !ts.includes(t)), extra = ts.filter((t: number) => !py.has(t));
  console.log(sym, 'signals py', d.sigT.length, 'ts', ts.length, 'miss', miss.length, 'extra', extra.length);
  for (const tr of d.trades) {
    const sig = sqSignalAt(sym, f, tr.t_sig)!;
    const sim = simulateTrade({ kind: 'SQ', entryT: tr.t_sig + H12, stop: sig.stop, hourly, sq: f, fund, forceCloseAtEnd: true });
    const diff = Math.abs((sim?.netR ?? NaN) - tr.r); n++;
    if (!(diff < 1e-6)) { bad++; if (bad < 6) console.log(' diff', sym, new Date(tr.t_sig).toISOString(), tr.r, sim?.netR); }
    else maxd = Math.max(maxd, diff);
  }
}
console.log('trades', n, 'mismatch', bad, 'maxdiff', maxd);
