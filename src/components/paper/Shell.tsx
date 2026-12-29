'use client';
// 頁首（左：頁名；右：這頁是哪種錢的標示）與底部固定選單（五格，圖示加字，選到的整格反白）。
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeftRight, BookOpen, Ellipsis, Home, Radar } from 'lucide-react';
import { MoneyTag } from './ui';
import { useMoneyStore } from '@/store/useMoneyTag';

export const TABS = [
  { href: '/', label: '總覽', Icon: Home },
  { href: '/trades', label: '交易', Icon: ArrowLeftRight },
  { href: '/signals', label: '訊號', Icon: Radar },
  { href: '/ledgers', label: '策略', Icon: BookOpen },
  { href: '/more', label: '更多', Icon: Ellipsis },
] as const;

/** 哪個分頁亮起：舊網址與「更多」底下的頁面也要對到 */
export function activeTab(pathname: string): string {
  if (pathname === '/' || pathname.startsWith('/portfolio')) return '/';
  if (pathname.startsWith('/trades')) return '/trades';
  if (pathname.startsWith('/signals') || pathname.startsWith('/alerts')) return '/signals';
  if (pathname.startsWith('/ledgers') || pathname.startsWith('/strategies')) return '/ledgers';
  return '/more';   // /more、/settings、/legacy*、/health-check、/news、/office、/analysis
}

const NAMES: [string, string][] = [
  ['/legacy/signals', '舊版信號'], ['/legacy/trades', '舊版交易紀錄'], ['/legacy', '舊版首頁'], ['/analysis', '個幣分析'],
  ['/health-check', '績效體檢'], ['/settings', '設定'], ['/news', '新聞'], ['/office', '辦公室'], ['/more', '更多'],
  ['/alerts', '推薦單'], ['/trades', '交易'], ['/signals', '訊號'], ['/ledgers', '策略'], ['/strategies', '策略'],
];
export function pageName(pathname: string): string {
  if (pathname === '/' || pathname.startsWith('/portfolio')) return '總覽';
  return NAMES.find(([p]) => pathname.startsWith(p))?.[1] ?? '交易日報';
}

export function Header() {
  const pathname = usePathname();
  const kind = useMoneyStore(s => s.kind);
  return (
    <header className="flex items-center justify-between gap-3 pt-5 pb-3 safe-top">
      <h1 className="text-fs-h1 font-black leading-tight">{pageName(pathname)}</h1>
      {kind && <MoneyTag kind={kind} />}
    </header>
  );
}

export function BottomNav() {
  const cur = activeTab(usePathname());
  return (
    <nav aria-label="主要分頁" className="fixed bottom-0 inset-x-0 z-40 bg-card border-t border-hair pb-[env(safe-area-inset-bottom,0px)]">
      <ul className="mx-auto max-w-[760px] grid grid-cols-5">
        {TABS.map(({ href, label, Icon }) => {
          const on = cur === href;
          return (
            <li key={href}>
              <Link href={href} aria-current={on ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] text-fs-note ${on ? 'bg-sel-bg text-sel-fg font-black' : 'text-t1'}`}>
                <Icon size={22} strokeWidth={on ? 2.5 : 1.75} aria-hidden />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
