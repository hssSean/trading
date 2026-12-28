'use client';
// 全站外框：頁首、黏頂分頁、頁尾。登入頁只有內容。
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Masthead, TabBar } from './Shell';

export function Chrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login') return <main className="mx-auto w-full max-w-[520px] px-4 min-h-dvh flex flex-col justify-center">{children}</main>;
  return (
    <div className="mx-auto w-full max-w-[760px] px-4 min-h-dvh flex flex-col">
      <Masthead />
      <TabBar />
      <main className="flex-1 pb-16 paper-flat">{children}</main>
      <footer className="border-t border-hair py-6 text-text-s text-fs-note leading-[1.7]">
        本 App 僅供參考，不構成投資建議。紙上交易與測試網都不是真錢。
      </footer>
    </div>
  );
}
