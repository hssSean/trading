'use client';
// 更多（新）：原首頁下半部（測試網帳戶、系統健康、全自動上線）＋通知、績效體檢、新聞、辦公室、舊版頁面、帳號和設定。
// 原本每個功能都要找得到：這頁是所有次要功能的入口。
import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { supabase } from '@/lib/supabase';
import type { OverviewResp } from '@/lib/s3s1/apiTypes';
import type { NewsResp } from '@/lib/news/types';
import { healthSummary, type StatusResp } from '@/lib/s3s1/statusView';
import { todaySummary } from '@/lib/s3s1/view';
import { usePriceStore } from '@/store/usePriceStore';
import { useEffect } from 'react';
import { AutopilotCard, HealthCard } from '@/components/s3/StatusCards';
import { LiveAccountCard, LivePositionCard, StatusStrip, TodayCard, useNow } from '@/components/s3/HomeCards';
import { TodayNewsCard } from '@/components/news/NewsCards';
import { Btn, MoneyTag, Note, Section } from '@/components/paper/ui';
import { Empty, ErrorBox, Loading, PageHeader } from '@/components/s3/ui';

const LINKS: { group: string; items: { href: string; title: string; text: string }[] }[] = [
  { group: '看盤與診斷', items: [
    { href: '/alerts', title: '推薦單', text: '有單的時候通知你，自己手動下單；看之前的結果、調通知。' },
    { href: '/health-check', title: '績效體檢', text: '上傳交易紀錄，用統計判斷獲利是可重複的優勢還是運氣（全部在你的裝置上算，不上傳）。' },
    { href: '/news', title: '市場新聞', text: '四個中文加密媒體，每 30 分鐘抓一次；只供參考，不接策略。' },
    { href: '/office', title: '辦公室', text: '像素畫的辦公室：每個策略模組一個座位，看誰在忙、誰在休息。' },
  ] },
  { group: '舊版頁面（舊策略，已停用，唯讀為主）', items: [
    { href: '/legacy', title: '舊首頁（自選幣與本地分析）', text: '幣種監控、掃描、個幣分析入口。' },
    { href: '/legacy/signals', title: '舊策略信號', text: '舊評分策略產生過的信號。' },
    { href: '/legacy/trades', title: '舊策略交易紀錄', text: '舊策略的歷史單、手動記錄與統計。' },
  ] },
  { group: '帳號和設定', items: [
    { href: '/settings', title: '設定', text: '手機推播、帳號、帳戶資金、信號強度、分析間隔、監控幣種、自動監控設定。' },
  ] },
];

export default function MorePage() {
  const router = useRouter();
  const status = useS3Api<StatusResp>('/api/s3/status', 120_000);
  const ov = useS3Api<OverviewResp>('/api/s3/overview', 60_000);
  const news = useS3Api<NewsResp>('/api/news', 300_000);
  const now = useNow(30_000);
  const setExtra = usePriceStore(s => s.setExtraSymbols);
  const d = ov.data;
  useEffect(() => { if (d) setExtra(d.positions.map(p => p.symbol)); }, [d, setExtra]);
  const today = useMemo(() => (d ? todaySummary(d.snapshot, d.signals, Date.now()) : null), [d]);
  const h = status.data ? healthSummary(status.data.health, status.data.now) : null;
  const nPos = d?.positions.length ?? 0;
  const headline = h || d
    ? `${h ? (h.level === 'ok' ? '系統沒有異常' : `系統有 ${h.items.length || 1} 項要看`) : '系統狀態讀取中'}，測試網目前持倉 ${nPos} 筆`
    : '讀取系統狀態中…';

  const logout = async () => { await supabase.auth.signOut(); router.replace('/login'); };

  return (
    <div>
      <PageHeader title={headline} sub="測試網帳戶、系統健康、全自動上線、通知、診斷、新聞、辦公室、舊版頁面，以及帳號和設定。" />
      {status.error && <ErrorBox text={status.error} />}
      <Section title="測試網帳戶" strong right={<MoneyTag kind="testnet" />}>
        <p className="text-fs-body leading-[1.7] mb-3">S3-A＋S3-B 在幣安<b>測試網</b>自動下單（EC2 上的常駐程式 live-runner）。測試網的錢不是真錢；這個畫面只能看，不能下單。</p>
        {ov.loading && !d && <Loading />}
        {ov.error && <ErrorBox text={ov.error} />}
        {d && today && (
          <div className="[&_section]:!bg-transparent [&_section]:!p-0 [&_section]:!mb-5 [&_section]:!rounded-none">
            <StatusStrip heartbeatAt={d.heartbeatAt} meta={d.meta} now={now} />
            <TodayCard today={today} now={now} btcExt={d.snapshot?.btcExt?.[String(today.X - 86_400_000)] ?? null} />
            <LiveAccountCard meta={d.meta} />
            <h3 className="font-black text-fs-body-lg mt-4 mb-1">持倉（{nPos}）</h3>
            {nPos === 0 ? <Empty text="目前沒有持倉。" /> : d.positions.map(p => <LivePositionCard key={p.symbol} p={p} />)}
          </div>
        )}
        <p className="mt-3"><Link href="/trades" className="underline underline-offset-4 text-fs-body">看測試網的每一筆單 ›</Link></p>
      </Section>
      {status.data && <HealthCard s={status.data} />}
      {status.data && <AutopilotCard s={status.data} />}
      <Section title="通知">
        <p className="text-fs-body leading-[1.7]">進場、止盈、加碼、移動止損、出場由 live-runner 當下推播；live-runner 停止或每日對帳不一致由伺服器推播。開啟、測試、關閉推播都在設定頁。</p>
        <div className="mt-3"><Btn href="/settings#push">設定手機推播</Btn></div>
      </Section>
      {news.data && <TodayNewsCard items={news.data.items} now={now} />}
      {LINKS.map(g => (
        <Section key={g.group} title={g.group}>
          <ul>
            {g.items.map(i => (
              <li key={i.href} className="border-b border-hair">
                <Link href={i.href} className="flex items-start justify-between gap-3 py-3 min-h-[44px]">
                  <span><span className="block text-fs-body-lg font-black">{i.title}</span><span className="block text-text-s text-fs-body leading-[1.6]">{i.text}</span></span>
                  <span aria-hidden className="text-fs-body-lg">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <Section title="帳號">
        <p className="text-fs-body mb-3">登出後要重新輸入 Email 與密碼。</p>
        <Btn danger onClick={logout}>登出</Btn>
        <Note className="mt-3">版本 {process.env.NEXT_PUBLIC_BUILD_SHA ? process.env.NEXT_PUBLIC_BUILD_SHA.slice(0, 7) : 'dev'}</Note>
      </Section>
    </div>
  );
}
