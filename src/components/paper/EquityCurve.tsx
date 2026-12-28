'use client';
// 資金曲線：沒有框。標出最高、最低與起始（600）。按住左右滑看某一刻的數字。
import { useMemo, useRef, useState } from 'react';
import type { CurvePoint } from '@/lib/portfolio/build';
import { signed } from '@/lib/portfolio/metrics';

const H = 190;   // 線圖高度（px）

export function EquityCurve({ points, initial }: { points: CurvePoint[]; initial: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const g = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const vals = points.map(p => p.equity);
    const lo = Math.min(initial, ...vals), hi = Math.max(initial, ...vals);
    const span = hi - lo || 1, tspan = t1 - t0 || 1;
    const px = (t: number) => ((t - t0) / tspan) * 100;                 // %
    const py = (v: number) => 8 + (1 - (v - lo) / span) * 84;           // %（上下留白給標籤）
    let d = `M${px(points[0].t).toFixed(2)},${py(points[0].equity).toFixed(2)}`;
    for (let i = 1; i < points.length; i++) d += ` H${px(points[i].t).toFixed(2)} V${py(points[i].equity).toFixed(2)}`;
    const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
    return { d, px, py, t0, t1, tspan, iMax, iMin };
  }, [points, initial]);

  if (!g) return <p className="text-text-s text-fs-body py-6">這個區間還沒有已平倉的單，沒有曲線可畫。</p>;
  const last = points[points.length - 1];
  const pick = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const t = g.t0 + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * g.tspan;
    let idx = 0;
    for (let i = 0; i < points.length; i++) if (points[i].t <= t) idx = i;
    setHover(idx);
  };
  const fmt = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const hp = hover != null ? points[hover] : null;
  const maxP = points[g.iMax], minP = points[g.iMin];
  // 標籤靠左或靠右，避免超出版面
  const anchor = (x: number) => (x > 70 ? { right: `${100 - x}%` } : { left: `${x}%` });

  return (
    <div>
      <p className="text-fs-body min-h-[28px] num">
        {hp ? <><b>{hp.equity.toFixed(2)}U</b>　{fmt(hp.t)}　較起始 {signed(hp.equity - initial, 2, 'U')}（{hp.equity >= initial ? '賺' : '虧'}）</>
          : <span className="text-text-s">按住曲線左右滑，看某一刻的總資金</span>}
      </p>
      <div ref={ref} className="relative touch-none select-none" style={{ height: H }} role="img"
        aria-label={`資金曲線：起始 ${initial}，最高 ${maxP.equity.toFixed(2)}，最低 ${minP.equity.toFixed(2)}，最新 ${last.equity.toFixed(2)}`}
        onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); pick(e.clientX); }}
        onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') pick(e.clientX); }}
        onPointerUp={() => setHover(null)} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <line x1="0" x2="100" y1={g.py(initial)} y2={g.py(initial)} stroke="var(--t2)" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          <path d={g.d} fill="none" stroke="var(--t1)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {hp && <line x1={g.px(hp.t)} x2={g.px(hp.t)} y1="0" y2="100" stroke="var(--t2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* 標籤（HTML，字級固定 13px 以上） */}
        <span className="absolute text-fs-note num leading-none bg-page px-1" style={{ ...anchor(g.px(maxP.t)), top: `calc(${g.py(maxP.equity)}% - 22px)` }}>最高 {maxP.equity.toFixed(2)}</span>
        <span className="absolute text-fs-note num leading-none bg-page px-1" style={{ ...anchor(g.px(minP.t)), top: `calc(${g.py(minP.equity)}% + 6px)` }}>最低 {minP.equity.toFixed(2)}</span>
        <span className="absolute left-0 text-fs-note num leading-none text-text-s bg-page pr-1" style={{ top: `calc(${g.py(initial)}% + 4px)` }}>起始 {initial.toFixed(0)}</span>
      </div>
      <div className="flex justify-between text-text-s text-fs-note num mt-1"><span>{fmt(g.t0)}</span><span>最新 {last.equity.toFixed(2)}U</span><span>{fmt(g.t1)}</span></div>
    </div>
  );
}
