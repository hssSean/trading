'use client';
// 資金曲線：標籤全部放在右邊的欄位裡（最高、起始、最低），不會壓到線或其他字。按住左右滑看某一刻的數字。
import { useMemo, useRef, useState } from 'react';
import type { CurvePoint } from '@/lib/portfolio/build';
import { signed } from '@/lib/portfolio/metrics';

const H = 200;        // 線圖高度（px）
const LABEL_W = 96;   // 右邊標籤欄寬度（px）
const GAP = 38;       // 兩個標籤之間至少隔開的高度（兩行字）

export function EquityCurve({ points, initial }: { points: CurvePoint[]; initial: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const g = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const vals = points.map(p => p.equity);
    const lo = Math.min(initial, ...vals), hi = Math.max(initial, ...vals);
    const span = hi - lo || 1, tspan = t1 - t0 || 1;
    const px = (t: number) => ((t - t0) / tspan) * 100;
    const py = (v: number) => 12 + (1 - (v - lo) / span) * 76;     // %（上下留白）
    let d = `M${px(points[0].t).toFixed(2)},${py(points[0].equity).toFixed(2)}`;
    for (let i = 1; i < points.length; i++) d += ` H${px(points[i].t).toFixed(2)} V${py(points[i].equity).toFixed(2)}`;
    const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
    // 右邊標籤：依高度排序，太近的往下推開
    const labels = [
      { k: '最高', v: points[iMax].equity, y: py(points[iMax].equity) * H / 100 },
      { k: '起始', v: initial, y: py(initial) * H / 100 },
      { k: '最低', v: points[iMin].equity, y: py(points[iMin].equity) * H / 100 },
    ].sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < GAP) labels[i].y = labels[i - 1].y + GAP;
    // 超出底部時從最下面往上收，只推開擠到的，最上面的標籤才不會蓋到上方的說明字
    let lim = H - 20;
    for (let i = labels.length - 1; i >= 0; i--) { labels[i].y = Math.min(labels[i].y, lim); lim = labels[i].y - GAP; }
    return { d, px, py, t0, t1, tspan, iMax, iMin, labels };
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

  return (
    <div>
      <p className="text-fs-body min-h-[28px] num">
        {hp ? <><b>{hp.equity.toFixed(2)}U</b>　{fmt(hp.t)}　較起始 {signed(hp.equity - initial, 2, 'U')}（{hp.equity >= initial ? '賺' : '虧'}）</>
          : <span className="text-text-s">按住曲線左右滑，看某一刻的總資金</span>}
      </p>
      <div className="flex" style={{ height: H }}>
        <div ref={ref} className="relative flex-1 touch-none select-none" role="img"
          aria-label={`資金曲線：起始 ${initial}，最高 ${maxP.equity.toFixed(2)}，最低 ${minP.equity.toFixed(2)}，最新 ${last.equity.toFixed(2)}`}
          onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); pick(e.clientX); }}
          onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') pick(e.clientX); }}
          onPointerUp={() => setHover(null)} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
            <line x1="0" x2="100" y1={g.py(initial)} y2={g.py(initial)} stroke="var(--t2)" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            <path d={g.d} fill="none" stroke="var(--t1)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            {hp && <line x1={g.px(hp.t)} x2={g.px(hp.t)} y1="0" y2="100" stroke="var(--t2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          </svg>
          {[maxP, minP].map((p, i) => (
            <span key={i} className="absolute w-3 h-3 rounded-full bg-sel-bg -translate-x-1/2 -translate-y-1/2" style={{ left: `${g.px(p.t)}%`, top: `${g.py(p.equity)}%` }} />
          ))}
        </div>
        <div className="relative shrink-0" style={{ width: LABEL_W }}>
          {g.labels.map(l => (
            <p key={l.k} className="absolute left-2 -translate-y-1/2 num text-fs-note leading-tight whitespace-nowrap" style={{ top: l.y }}>
              <span className="text-text-s">{l.k}</span><br /><b>{l.v.toFixed(2)}</b>
            </p>
          ))}
        </div>
      </div>
      <div className="flex justify-between text-text-s text-fs-note num mt-1 pr-[96px]"><span>{fmt(g.t0)}</span><span>{fmt(g.t1)}</span></div>
    </div>
  );
}
