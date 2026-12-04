'use client';
// 市場新聞（docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md）。看盤資訊，不接策略、不判讀。
import { useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { NewsResp } from '@/lib/news/types';
import { NEWS_SOURCES } from '@/lib/news/sources';
import { DISCLAIMER, filterNews, newsHeaderText } from '@/lib/news/view';
import { NewsRow } from '@/components/news/NewsCards';
import { useNow } from '@/components/s3/HomeCards';
import { Card, Empty, ErrorBox, PageHeader, Seg } from '@/components/s3/ui';

const FILTERS: [string, string][] = [['all', '全部'], ...NEWS_SOURCES.map((s): [string, string] => [s.name, s.name])];

export default function NewsPage() {
  const { data, error, loading } = useS3Api<NewsResp>('/api/news', 120_000);
  const now = useNow(30_000);
  const [f, setF] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => (data ? filterNews(data.items, f) : []), [data, f]);

  return (
    <div className="min-h-screen bg-[#0A0D11] text-[#E8ECF1]">
      <PageHeader title="市場新聞" sub={data ? newsHeaderText(data.meta, now) : undefined} back="/" />
      <div className="px-3 py-3 space-y-2 pb-20">
        <Seg value={f} options={FILTERS} onChange={setF} />
        {loading && !data && <p className="text-[#565E6B] text-xs text-center py-8">載入中…</p>}
        {error && <ErrorBox text={error} />}
        {data && (
          <Card>
            {list.length === 0
              ? <Empty text={f === 'all' ? '還沒有新聞。抓取每 30 分鐘一次。' : '這個來源目前沒有新聞。'} />
              : list.map((e) => (
                <NewsRow key={e.id} e={e} now={now} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />
              ))}
          </Card>
        )}
        <p className="text-[#565E6B] text-[10px] leading-4 px-1 pt-1">{DISCLAIMER}</p>
      </div>
    </div>
  );
}
