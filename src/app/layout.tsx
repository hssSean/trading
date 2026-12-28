import type { Metadata, Viewport } from 'next';
import '@/styles/tokens.css';
import './globals.css';
import { Noto_Sans_TC, Schibsted_Grotesk } from 'next/font/google';
import { Chrome } from '@/components/paper/Chrome';
import { StoreHydration } from '@/components/StoreHydration';
import { PriceFeed } from '@/components/PriceFeed';
import { VersionGate } from '@/components/VersionGate';

// 字型：Schibsted Grotesk（拉丁字母與數字）＋Noto Sans TC（中文），都只載 400／700／900
const grotesk = Schibsted_Grotesk({ weight: ['400', '700', '900'], subsets: ['latin'], display: 'swap', variable: '--font-grotesk' });
const tc = Noto_Sans_TC({ weight: ['400', '700', '900'], display: 'swap', preload: false, variable: '--font-tc', fallback: ['PingFang TC', 'Microsoft JhengHei', 'sans-serif'] });

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Crypto Trader',
  description: '加密貨幣交易信號分析 — SMC + SNR + RSI/MACD',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Crypto Trader',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#E7E4DF' }, { media: '(prefers-color-scheme: dark)', color: '#171513' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-TW">
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-touch-fullscreen" content="yes" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className={`${grotesk.variable} ${tc.variable} bg-page min-h-dvh font-sans`} suppressHydrationWarning>
        {/* 掛在 StoreHydration 外面：舊版偵測跟登入/資料載入無關，就算
            store 還在同步或同步失敗也該能提示更新。 */}
        <VersionGate />
        <StoreHydration>
          {/* Lives here, not in a page: price polling must survive navigation. */}
          <PriceFeed />
          <Chrome>{children}</Chrome>
        </StoreHydration>
      </body>
    </html>
  );
}
