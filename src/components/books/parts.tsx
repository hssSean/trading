'use client';
// 九本模擬帳共用的小塊：小曲線、提醒、一單的內容。
import { Entry, KV, PriceLine, gl, sgn, tone } from '@/components/paper/ui';
import { fmtD, fmtPx, fmtR, fmtT } from '@/components/s3/ui';
import type { Book, BookTrade, NineData } from '@/lib/books/types';
import { exitRule, staleHours } from '@/lib/books/view';

/** 小曲線：lo～hi 由外面給，九本用同一個刻度；虛線是起始資金 */
export function MiniCurve({ pts, lo, hi, base }: { pts: [number, number][]; lo: number; hi: number; base: number }) {
  const y = (v: number) => 2 + (1 - (v - lo) / (hi - lo)) * 36;
  const t0 = pts[0]?.[0] ?? 0, span = (pts[pts.length - 1]?.[0] ?? 1) - t0 || 1;
  const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${(((t - t0) / span) * 100).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="w-full h-10" aria-hidden>
      <line x1="0" x2="100" y1={y(base)} y2={y(base)} stroke="var(--t2)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      {pts.length > 1 && <path d={d} fill="none" stroke="var(--t1)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
    </svg>
  );
}

export function NineNotices({ d, now }: { d: NineData; now: number }) {
  const stale = staleHours(d, now);
  return (
    <>
      {d.test && <p role="alert" className="bg-sel-bg text-sel-fg rounded-card font-black text-fs-body p-4 mb-3">測試資料，不是真的模擬帳成績。</p>}
      {stale != null && <p className="font-bold text-fs-body mb-3">⚠ 已經 {Math.floor(stale / 24)} 天多沒有新資料（平常每晚更新），數字先別當最新。</p>}
      {d.warnings.map(w => <p key={w} className="font-bold text-fs-body mb-3">⚠ {w}</p>)}
    </>
  );
}

export function BookTradeEntry({ t, d, book }: { t: BookTrade; d: NineData; book: Book }) {
  const [u, mult] = t.b[book.key] ?? [0, 1];
  const info = d.strategies[t.s];
  const multText = mult !== 1 && book.showMult ? `${mult} 倍` : '';
  return (
    <Entry side={t.d} title={t.c} sub={[`${fmtD(t.ti)} ${info?.name ?? t.s}`, t.tag, multText, t.open ? '持有中' : ''].filter(Boolean).join('・')}
      value={sgn(t.R, 2, 'R')} value2={`${gl(u)} ${sgn(u, 2, 'U')}`} valueClass={tone(t.R)}>
      <p className="mb-1 font-bold">{t.d === 1 ? '做多' : '做空'} {t.c}，{fmtT(t.ti)} 進場，{t.open ? '還沒出場' : `${fmtT(t.to)} 出場`}。</p>
      {t.open && <p className="mb-1 text-text-s">現在的 R 和損益算到 {fmtT(d.until)} 的價格，已扣成本。</p>}
      <PriceLine stop={t.st} entry={t.pi} now={t.px} side={t.d} fmt={fmtPx} nowLabel={t.open ? '最新' : '出場'} />
      <h3 className="font-black text-fs-body-lg mt-3 mb-1">為什麼進場</h3>
      {t.why.map(l => <p key={l} className="mb-1">{l}</p>)}
      <h3 className="font-black text-fs-body-lg mt-3 mb-1">{t.open ? '什麼時候出場' : '怎麼出場'}</h3>
      <p className="mb-2">{t.open ? exitRule(d, t) : t.exit}</p>
      <KV items={[
        ['進場價', fmtPx(t.pi)],
        ['停損價', t.st == null ? '沒有停損' : fmtPx(t.st)],
        [t.open ? '最新價' : '出場均價', fmtPx(t.px)],
        ['這單 R', fmtR(t.R)],
        ['這本帳的損益', `${sgn(u, 2, 'U')}`],
        ...(mult !== 1 ? [['這本帳開的風險', `平常的 ${mult} 倍`] as [string, string]] : []),
      ]} />
    </Entry>
  );
}
