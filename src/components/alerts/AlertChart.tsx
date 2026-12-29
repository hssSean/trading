'use client';
// 推薦單的 K 線圖（SVG，不用圖表套件）：訊號前的 K 線＋規則用到的線＋之後的走勢；賺的區塊、虧的區塊、進場、停損、停利、不要追。時間是手機當地時間。
import { useEffect, useState } from 'react';
import { Tabs } from '@/components/paper/ui';
import { layoutChart, type Bar } from '@/lib/alerts/chart';
import type { Alert } from '@/lib/alerts/types';
import { tfMs } from '@/lib/alerts/expr';

/** 訊號之後的 K 線直接在手機上跟幣安拿；拿不到就只畫訊號前的 */
async function later(sym: string, tf: string, from: number): Promise<Bar[]> {
  try {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(sym)}&interval=${tf}&startTime=${from}&limit=100`);
    const j = await r.json() as unknown[][];
    return Array.isArray(j) ? j.map(k => [k[0] as number, +(k[1] as string), +(k[2] as string), +(k[3] as string), +(k[4] as string)] as Bar) : [];
  } catch { return []; }
}
const v = (n: string) => `rgb(var(--rgb-${n}))`;
/** 規則的線用形狀分，不只靠顏色 */
const STYLE = ['6 3', '2 3', '10 3 2 3'];

export function AlertChart({ a, tp, entry }: { a: Alert; tp: number; entry: number }) {
  const { tf, bars, lines } = a.chart, lastT = bars.length ? bars[bars.length - 1][0] : 0;
  const [more, setMore] = useState<Bar[]>([]), [span, setSpan] = useState<'36' | '72'>('72');
  useEffect(() => {
    if (!lastT) return;
    let off = false;
    const go = () => { if (document.visibilityState === 'visible') later(a.sym, tf, lastT + tfMs(tf as '1h')).then(x => { if (!off) setMore(x); }); };
    go(); const id = setInterval(go, 60_000);
    return () => { off = true; clearInterval(id); };
  }, [a.sym, tf, lastT]);
  if (!bars.length) return <p className="text-text-s text-fs-body py-4">這張單太舊，圖已經清掉了。</p>;
  const g = layoutChart({ bars, more, lines, span: +span, sigT: lastT, entry, stop: a.stop, tp, chase: a.chase });
  const tone = { entry: v('t1'), stop: v('down'), tp: v('up'), chase: v('text-s') };
  return (
    <div>
      <svg viewBox={`0 0 ${g.W} ${g.H}`} className="w-full h-auto block" role="img" aria-label={`${a.sym} K 線圖，標了進場、停損、停利和不要追的價位`} fontSize={13}>
        {g.ticks.map(t => <g key={t.x}><line x1={t.x} x2={t.x} y1={0} y2={g.PH} stroke={v('grid')} /><text x={t.x} y={g.H - 5} textAnchor="middle" fill={v('text-s')} fontSize={12}>{t.text}</text></g>)}
        <rect x={g.sigX} y={Math.min(g.y.entry, g.y.tp)} width={g.PW - g.sigX} height={Math.abs(g.y.tp - g.y.entry)} fill={v('up')} opacity={0.14} />
        <rect x={g.sigX} y={Math.min(g.y.entry, g.y.stop)} width={g.PW - g.sigX} height={Math.abs(g.y.stop - g.y.entry)} fill={v('down')} opacity={0.14} />
        {g.lines.map((l, i) => <polyline key={l.label} points={l.pts} fill="none" stroke={v('t1')} strokeWidth={1.5} strokeDasharray={STYLE[i % 3]} />)}
        {g.candles.map(c => { const col = c.up ? v('up') : v('down'); return <g key={c.x}><line x1={c.x} x2={c.x} y1={c.hi} y2={c.lo} stroke={col} strokeWidth={1} /><rect x={c.x - g.bw / 2} y={c.top} width={g.bw} height={c.h} fill={col} /></g>; })}
        <line x1={g.sigX} x2={g.sigX} y1={0} y2={g.PH} stroke={v('t1')} strokeWidth={1} strokeDasharray="1 4" />
        {(['stop', 'tp', 'chase', 'entry'] as const).map(k => <line key={k} x1={0} x2={g.PW} y1={g.y[k]} y2={g.y[k]} stroke={tone[k]} strokeWidth={k === 'chase' ? 1 : 1.5} strokeDasharray={k === 'chase' ? '4 4' : undefined} />)}
        {g.tags.map(t => <g key={t.k}><line x1={g.PW} x2={g.PW + 5} y1={g.y[t.k]} y2={t.y} stroke={tone[t.k]} /><text x={g.PW + 8} y={t.y + 4.5} fill={tone[t.k]} fontWeight={700}>{t.text}</text></g>)}
      </svg>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-fs-note text-text-s">
        {g.lines.map((l, i) => <li key={l.label} className="flex items-center gap-1.5 whitespace-nowrap"><svg width="26" height="6" aria-hidden><line x1="0" x2="26" y1="3" y2="3" stroke={v('t1')} strokeWidth="2" strokeDasharray={STYLE[i % 3]} /></svg>{l.label}</li>)}
        <li>直的點線是訊號出來的時候</li>
      </ul>
      <Tabs value={span} onChange={setSpan} options={[['36', '近一點'], ['72', '遠一點']]} />
    </div>
  );
}
