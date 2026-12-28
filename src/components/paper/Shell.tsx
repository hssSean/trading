'use client';
// 頁首（交易日報＋日期＋紙上交易標示＋雙線）與黏在頂端的文字分頁。沒有底部選單。
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MoneyTag } from './ui';

export const TABS = [
  { href: '/', label: '總覽' },
  { href: '/trades', label: '交易' },
  { href: '/signals', label: '訊號' },
  { href: '/ledgers', label: '策略' },
  { href: '/more', label: '更多' },
] as const;

/** 哪個分頁亮起：舊網址與「更多」底下的頁面也要對到 */
export function activeTab(pathname: string): string {
  if (pathname === '/' || pathname.startsWith('/portfolio')) return '/';
  if (pathname.startsWith('/trades')) return '/trades';
  if (pathname.startsWith('/signals')) return '/signals';
  if (pathname.startsWith('/ledgers') || pathname.startsWith('/strategies')) return '/ledgers';
  return '/more';   // /more、/settings、/legacy*、/health-check、/news、/office、/analysis
}

export function Masthead() {
  const [date, setDate] = useState('');
  useEffect(() => {
    const d = new Date();
    setDate(d.toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }));
  }, []);
  return (
    <div className="pt-5 safe-top">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <p className="text-fs-h1 font-black leading-none tracking-wide">交易日報</p>
        <p className="text-fs-body text-text-s num" suppressHydrationWarning>{date || ' '}</p>
      </div>
      <div className="mt-3"><MoneyTag kind="paper" /></div>
      <div className="mt-3 border-t border-t1" />
      <div className="mt-[3px] border-t border-t1" />
    </div>
  );
}

export function TabBar() {
  const pathname = usePathname();
  const cur = activeTab(pathname);
  return (
    <nav aria-label="主要分頁" className="sticky top-0 z-40 bg-page border-b border-hair">
      <ul className="flex items-stretch justify-between">
        {TABS.map(t => {
          const on = cur === t.href;
          return (
            <li key={t.href} className="flex-1">
              <Link href={t.href} aria-current={on ? 'page' : undefined}
                className={`flex items-center justify-center min-h-[48px] text-fs-body border-b-[3px] ${on ? 'border-t1 text-t1 font-black' : 'border-transparent text-text-s'}`}>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
