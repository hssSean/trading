'use client';
// 方格紙版面的共用元件：白卡片（圓角 14、沒有陰影和外框）、黑底白字的選取、圓角 10 的按鈕。顏色只用 tokens（淺色／深色跟著手機系統）。
// 三種錢的標示：紙上＝虛線圓角標、測試網＝實線圓角標、真錢＝白底黑字。每頁只標一次（頁首右上角，或該區塊自己的標）。
import { useState, type ReactNode } from 'react';

export type MoneyKind = 'paper' | 'testnet' | 'real';
const MONEY: Record<MoneyKind, { text: string; cls: string }> = {
  paper: { text: '紙上交易，不是真錢', cls: 'border border-dashed border-t1 text-t1' },
  testnet: { text: '測試網，不是真錢', cls: 'border border-t1 text-t1' },
  real: { text: '真錢', cls: 'bg-white text-black font-black border border-black' },
};
export function MoneyTag({ kind, text, className = '' }: { kind: MoneyKind; text?: string; className?: string }) {
  const m = MONEY[kind];
  return <span className={`inline-block px-3 text-fs-note leading-7 whitespace-nowrap rounded-full ${m.cls} ${className}`}>{text ?? m.text}</span>;
}

/** 每頁第一句：用數字寫成的白話標題（一行說明；頁名在頁首） */
export function Headline({ children, sub }: { children: ReactNode; sub?: ReactNode; money?: MoneyKind }) {
  return (
    <header className="pb-3">
      <p className="text-fs-body-lg font-bold leading-[1.5] break-words [text-wrap:balance]">{children}</p>
      {sub && <p className="text-text-s text-fs-body mt-1 leading-[1.6]">{sub}</p>}
    </header>
  );
}

