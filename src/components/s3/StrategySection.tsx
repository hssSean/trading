'use client';
// 設定頁最上方的「策略」區：S3-A＋S3-B 真倉的模式與停用狀態、規則摘要、月報指令。
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { OverviewResp } from '@/lib/s3s1/apiTypes';
import { HEARTBEAT_STALE_MS } from '@/lib/s3s1/view';
import { LEGS, LEG_KEYS, legMeta } from '@/engine/s3aLive';
import { fmtT } from './ui';

export function StrategySection() {
  const { data, error } = useS3Api<OverviewResp>('/api/s3/overview');
  const meta = data?.meta ?? {};
  const alive = data?.heartbeatAt != null && data.now - data.heartbeatAt < HEARTBEAT_STALE_MS;
  const rows: [string, string, string?][] = [
    ['live-runner', data ? (alive ? '運作中' : `沒在跑${data.heartbeatAt ? `（最後 ${fmtT(data.heartbeatAt)}）` : ''}`) : '—', data ? (alive ? '' : 'text-down font-black') : undefined],
    ['模式', meta.mode === 'dry' ? 'DRY RUN（只印不下單）' : meta.mode === 'live' ? '測試網下單中（不是真錢）' : '—'],
    ...LEG_KEYS.map(k => { const h = legMeta(meta, k).halted; return [`${LEGS[k].name} 狀態`, h ? `⛔ 已停用：${h}` : '正常', h ? 'text-down' : undefined] as [string, string, string?]; }),
  ];
  return (
    <section className="bg-card rounded-card p-4 mb-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="text-fs-h2 font-black">測試網策略（S3-A＋S3-B）</h2>
        <span className="text-fs-note leading-7 px-3 rounded-full border border-t1 whitespace-nowrap">測試網，不是真錢</span>
      </div>
      {error && <p className="text-down text-fs-body mb-2">⚠ {error}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-fs-body num">
        {rows.map(([k, v, cls]) => (
          <div key={k} className="contents"><dt className="text-text-s">{k}</dt><dd className={`text-right ${cls ?? ''}`}>{v}</dd></div>
        ))}
      </dl>
      <ul className="text-fs-body leading-[1.7] mt-3 space-y-1 list-disc pl-5">
        <li>日線唐奇安 20 日突破＋分數 = 2 才做；只做多</li>
        <li>每天台灣 08:00–10:00 進場；持倉每 15 秒檢查</li>
        <li>S3-A：每筆 4%、風險加總 ≤ 20%；S3-B：每筆 3%、+1R 加碼一份</li>
        <li>同一個測試網帳戶：同幣合併成一個部位、共用止損，出場依成交分帳</li>
        <li>+1R 平 1/3（加碼也在 +1R）後止損移到保本；之後用 10 日低點移動止損</li>
        <li>停用：S3-A 回撤 &gt; 35% 或連虧 7；S3-B 回撤 &gt; 40% 或連虧 15</li>
      </ul>
      <p className="text-text-s text-fs-note leading-[1.6] mt-3">
        下單／試跑切換在雲端機器的 live-runner：設 <b className="text-t1 num">S3A_DRY_RUN=1</b> 只印不下單，拿掉後重啟恢復。
        月報：<b className="text-t1 num">npm run s3s1-report</b>。
      </p>
    </section>
  );
}
