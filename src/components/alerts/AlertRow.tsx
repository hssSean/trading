'use client';
import Link from 'next/link';
import { SideBox, sgn, tone } from '@/components/paper/ui';
import { canEnter, left } from '@/lib/alerts/view';
import { KIND, holdText } from '@/lib/alerts/scan';
import type { Alert } from '@/lib/alerts/types';
import { coin, fmtT } from '@/components/s3/ui';

export const END: Record<string, string> = { win: '停利', loss: '停損', time: '時間到', manual: '自己出場', open: '進行中' };
/** 一張單一列，點進去看圖和算金額 */
export function AlertRow({ a, price, now, mode }: { a: Alert; price: number | null; now: number; mode: 'live' | 'run' | 'done' | 'muted' }) {
  const s = canEnter(a, price, now), r = a.mine?.r ?? a.r;
  const run = a.state === 'open' && price ? a.side * (price / (a.mine?.px ?? a.ref) - 1) / Math.abs(1 - a.stop / (a.mine?.px ?? a.ref)) : null;
  return (
    <Link href={`/alerts/${a.id}`} className="flex items-center gap-3 py-3 min-h-[64px] border-b border-hair last:border-b-0">
      <SideBox side={a.side} />
      <span className="min-w-0 flex-1">
        <span className="block text-fs-body-lg font-black leading-tight break-words">{coin(a.sym)}{a.hold && <span className="ml-2 align-middle inline-block px-2 leading-6 rounded-full border border-t1 text-fs-note font-bold">{KIND[a.hold.kind]}</span>}{a.tag && <span className="ml-1 align-middle inline-block px-2 leading-6 rounded-full border border-t1 text-fs-note font-bold">{a.tag}</span>}{a.test && <span className="text-fs-note font-bold">　測試</span>}</span>
        <span className="block text-text-s text-fs-note leading-snug">{a.name}・{fmtT(a.ts)}</span>
        {mode === 'live' && <span className={`block text-fs-body leading-snug font-bold ${s.go === 'ok' ? '' : 'text-text-s'}`}>{s.text}</span>}
        {mode === 'live' && a.hold && <span className="block text-text-s text-fs-note leading-snug">{holdText(a.hold)}</span>}
        {mode === 'live' && a.odds && <span className="block text-text-s text-fs-note leading-snug">回測勝率 {Math.round(a.odds.win)}%，賺 +{a.odds.avgWin.toFixed(1)}R／賠 −{Math.abs(a.odds.avgLoss).toFixed(1)}R</span>}
        {mode === 'muted' && <span className="block text-fs-note leading-snug">{a.muted}</span>}
      </span>
      <span className="shrink-0 text-right">
        {mode === 'live' && <><span className="block text-fs-note text-text-s">還剩</span><span className="block num font-black text-fs-body leading-tight">{left(a.validUntil - now)}</span></>}
        {mode === 'run' && <><span className={`block num font-black text-fs-body-lg leading-tight ${tone(run)}`}>{sgn(run, 2, 'R')}</span><span className="block text-fs-note text-text-s">{a.mine ? '你有進場' : '沒記進場'}</span></>}
        {(mode === 'done' || mode === 'muted') && <><span className={`block num font-black text-fs-body-lg leading-tight ${tone(r)}`}>{r == null ? '—' : sgn(r, 2, 'R')}</span><span className="block text-fs-note text-text-s">{END[a.mine?.r != null ? a.mine.state : a.state]}{a.mine?.r != null ? '・你的' : ''}</span></>}
      </span>
    </Link>
  );
}
