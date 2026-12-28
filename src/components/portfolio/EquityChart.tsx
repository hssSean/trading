'use client';
// 資金曲線：x 軸是真實時間。手指（或滑鼠）按住左右移動，上方顯示那一刻的總資金。
import { useMemo, useRef, useState } from 'react';
import type { CurvePoint } from '@/lib/portfolio/build';
import { signed } from '@/lib/portfolio/metrics';

const W = 340, H = 140, PAD = 6;

export function EquityChart({ points, initial }: { points: CurvePoint[]; initial: number }) {
  const [hover, setHover] = useState<number | null>(null);   // 點的 index
  const ref = useRef<SVGSVGElement>(null);
  const g = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const lo = Math.min(initial, ...points.map(p => p.equity)), hi = Math.max(initial, ...points.map(p => p.equity));
    const span = hi - lo || 1, tspan = t1 - t0 || 1;
    const x = (t: number) => PAD + ((t - t0) / tspan) * (W - 2 * PAD);
    const y = (v: number) => H - PAD - ((v - lo) / span) * (H - 2 * PAD);
    // 階梯線：權益只在平倉那一刻變，中間是平的
    let d = `M${x(points[0].t).toFixed(1)},${y(points[0].equity).toFixed(1)}`;
    for (let i = 1; i < points.length; i++) d += ` H${x(points[i].t).toFixed(1)} V${y(points[i].equity).toFixed(1)}`;
    return { d, x, y, t0, t1, tspan, lo, hi };
  }, [points, initial]);

  if (!g) return <p className="text-t3 text-fs-label text-center py-10">這個區間還沒有已平倉的單，沒有曲線可畫。</p>;

  const last = points[points.length - 1];
  const up = last.equity >= points[0].equity;
  const stroke = up ? 'var(--up)' : 'var(--down)';
  const pick = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const t = g.t0 + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * g.tspan;
    let idx = 0;
    for (let i = 0; i < points.length; i++) if (points[i].t <= t) idx = i;
    setHover(idx);
  };
  const hp = hover != null ? points[hover] : null;
  const fmt = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <div>
      <div className="h-9 flex items-baseline justify-between num">
        {hp ? (
          <>
            <span className="text-t1 text-fs-h2">{hp.equity.toFixed(2)}U</span>
            <span className="text-t2 text-fs-note-lg">{fmt(hp.t)}　較起始 <span className={hp.equity >= initial ? 'text-up' : 'text-down'}>{signed(hp.equity - initial, 2, 'U')}</span></span>
          </>
        ) : <span className="text-t3 text-fs-note-lg">按住曲線左右滑，看某一刻的總資金</span>}
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto touch-none select-none" role="img"
        aria-label={`資金曲線，最新 ${last.equity.toFixed(2)}U`}
        onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); pick(e.clientX); }}
        onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') pick(e.clientX); }}
        onPointerUp={() => setHover(null)} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)}>
        <line x1={PAD} x2={W - PAD} y1={g.y(initial)} y2={g.y(initial)} stroke="var(--hair-strong)" strokeWidth="1" strokeDasharray="3 3" />
        <path d={`${g.d} V${g.y(g.lo)} H${g.x(points[0].t)} Z`} fill={stroke} opacity="0.08" />
        <path d={g.d} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
        {hp && (<>
          <line x1={g.x(hp.t)} x2={g.x(hp.t)} y1={PAD} y2={H - PAD} stroke="var(--t2)" strokeWidth="1" />
          <circle cx={g.x(hp.t)} cy={g.y(hp.equity)} r="4" fill={stroke} stroke="#0A0D11" strokeWidth="1.5" />
        </>)}
      </svg>
      <div className="flex justify-between text-t3 text-fs-caption-lg num mt-1">
        <span>{fmt(g.t0)}</span><span>虛線 = 起始 {initial.toFixed(0)}U</span><span>{fmt(g.t1)}</span>
      </div>
    </div>
  );
}
