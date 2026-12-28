'use client';
// S3 頁面共用的格式化與小元件（首頁、訊號、帳本、紀錄）。
// 2026-12-13 視覺改版：配色、字級、圓角、間距統一用這裡的 token（globals.css 的 CSS 變數同一組）。
//   底 #0A0D11 → 卡片 #10151B（框 #1E252E）→ 卡片內列 #0C1015；
//   文字 主 #E8ECF1／次 #9AA4B2／輔 #6B7482（最小 10.5px）；多＝up 綠、空＝down 紅、功能色＝accent 薄荷。
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Empty as PaperEmpty, ErrorBox as PaperError, Loading as PaperLoading, Headline, Tabs, type MoneyKind } from '@/components/paper/ui';

export const minus = (str: string) => str.replace('-', '−');   // 負號用真正的減號，比較不會跟連字號混在一起
export const fmtR = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${minus(x.toFixed(d))}R`);
export const fmtPct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${minus(x.toFixed(d))}%`);
export const fmtU = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${minus(x.toFixed(d))}U`);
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
export const color = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x === 0 ? 'text-t1' : x > 0 ? 'text-up' : 'text-down');
export const coin = (s: string) => s.replace(/USDT$/, '');
export const EXIT_LABEL: Record<string, string> = { stop: '止損', breakeven: '保本', trail: '移動止損', ema: '跌破 EMA20', time: '持有到期' };

/** 區塊：沒有框，只有一條細線（accent＝粗線） */
export function Card({ children, accent = false, className = '' }: { children: ReactNode; accent?: boolean; className?: string }) {
  return <section className={`${accent ? 'border-t-2 border-t1' : 'border-t border-hair'} pt-5 pb-6 ${className}`}>{children}</section>;
}

/** 段標 23／900 */
export function CardTitle({ title, right }: { title: string; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 mb-3">
      <h2 className="text-fs-h2 font-black leading-tight min-w-0">{title}</h2>
      {right && <div className="text-text-s text-fs-note num text-right">{right}</div>}
    </div>
  );
}

/** 一排數字；c 給數值時依正負上色（數字本身一定帶正負號），undefined 則用主字色 */
export function Stats({ items }: { items: [string, string, (number | null | undefined)?][] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 mt-2">
      {items.map(([k, v, c], i) => (
        <div key={`${k}-${i}`} className="min-w-0">
          <p className="text-text-s text-fs-note leading-5">{k}</p>
          <p className={`text-fs-body-lg font-bold leading-7 num break-words ${c === undefined ? 'text-t1' : color(c)}`}>{v}</p>
        </div>
      ))}
    </div>
  );
}

export function Row({ left, sub, right, rc, onClick, tag }: { left: ReactNode; sub: string; right: string; rc?: number | null; onClick?: () => void; tag?: ReactNode }) {
  const body = (
    <>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-fs-body leading-[1.5]">{tag}{left}</p>
        <p className="text-fs-note text-text-s num leading-[1.5]">{sub}</p>
      </div>
      <p className={`text-fs-body font-bold whitespace-nowrap pl-3 num ${rc === undefined ? 'text-t1' : color(rc)}`}>{right}</p>
    </>
  );
  const cls = 'flex items-start justify-between gap-2 border-b border-hair py-3 min-h-[44px] w-full text-left';
  return onClick ? <button onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

/** 多空：文字「多／空」加外框（不只靠顏色） */
export function Side({ side }: { side: 1 | -1 | number | null | undefined }) {
  const short = side === -1;
  return (
    <span className={`shrink-0 text-fs-note leading-5 px-1.5 border font-bold ${short ? 'text-down border-down' : 'text-up border-up'}`}>
      {short ? '做空' : '做多'}
    </span>
  );
}

/** 小折線（例如累計 R）。values 至少 2 點 */
export function Sparkline({ values, height = 40 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  const w = 100, h = height;
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={`累計 ${values[values.length - 1].toFixed(2)}R`}>
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="var(--t2)" strokeWidth="0.6" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="var(--t1)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** 進度：value / limit，用一條細線，數字寫在上面 */
export function Meter({ label, value, limit, fmt }: { label: string; value: number; limit: number; fmt: (v: number) => string }) {
  const r = limit > 0 ? Math.min(1, Math.max(0, value / limit)) : 0;
  return (
    <div>
      <div className="flex justify-between text-fs-note num">
        <span className="text-text-s">{label}</span>
        <span>{fmt(value)} / {fmt(limit)}{r >= 1 ? '（已達上限）' : r >= 0.7 ? '（接近上限）' : ''}</span>
      </div>
      <div className="h-[3px] bg-hair mt-1"><div className="h-full bg-t1" style={{ width: `${r * 100}%` }} /></div>
    </div>
  );
}

export const Empty = PaperEmpty;
export const ErrorBox = PaperError;
export function Loading(_: { cards?: number }) { return <PaperLoading />; }

/** 每頁第一句：標題要用數字寫成白話句子；money 標示這頁是哪種錢 */
export function PageHeader({ title, sub, back, right, money }: { title: ReactNode; sub?: ReactNode; back?: string; right?: ReactNode; money?: MoneyKind }) {
  return (
    <div>
      {back && <div className="pt-3"><Link href={back} className="inline-flex items-center min-h-[44px] text-fs-body underline underline-offset-4">← 返回</Link></div>}
      <Headline sub={sub} money={money}>{title}</Headline>
      {right && <div className="pb-3">{right}</div>}
    </div>
  );
}

/** 文字分頁：選取＝白字加底線 */
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <Tabs value={value} options={options} onChange={onChange} />;
}
