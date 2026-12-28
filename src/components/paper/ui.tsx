'use client';
// 報紙版面的共用元件：沒有卡片、圓角、陰影，用細線分段。顏色只用 tokens（底／面／字／次要字／線／賺／虧）。
// 三種錢的標示：紙上＝虛線框、測試網＝實線框、真錢＝白底黑字。
import { useState, type ReactNode } from 'react';

export type MoneyKind = 'paper' | 'testnet' | 'real';
const MONEY: Record<MoneyKind, { text: string; cls: string }> = {
  paper: { text: '紙上交易，不是真錢', cls: 'border border-dashed border-t1 text-t1' },
  testnet: { text: '測試網，不是真錢', cls: 'border border-t1 text-t1' },
  real: { text: '真錢', cls: 'bg-t1 text-page font-black border border-t1' },
};
export function MoneyTag({ kind, text, className = '' }: { kind: MoneyKind; text?: string; className?: string }) {
  const m = MONEY[kind];
  return <span className={`inline-block px-2 text-fs-note leading-6 whitespace-nowrap ${m.cls} ${className}`}>{text ?? m.text}</span>;
}

/** 每頁第一句：用數字寫成的白話標題 */
export function Headline({ children, sub, money }: { children: ReactNode; sub?: ReactNode; money?: MoneyKind }) {
  return (
    <header className="pt-5 pb-4">
      {/* 頁首已經固定標示「紙上交易，不是真錢」；只有測試網／真錢的頁面再多標一次 */}
      {money && money !== 'paper' && <div className="mb-3"><MoneyTag kind={money} /></div>}
      <h1 className="text-fs-h1 font-black leading-[1.2] break-words [text-wrap:balance]">{children}</h1>
      {sub && <p className="text-text-s text-fs-body mt-2 leading-[1.6]">{sub}</p>}
    </header>
  );
}

