// 推薦單 K 線圖的座標計算（純函式）。
import { fp } from './view';
import type { Alert } from './types';

export type Bar = [number, number, number, number, number];
type Key = 'entry' | 'stop' | 'tp' | 'chase';
export const TAG: Record<Key, string> = { entry: '進場', stop: '停損', tp: '停利', chase: '不追' };

export function layoutChart(q: { bars: Bar[]; more: Bar[]; lines: Alert['chart']['lines']; span: number; sigT: number } & Record<Key, number>) {
  const W = 330, H = 300, PH = H - 22, tagW = Math.max(...(['entry', 'stop', 'tp', 'chase'] as Key[]).map(k => fp(q[k]).length)) * 7.4 + 42, PW = W - tagW;
  const all = [...q.bars, ...q.more.filter(b => b[0] > q.sigT)].slice(-q.span), n = all.length, pad = Math.max(4, Math.round(n * 0.12)), step = PW / (n + pad);
  const X = (i: number) => (i + 0.5) * step, at = new Map(all.map((b, i) => [b[0], i]));
  const inside = (p: [number, number][]) => p.filter(x => at.has(x[0]));
  const vals = [q.entry, q.stop, q.tp, q.chase, ...all.flatMap(b => [b[2], b[3]])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  for (const l of q.lines) if (l.v != null && l.v > lo - (hi - lo) * 0.3 && l.v < hi + (hi - lo) * 0.3) { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); }   // 差一點點就放進來
  const m = (hi - lo) * 0.05 || hi * 0.01; lo -= m; hi += m;
  const Y = (p: number) => PH * (1 - (p - lo) / (hi - lo)), r = (x: number) => Math.round(x * 10) / 10;
  const y = { entry: r(Y(q.entry)), stop: r(Y(q.stop)), tp: r(Y(q.tp)), chase: r(Y(q.chase)) };
  const sig = at.get(q.sigT), sigX = r(sig == null ? 0 : X(sig));
  // 右邊的字不要疊在一起：由上往下排，太近就往下推，超出底部再整批往上收
  const tags = (Object.keys(TAG) as Key[]).map(k => ({ k, y: y[k], text: `${TAG[k]} ${fp(q[k])}` })).sort((a, b) => a.y - b.y), gap = 16;
  tags.forEach((t, i) => { t.y = Math.max(t.y, 8, i ? tags[i - 1].y + gap : 0); });
  for (let i = tags.length - 1, max = PH - 4; i >= 0; i--) { tags[i].y = Math.min(tags[i].y, max); max = tags[i].y - gap; }
  const day = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const ticks: { x: number; text: string }[] = [];
  all.forEach((b, i) => { if (i && day(b[0]) !== day(all[i - 1][0]) && X(i) > 14 && X(i) < PW - 14 && (!ticks.length || X(i) - ticks[ticks.length - 1].x > 46)) ticks.push({ x: r(X(i)), text: day(b[0]) }); });
  return {
    W, H, PW, PH, sigX, y, tags, ticks, bw: r(Math.max(1.2, step * 0.66)),
    candles: all.map((b, i) => { const a = Y(Math.max(b[1], b[4])), z = Y(Math.min(b[1], b[4])); return { x: r(X(i)), hi: r(Y(b[2])), lo: r(Y(b[3])), top: r(a), h: r(Math.max(1, z - a)), up: b[4] >= b[1] }; }),
    lines: q.lines.map(l => ({ label: l.v != null ? `${l.label} ${fp(l.v)}` : l.label,
      pts: l.v != null ? (l.v > lo && l.v < hi ? `0,${r(Y(l.v))} ${r(PW)},${r(Y(l.v))}` : '') : inside(l.pts ?? []).filter(p => p[1] > lo && p[1] < hi).map(p => `${r(X(at.get(p[0])!))},${r(Y(p[1]))}`).join(' ') })),
  };
}
