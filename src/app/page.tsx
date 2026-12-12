'use client';
// 首頁：策略總覽（2026-12-13 改版）。最上面是每個策略的狀態（研究端每週檢查）、系統健康、全自動總開關；
// 下面是 S3 testnet 真倉（EC2 live-runner，停用前仍依規則跑），預設收起。
// 資料：/api/s3/status（總覽，60 秒）、/api/s3/overview（S3 真倉，30 秒）、/api/news。
import { useEffect, useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { OverviewResp } from '@/lib/s3s1/apiTypes';
import { todaySummary } from '@/lib/s3s1/view';
import { strategyBoard, type StatusResp } from '@/lib/s3s1/statusView';
import { useS3Store } from '@/store/useS3Store';
import { usePriceStore } from '@/store/usePriceStore';
import { StatusStrip, TodayCard, LiveAccountCard, LivePositionCard, useNow } from '@/components/s3/HomeCards';
import { StrategyBoardCard, HealthCard, AutopilotCard } from '@/components/s3/StatusCards';
import { Card, Empty, ErrorBox, PageHeader } from '@/components/s3/ui';
import type { NewsResp } from '@/lib/news/types';
import { TodayNewsCard } from '@/components/news/NewsCards';

export default function HomePage() {
  const status = useS3Api<StatusResp>('/api/s3/status', 60_000);
  const { data, error, loading } = useS3Api<OverviewResp>('/api/s3/overview', 30_000);
  const news = useS3Api<NewsResp>('/api/news', 300_000);   // 讀不到就不顯示卡片，不影響首頁
  const now = useNow();
  const setNav = useS3Store((s) => s.set);
  const setExtra = usePriceStore((s) => s.setExtraSymbols);
  const [showS3, setShowS3] = useState(false);

  // 今天只隨資料或換日改變，不必每秒重算
  const day = Math.floor(now / 86_400_000);
  const today = useMemo(
    () => (data ? todaySummary(data.snapshot, data.signals, Date.now()) : null),
    [data, day],
  );
  const rows = useMemo(() => (status.data ? strategyBoard(status.data) : []), [status.data]);
  const s3Retired = !!status.data?.retired?.s3a;

  useEffect(() => {
    if (!data || !today) return;
    setNav({ todayOpens: today.opened.length, openCount: data.positions.length });
    setExtra(data.positions.map(p => p.symbol));
  }, [data, today, setNav, setExtra]);

  // 有持倉就預設展開 S3 區塊（持倉要看得到）
  const hasPos = (data?.positions.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-[#0A0D11] text-[#E8ECF1]">
      <PageHeader title="策略總覽" sub="每個策略的狀態、系統健康與 S3 testnet 真倉" />
      <div className="px-3 py-3 space-y-2 pb-20">
        {status.loading && !status.data && <p className="text-[#565E6B] text-xs text-center py-6">載入中…</p>}
        {status.error && <ErrorBox text={status.error} />}
        {status.data && (
          <>
            <StrategyBoardCard rows={rows} pipelineAt={status.data.pipelineAt} />
            <div className="grid gap-2 sm:grid-cols-2">
              <HealthCard s={status.data} />
              <AutopilotCard s={status.data} />
            </div>
          </>
        )}
        {news.data && <TodayNewsCard items={news.data.items} now={now} />}

        <button onClick={() => setShowS3(v => !v)}
          className="w-full flex items-center justify-between text-left px-1 pt-3 pb-1">
          <span className="text-[#8A94A2] text-[11px]">S3 testnet 真倉（EC2）{s3Retired ? '・策略已淘汰，EC2 停用前仍依規則進場' : ''}</span>
          <span className="text-[#565E6B] text-[10px]">{showS3 || hasPos ? '收起' : '展開'}</span>
        </button>
        {(showS3 || hasPos) && (
          <>
            {loading && !data && <p className="text-[#565E6B] text-xs text-center py-6">載入中…</p>}
            {error && <ErrorBox text={error} />}
            {data && today && (
              <>
                <StatusStrip heartbeatAt={data.heartbeatAt} meta={data.meta} now={now} />
                <TodayCard today={today} now={now} btcExt={data.snapshot?.btcExt?.[String(today.X - 86_400_000)] ?? null} />
                <LiveAccountCard meta={data.meta} />
                <p className="text-[#565E6B] text-[10px] px-1 pt-2">持倉（{data.positions.length}）</p>
                {data.positions.length === 0 ? (
                  <Card><Empty text={'目前沒有持倉。'} /></Card>
                ) : (
                  data.positions.map(p => <LivePositionCard key={p.symbol} p={p} />)
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