/** 卡片：白底、圓角 14、沒有陰影與外框；grid＝方格紙紋（只給紙上帳的總資金與資金曲線） */
export function Section({ title, right, children, id, grid = false, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; id?: string; strong?: boolean; grid?: boolean; className?: string }) {
  return (
    <section id={id} className={`bg-card rounded-card p-4 mb-3 ${grid ? 'grid-paper' : ''} ${className}`}>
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
  return <p className="text-fs-body leading-[1.7]">{children}</p>;
}
export function Note({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-text-s text-fs-note leading-[1.6] ${className}`}>{children}</p>;
}

/** 篩選：圓角 10 的按鈕，選到的黑底白字，高 44；可換行 */
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 my-1.5" role="tablist" aria-label={label}>
      {label && <span className="text-text-s text-fs-note w-full">{label}</span>}
      {options.map(([k, text]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`min-h-[44px] px-4 rounded-ctl text-fs-body ${value === k ? 'bg-sel-bg text-sel-fg font-black' : 'bg-page text-t1'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Btn({ children, onClick, disabled, href, danger, className = '', type = 'button' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; href?: string; danger?: boolean; className?: string; type?: 'button' | 'submit' }) {
  const cls = `inline-flex items-center justify-center min-h-[44px] px-5 rounded-ctl font-black text-fs-body active:opacity-70 disabled:opacity-40 ${danger ? 'bg-down text-sel-fg' : 'bg-sel-bg text-sel-fg'} ${className}`;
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
export function Gain({ v, d = 2, unit = '', bold = true }: { v: number | null | undefined; d?: number; unit?: string; bold?: boolean }) {
  if (v == null || !Number.isFinite(v)) return <span className="text-text-s">—</span>;
  return <span className={`num ${tone(v)} ${bold ? 'font-bold' : ''}`}>{gl(v)} {sgn(v, d, unit)}</span>;
}

/** 左邊 44px 方塊：多＝框線，空＝黑底 */
export function SideBox({ side }: { side: 1 | -1 }) {
  return (
    <span aria-label={side === 1 ? '做多' : '做空'}
      className={`shrink-0 w-11 h-11 rounded-ctl flex items-center justify-center text-fs-body-lg font-black ${side === 1 ? 'border-2 border-t1 text-t1' : 'bg-sel-bg text-sel-fg'}`}>
      {side === 1 ? '多' : '空'}
    </span>
  );
}

/** 一單一列：左 44px 方塊、中間幣名＋策略、右邊 R 與賺虧多少 U；點開看細節 */
export function Entry({ side, title, sub, value, value2, valueClass = '', children, defaultOpen = false }: { side: 1 | -1; title: ReactNode; sub?: ReactNode; value?: ReactNode; value2?: ReactNode; valueClass?: string; children?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-hair last:border-b-0">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full text-left flex items-center gap-3 py-3 min-h-[60px]">
        <SideBox side={side} />
        <span className="min-w-0 flex-1">
          <span className="block text-fs-body-lg font-black leading-tight truncate">{title}</span>
          {sub && <span className="block text-text-s text-fs-note leading-snug truncate">{sub}</span>}
        </span>
        <span className="shrink-0 text-right">
          {value != null && <span className={`block num font-black text-fs-body-lg leading-tight ${valueClass}`}>{value}</span>}
          {value2 != null && <span className={`block num text-fs-note leading-snug ${valueClass}`}>{value2}</span>}
        </span>
      </button>
      {open && children && <div className="pb-4 text-fs-body leading-[1.7]">{children}</div>}
    </div>
  );
}

/** 止損—進場—現價 的橫條：灰色軌道、進場刻度、現價標記，賺的那段用賺色、虧的那段用虧色 */
export function PriceLine({ stop, entry, now, side, fmt, nowLabel = '現價' }: { stop: number | null; entry: number; now: number | null; side: 1 | -1; fmt: (n: number) => string; nowLabel?: string }) {
  const pts = [...(stop != null ? [{ k: '止損', v: stop }] : []), { k: '進場', v: entry }, ...(now != null ? [{ k: nowLabel, v: now }] : [])];
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  const span = hi - lo || 1;
  const pos = (v: number) => 6 + ((v - lo) / span) * 88;
  const sorted = [...pts].sort((a, b) => a.v - b.v);
  const profit = now != null ? side * (now - entry) >= 0 : null;
  const a = now != null ? Math.min(pos(entry), pos(now)) : null, w = now != null ? Math.abs(pos(now) - pos(entry)) : 0;
  return (
    <div className="my-3" role="img" aria-label={`價位：${pts.map(p => `${p.k} ${fmt(p.v)}`).join('，')}`}>
      <div className="relative h-[92px]">
        <div className="absolute left-0 right-0 top-1/2 -mt-[3px] h-[6px] rounded-full bg-hair" />
        {a != null && w > 0 && <div className={`absolute top-1/2 -mt-[3px] h-[6px] rounded-full ${profit ? 'bg-up' : 'bg-down'}`} style={{ left: `${a}%`, width: `${w}%` }} />}
        {sorted.map((p, i) => {
          const up = i % 2 === 0;
          return (
            <div key={p.k} className="absolute -translate-x-1/2 text-center" style={{ left: `${pos(p.v)}%`, top: up ? 0 : '50%', height: '50%' }}>
              {up ? (
                <div className="flex flex-col items-center justify-end h-full"><span className="text-fs-note leading-tight whitespace-nowrap font-bold">{p.k}</span><span className="text-fs-note num leading-tight whitespace-nowrap">{fmt(p.v)}</span><span className="block h-3 w-[2px] bg-t1" /></div>
              ) : (
                <div className="flex flex-col items-center"><span className="block h-3 w-[2px] bg-t1" /><span className="text-fs-note leading-tight whitespace-nowrap font-bold">{p.k}</span><span className="text-fs-note num leading-tight whitespace-nowrap">{fmt(p.v)}</span></div>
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 text-fs-body">
      {items.map(([k, v]) => (<div key={k} className="contents"><dt className="text-text-s py-1.5 border-b border-hair">{k}</dt><dd className="num text-right break-words py-1.5 border-b border-hair">{v}</dd></div>))}
    </dl>
  );
}

export const Empty = ({ text }: { text: string }) => <p className="text-text-s text-fs-body py-4">{text}</p>;
export const ErrorBox = ({ text }: { text: string }) => (
  <p role="alert" className="bg-card rounded-card text-down font-bold text-fs-body p-4 mb-3">⚠ 出錯了：{text}</p>
);
export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="讀取中" className="bg-card rounded-card p-4 mb-3">
      <p className="text-text-s text-fs-body mb-3">讀取中…</p>
      {Array.from({ length: lines }, (_, i) => <div key={i} className="h-3 rounded bg-hair my-3" style={{ width: `${90 - i * 18}%` }} />)}
    </div>
  );
}
