'use client';
// 全站外框：頁首、內容、底部固定選單。登入頁只有內容。
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { BottomNav, Header } from './Shell';

export function Chrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login') return <main className="mx-auto w-full max-w-[520px] px-4 min-h-dvh flex flex-col justify-center">{children}</main>;
  return (
    <div className="mx-auto w-full max-w-[760px] px-4 min-h-dvh flex flex-col">
      <Header />
      <main className="flex-1 pb-28 paper-flat">{children}</main>
      <BottomNav />
    </div>
  );
}
