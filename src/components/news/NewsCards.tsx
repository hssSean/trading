'use client';
// 新聞的 UI 元件：方向標籤、單則、首頁「今日要聞」卡片。
import Link from 'next/link';
import type { NewsEntry, NewsLabel } from '@/lib/news/types';
import { ageText, homePicks } from '@/lib/news/view';
import { Card, CardTitle } from '@/components/s3/ui';

const DIR: Record<NewsLabel['direction'], [string, string]> = {
  bull: ['利多', 'text-up border-up/40 bg-up/10'],
  bear: ['利空', 'text-down border-down/40 bg-down/10'],
  neutral: ['中性', 'text-[#8A94A2] border-[#2A313B] bg-[#141A21]'],
};

export function DirTag({ label }: { label: NewsLabel | null }) {
  const [text, cls] = label ? DIR[label.direction] : ['判讀中', 'text-[#565E6B] border-[#2A313B] border-dashed'];
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <span className={`text-[10px] leading-4 px-1.5 rounded border ${cls}`}>{text}</span>
      {label?.impact === 'high' && <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B]" title="高影響" />}
    </span>
  );
}

export function NewsRow({ e, now, open = false, onToggle }: { e: NewsEntry; now: number; open?: boolean; onToggle?: () => void }) {
  const title = e.label?.titleZh ?? e.title;
  const coins = e.label?.coins.join('・');
  return (
    <div className="py-2 border-b border-[#141A21] last:border-0">
      <button onClick={onToggle} className="w-full text-left flex items-start gap-2" disabled={!onToggle} aria-expanded={onToggle ? open : undefined}>
        <DirTag label={e.label} />
        <span className="min-w-0 flex-1">
          <span className="block text-[#E8ECF1] text-xs leading-5">{title}</span>
          <span className="block text-[#565E6B] text-[10px] num">{[coins, e.source, ageText(now - e.publishedAt)].filter(Boolean).join('・')}</span>
        </span>
      </button>
      {open && (
        <div className="mt-1.5 ml-1 pl-2 border-l border-[#232B35] space-y-1">
          {e.label && <p className="text-[#B4BCC8] text-[11px] leading-5">{e.label.summaryZh}</p>}
          {e.label && <p className="text-[#565E6B] text-[10px] leading-4">{e.title}</p>}
          {!e.label && e.summary && <p className="text-[#8A94A2] text-[11px] leading-5">{e.summary}</p>}
          {/* 防禦：只有 http(s) 才渲染連結（擋 javascript:／data:） */}
          {/^https?:\/\//i.test(e.link) && (
            <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-accent text-[11px]">看原文 ›</a>
          )}
        </div>
      )}
    </div>
  );
}

export function TodayNewsCard({ entries, now }: { entries: NewsEntry[]; now: number }) {
  const picks = homePicks(entries, now);
  if (!picks.length) return null;
  return (
    <Card>
      <CardTitle title="今日要聞" right={<Link href="/news" className="text-accent text-[11px]">全部 ›</Link>} />
      <div className="mt-1">{picks.map((e) => <NewsRow key={e.id} e={e} now={now} />)}</div>
    </Card>
  );
}