/** 段落：段標 23／900，上面一條細線 */
export function Section({ title, right, children, id, strong = false }: { title?: ReactNode; right?: ReactNode; children: ReactNode; id?: string; strong?: boolean }) {
  return (
    <section id={id} className={`${strong ? 'border-t-2 border-t1' : 'border-t border-hair'} pt-5 pb-6`}>
      {(title || right) && (
        <div className="flex items-baseline justify-between gap-3 mb-3">
          {title && <h2 className="text-fs-h2 font-black leading-tight">{title}</h2>}
          {right && <div className="text-fs-note text-text-s num text-right">{right}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Lead({ children }: { children: ReactNode }) {
  return <p className="text-fs-body-lg leading-[1.75]">{children}</p>;
}
export function Note({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-text-s text-fs-note leading-[1.6] ${className}`}>{children}</p>;
}

/** 文字分頁／篩選：選取＝白字加底線；可換行，窄螢幕不橫向捲動 */
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-0" role="tablist" aria-label={label}>
      {label && <span className="text-text-s text-fs-note mr-1">{label}</span>}
      {options.map(([k, text]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`min-h-[44px] px-0.5 text-fs-body border-b-2 ${value === k ? 'border-t1 text-t1 font-black' : 'border-transparent text-text-s'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Btn({ children, onClick, disabled, href, danger, className = '', type = 'button' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; href?: string; danger?: boolean; className?: string; type?: 'button' | 'submit' }) {
  const cls = `inline-flex items-center justify-center min-h-[44px] px-4 border-2 ${danger ? 'border-down text-down' : 'border-t1 text-t1'} font-black text-fs-body active:opacity-70 disabled:opacity-40 ${className}`;
  if (href) return <a href={href} className={cls}>{children}</a>;
  return <button type={type} onClick={onClick} disabled={disabled} className={cls}>{children}</button>;
}

/** 賺虧一定有字：賺／虧／平，加上正負號 */
export const gl = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x === 0 ? '平' : x > 0 ? '賺' : '虧');
export const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x === 0 ? 'text-t1' : x > 0 ? 'text-up' : 'text-down');
/** 帶號數字：+1.23／−0.50（真正的減號） */
export function sgn(x: number | null | undefined, d = 2, unit = ''): string {
  if (x == null || !Number.isFinite(x)) return '—';
  const s = Math.abs(x).toFixed(d);
  return `${x > 0 ? '+' : x < 0 && Number(s) !== 0 ? '−' : ''}${s}${unit}`;
}
/** 「賺 +5.00U」這種：字＋號＋顏色 */
export function Gain({ v, d = 2, unit = '', bold = true }: { v: number | null | undefined; d?: number; unit?: string; bold?: boolean }) {
  if (v == null || !Number.isFinite(v)) return <span className="text-text-s">—</span>;
  return <span className={`num ${tone(v)} ${bold ? 'font-bold' : ''}`}>{gl(v)} {sgn(v, d, unit)}</span>;
}

/** 一句話一列（可展開）：左邊是句子，右邊是數字 */
export function Entry({ sentence, value, valueClass = '', children, defaultOpen = false }: { sentence: ReactNode; value?: ReactNode; valueClass?: string; children?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-hair">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full text-left flex items-start justify-between gap-4 py-3 min-h-[44px]">
        <span className="text-fs-body leading-[1.6] min-w-0 break-words">{sentence}</span>
        <span className="flex items-baseline gap-2 shrink-0">
          {value != null && <span className={`num font-bold text-fs-body whitespace-nowrap ${valueClass}`}>{value}</span>}
          <span aria-hidden className="text-text-s text-fs-note">{open ? '收' : '開'}</span>
        </span>
      </button>
      {open && children && <div className="pb-4 pt-1 text-fs-body leading-[1.7]">{children}</div>}
    </div>
  );
}

/** 止損—進場—現價 的一條線，標出三個價位（價位低在左、高在右；標籤上下交錯避免重疊） */
export function PriceLine({ stop, entry, now, side, fmt, nowLabel = '現價' }: { stop: number | null; entry: number; now: number | null; side: 1 | -1; fmt: (n: number) => string; nowLabel?: string }) {
  const pts = [...(stop != null ? [{ k: '止損', v: stop }] : []), { k: '進場', v: entry }, ...(now != null ? [{ k: nowLabel, v: now }] : [])];
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  const span = hi - lo || 1;
  const pos = (v: number) => 6 + ((v - lo) / span) * 88;
  const sorted = [...pts].sort((a, b) => a.v - b.v);
  return (
    <div className="my-3" role="img" aria-label={`價位：${pts.map(p => `${p.k} ${fmt(p.v)}`).join('，')}`}>
      <div className="relative h-24">
        <div className="absolute left-0 right-0 top-1/2 border-t border-t1" />
        {sorted.map((p, i) => {
          const up = i % 2 === 0;
          return (
            <div key={p.k} className="absolute -translate-x-1/2 text-center" style={{ left: `${pos(p.v)}%`, top: up ? 0 : '50%', height: '50%' }}>
              {up ? (
                <div className="flex flex-col items-center justify-end h-full"><span className="text-fs-note leading-tight whitespace-nowrap"><b>{p.k}</b></span><span className="text-fs-note num leading-tight whitespace-nowrap">{fmt(p.v)}</span><span className="block h-3 border-l border-t1" /></div>
              ) : (
                <div className="flex flex-col items-center"><span className="block h-3 border-l border-t1" /><span className="text-fs-note leading-tight whitespace-nowrap"><b>{p.k}</b></span><span className="text-fs-note num leading-tight whitespace-nowrap">{fmt(p.v)}</span></div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-text-s text-fs-note">{side === 1 ? '做多：往右（價格高）是賺，往左碰到止損就出場。' : '做空：往左（價格低）是賺，往右碰到止損就出場。'}</p>
    </div>
  );
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-fs-body">
      {items.map(([k, v]) => (<div key={k} className="contents"><dt className="text-text-s">{k}</dt><dd className="num text-right break-words">{v}</dd></div>))}
    </dl>
  );
}

export const Empty = ({ text }: { text: string }) => <p className="text-text-s text-fs-body py-4 border-b border-hair">{text}</p>;
export const ErrorBox = ({ text }: { text: string }) => (
  <p role="alert" className="border-2 border-down text-down font-bold text-fs-body px-3 py-3 my-3">⚠ 出錯了：{text}</p>
);
export function Loading({ lines = 4 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="讀取中" className="py-4">
      <p className="text-text-s text-fs-body mb-3">讀取中…</p>
      {Array.from({ length: lines }, (_, i) => <div key={i} className="h-[1px] bg-hair my-5" />)}
    </div>
  );
}
