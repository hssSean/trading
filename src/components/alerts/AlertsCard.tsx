'use client';
// 總覽和訊號頁最上面的入口：現在有幾張推薦單
import Link from 'next/link';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { useNow } from '@/components/s3/HomeCards';
import type { AlertsResp } from '@/lib/alerts/types';
import { KIND } from '@/lib/alerts/scan';
import { left } from '@/lib/alerts/view';
import { Section, SideBox } from '@/components/paper/ui';
import { coin } from '@/components/s3/ui';

export function AlertsCard() {
  const { data } = useS3Api<AlertsResp>('/api/alerts', 60_000), now = useNow(30_000);
  if (!data || (!data.rules.length && !data.alerts.length)) return null;   // 還沒放規則就不佔位置
  const live = data.alerts.filter(a => !a.muted && !a.test && a.state === 'open' && now < a.validUntil && !a.mine), run = data.alerts.filter(a => a.mine?.state === 'open').length;
  return (
    <Section title="推薦單" right={<Link href="/alerts" className="underline underline-offset-4 inline-flex items-center min-h-[32px]">全部 ›</Link>}>
      {live.length === 0 && <p className="text-fs-body">現在沒有，有的時候會通知你。{run ? `你有 ${run} 單在進行。` : ''}</p>}
      {live.slice(0, 3).map(a => (
        <Link key={a.id} href={`/alerts/${a.id}`} className="flex items-center gap-3 py-2 min-h-[56px] border-b border-hair last:border-b-0">
          <SideBox side={a.side} /><span className="min-w-0 flex-1"><span className="block text-fs-body-lg font-black leading-tight">{coin(a.sym)}</span><span className="block text-fs-note text-text-s">{a.hold ? `${KIND[a.hold.kind]}・` : ''}{a.name}{a.tag ? `・${a.tag}` : ''}</span></span>
          <span className="text-fs-body num text-right">還剩<b className="block">{left(a.validUntil - now)}</b></span>
        </Link>
      ))}
    </Section>
  );
}
