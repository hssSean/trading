'use client';
// S3 頁面共用的格式化與小元件（首頁、訊號、帳本、紀錄）。
// 2026-12-13 視覺改版：配色、字級、圓角、間距統一用這裡的 token（globals.css 的 CSS 變數同一組）。
//   底 #0A0D11 → 卡片 #10151B（框 #1E252E）→ 卡片內列 #0C1015；
//   文字 主 #E8ECF1／次 #9AA4B2／輔 #6B7482（最小 10.5px）；多＝up 綠、空＝down 紅、功能色＝accent 薄荷。
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export const fmtR = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}R`);
export const fmtPct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}%`);
export const fmtU = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}U`);
export const fmtPx = (p: number | null | undefined) => (p == null || !Number.isFinite(p) || p === 0 ? '—' : p >= 1000 ? p.toFixed(1) : p >= 1 ? p.toFixed(4) : p.toPrecision(4));
export const fmtD = (t: number | null | undefined) => (t ? `${new Date(t).getMonth() + 1}/${new Date(t).getDate()}` : '—');
export const fmtT = (t: number | null | undefined) => {
  if (!t) return '—';
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** 倒數：1:02:03 */
export const fmtCountdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
/** 損益上色：正＝綠、負＝紅、0／無＝次要字色 */
export const color = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x === 0 ? 'text-t2' : x > 0 ? 'text-up' : 'text-down');
export const coin = (s: string) => s.replace(/USDT$/, '');
export const EXIT_LABEL: Record<string, string> = { stop: '止損', breakeven: '保本', trail: '移動止損', ema: '跌破 EMA20', time: '持有到期' };

export function Card({ children, accent = false, className = '' }: { children: ReactNode; accent?: boolean; className?: string }) {
  return (
    <div className={`bg-c1 border ${accent ? 'border-accent/35 shadow-[0_0_0_1px_rgba(45,212,191,0.06)]' : 'border-c-line'} rounded-2xl p-3.5 ${className}`}>
      {children}
    </div>
  );
}

export function CardTitle({ title, right, icon }: { title: string; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="flex items-center gap-1.5 text-t1 text-fs-body font-medium leading-5 min-w-0">
        {icon && <span className="text-t3 shrink-0">{icon}</span>}
        <span className="truncate">{title}</span>
      </p>
      {right && <div className="text-t3 text-fs-note num whitespace-nowrap">{right}</div>}
    </div>
  );
}

/** 一排數字；c 給數值時依正負上色，undefined 則用主字色 */
export function Stats({ items }: { items: [string, string, (number | null | undefined)?][] }) {
  return (
    <div className={`grid gap-2 mt-3 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}>
      {items.map(([k, v, c], i) => (
        <div key={`${k}-${i}`} className="min-w-0">
          <p className="text-t3 text-fs-caption-lg leading-4">{k}</p>
          <p className={`text-fs-lead leading-6 num break-words ${c === undefined ? 'text-t1' : color(c)}`}>{v}</p>
        </div>
      ))}
    </div>
  );
}

export function Row({ left, sub, right, rc, onClick, tag }: { left: ReactNode; sub: string; right: string; rc?: number | null; onClick?: () => void; tag?: ReactNode }) {
  return (
    <div onClick={onClick} className={`flex items-center justify-between gap-2 bg-c0 rounded-xl px-3 py-2.5 ${onClick ? 'active:bg-c2 cursor-pointer' : ''}`}>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-fs-label text-t1 leading-5">{tag}{left}</p>
        <p className="text-fs-caption-lg text-t3 truncate num">{sub}</p>
      </div>
      <p className={`text-fs-label whitespace-nowrap pl-2 num ${rc === undefined ? 'text-accent' : color(rc)}`}>{right}</p>
    </div>
  );
}

/** 多／空標籤：多＝綠、空＝紅（全站一致） */
export function Side({ side }: { side: 1 | -1 | number | null | undefined }) {
  const short = side === -1;
  return (
    <span className={`shrink-0 text-fs-caption leading-4 px-1 rounded border num ${short ? 'text-down border-down/40 bg-down/10' : 'text-up border-up/40 bg-up/10'}`}>
      {short ? '空' : '多'}
    </span>
  );
}

/** 小折線（例如累計 R）。values 至少 2 點；最後一點的正負決定顏色 */
export function Sparkline({ values, height = 32 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  const w = 100, h = height;
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const up = values[values.length - 1] >= 0;
  const stroke = up ? 'var(--up)' : 'var(--down)';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`累計 ${values[values.length - 1].toFixed(2)}R`}>
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="var(--hair-strong)" strokeWidth="0.6" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      <path d={`${d} L${w},${y(0)} L0,${y(0)} Z`} fill={stroke} opacity="0.10" />
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** 進度條：value / limit，超過 70% 轉黃、達到轉紅 */
export function Meter({ label, value, limit, fmt }: { label: string; value: number; limit: number; fmt: (v: number) => string }) {
  const r = limit > 0 ? Math.min(1, Math.max(0, value / limit)) : 0;
  const bar = r >= 1 ? 'bg-down' : r >= 0.7 ? 'bg-warn' : 'bg-accent/60';
  return (
    <div>
      <div className="flex justify-between text-fs-caption-lg num">
        <span className="text-t3">{label}</span>
        <span className="text-t2">{fmt(value)} / {fmt(limit)}</span>
      </div>
      <div className="h-1 bg-c-line rounded-full overflow-hidden mt-1">
        <div className={`h-full ${bar}`} style={{ width: `${r * 100}%` }} />
      </div>
    </div>
  );
}

export const Empty = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center gap-1.5 py-5 px-2">
    <Inbox size={20} strokeWidth={1.5} className="text-t3" />
    <p className="text-t3 text-fs-note-lg text-center leading-5">{text}</p>
  </div>
);

export const ErrorBox = ({ text }: { text: string }) => (
  <div className="bg-down/[0.06] border border-down/30 rounded-2xl p-3.5">
    <p className="text-down text-fs-label leading-5">{text}</p>
  </div>
);

/** 載入中：骨架卡片（不會跳版） */
export function Loading({ cards = 3 }: { cards?: number }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="載入中">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="bg-c1 border border-c-line rounded-2xl p-3.5 animate-pulse">
          <div className="h-3.5 w-2/5 bg-c2 rounded" />
          <div className="grid grid-cols-4 gap-2 mt-4">
            {[0, 1, 2, 3].map(j => <div key={j} className="h-6 bg-c2 rounded" />)}
          </div>
          <div className="h-2.5 w-3/5 bg-c2 rounded mt-3" />
        </div>
      ))}
    </div>
  );
}

export function PageHeader({ title, sub, back, right }: { title: string; sub?: ReactNode; back?: string; right?: ReactNode }) {
  const router = useRouter();
  return (
    <div className="sticky top-0 z-30 px-4 pt-14 pb-3 safe-top border-b border-c-line bg-page/90 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-t1 text-fs-h3 font-semibold tracking-wide">{title}</h1>
          {sub && <div className="text-t2 text-fs-note-lg mt-0.5 leading-4">{sub}</div>}
        </div>
        {right}
        {back && (
          <button onClick={() => router.push(back)} className="text-t2 text-fs-label px-3 py-1.5 border border-c-line rounded-full active:bg-c2 shrink-0">
            返回
          </button>
        )}
      </div>
    </div>
  );
}

/** 分段切換鈕 */
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`text-fs-label px-3 py-1.5 rounded-full border whitespace-nowrap transition-colors ${value === k ? 'border-accent/50 text-accent bg-accent/10' : 'border-c-line text-t2 active:bg-c2'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
