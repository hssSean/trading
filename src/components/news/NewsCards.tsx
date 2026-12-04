'use client';
// 新聞的 UI 元件：單則、首頁「今日要聞」卡片。不判讀，只顯示標題、來源、時間、摘要。
import Link from 'next/link';
import type { NewsItem } from '@/lib/news/types';
import { ageText, homePicks } from '@/lib/news/view';
import { Card, CardTitle } from '@/components/s3/ui';

export function NewsRow({ e, now, open = false, onToggle }: { e: NewsItem; now: number; open?: boolean; onToggle?: () => void }) {
  return (
    <div className="py-2 border-b border-[#141A21] last:border-0">
      <button onClick={onToggle} className="w-full text-left" disabled={!onToggle} aria-expanded={onToggle ? open : undefined}>
        <span className="block text-[#E8ECF1] text-xs leading-5">{e.title}</span>
        <span className="block text-[#565E6B] text-[10px] num">{e.source}・{ageText(now - e.publishedAt)}</span>
      </button>
      {open && (
        <div className="mt-1.5 ml-1 pl-2 border-l border-[#232B35] space-y-1">
          {e.summary && <p className="text-[#B4BCC8] text-[11px] leading-5">{e.summary}</p>}
          {/* 防禦：只有 http(s) 才渲染連結（擋 javascript:／data:） */}
          {/^https?:\/\//i.test(e.link) && (
            <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-accent text-[11px]">看原文 ›</a>
          )}
        </div>
      )}
    </div>
  );
}

export function TodayNewsCard({ items, now }: { items: NewsItem[]; now: number }) {
  const picks = homePicks(items, now);
  if (!picks.length) return null;
  return (
    <Card>
      <CardTitle title="今日要聞" right={<Link href="/news" className="text-accent text-[11px]">全部 ›</Link>} />
      <div className="mt-1">{picks.map((e) => <NewsRow key={e.id} e={e} now={now} />)}</div>
    </Card>
  );
}
