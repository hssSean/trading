'use client';
// 首頁「策略總覽」的卡片（2026-12-13）：每個策略的狀態、健康檢查、全自動總開關。資料 /api/s3/status，純顯示。
import { useState } from 'react';
import { Activity, Archive, CircleAlert, CircleCheck, Eye, FlaskConical, Hourglass, ShieldCheck, ShieldOff, Layers } from 'lucide-react';
import type { StatusResp, StratRow, StratStatus } from '@/lib/s3s1/statusView';
import { healthSummary } from '@/lib/s3s1/statusView';
import { GUARDRAILS } from '@/lib/autopilot/guard';
import { Card, CardTitle } from './ui';

const TONE: Record<StratStatus, { cls: string; Icon: typeof Eye }> = {
  keep: { cls: 'text-up border-up/40 bg-up/10', Icon: CircleCheck },
  observe: { cls: 'text-warn border-warn/40 bg-warn/10', Icon: Hourglass },
  optimizing: { cls: 'text-warn border-warn/40 bg-warn/10', Icon: FlaskConical },
  shadow: { cls: 'text-info border-info/40 bg-info/10', Icon: Eye },
  error: { cls: 'text-down border-down/50 bg-down/10', Icon: CircleAlert },
  retired: { cls: 'text-t3 border-c-line bg-transparent', Icon: Archive },
  unknown: { cls: 'text-t3 border-c-line bg-transparent', Icon: Hourglass },
};

export function Badge({ s, label }: { s: StratStatus; label: string }) {
  const { cls, Icon } = TONE[s];
  return (
    <span className={`shrink-0 inline-flex items-center gap-1 text-fs-note leading-5 pl-1.5 pr-2 rounded-full border ${cls}`}>
      <Icon size={12} strokeWidth={2} />{label}
    </span>
  );
}

function StratLine({ r }: { r: StratRow }) {
  const [open, setOpen] = useState(false);
  const dim = r.status === 'retired' || r.status === 'unknown';
  return (
    <button onClick={() => setOpen(o => !o)} className="w-full text-left py-3 border-t border-c-line first:border-t-0 first:pt-1">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <p className={`text-fs-body leading-5 truncate ${dim ? 'text-t2' : 'text-t1'}`}>{r.name}</p>
          <p className="text-t3 text-fs-note leading-4">{r.where}</p>
        </div>
        <Badge s={r.status} label={r.label} />
      </div>
      {r.progress && (
        <div className="mt-2 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-c2 overflow-hidden">
            <div className="h-full rounded-full bg-warn/80" style={{ width: `${Math.min(100, (r.progress.have / r.progress.need) * 100)}%` }} />
          </div>
          <span className="text-fs-note text-t2 num whitespace-nowrap">{r.progress.have}／{r.progress.need} 進場日</span>
        </div>
      )}
      {r.reason && <p className={`text-fs-note-lg text-t2 leading-[18px] mt-1.5 ${open ? '' : 'line-clamp-2'}`}>{r.reason}</p>}
    </button>
  );
}

export function StrategyBoardCard({ rows, pipelineAt }: { rows: StratRow[]; pipelineAt: number | null }) {
  const [showRetired, setShowRetired] = useState(false);
  const active = rows.filter(r => r.status !== 'retired');
  const retired = rows.filter(r => r.status === 'retired');
  return (
    <Card accent>
      <CardTitle title="策略狀態" icon={<Layers size={14} />} right={pipelineAt ? <>每週檢查 {new Date(pipelineAt).getMonth() + 1}/{new Date(pipelineAt).getDate()}</> : '每週檢查'} />
      <div className="mt-2">
        {active.length === 0 && <p className="text-t3 text-fs-label py-2">目前沒有在跑的策略</p>}
        {active.map(r => <StratLine key={r.key} r={r} />)}
      </div>
      {retired.length > 0 && (
        <>
          <button onClick={() => setShowRetired(v => !v)} className="w-full text-fs-note-lg text-t2 py-2 mt-1 border-t border-c-line">
            {showRetired ? '收起' : `已停用 ${retired.length} 個（紀錄保留、可還原）`}
          </button>
          {showRetired && retired.map(r => <StratLine key={r.key} r={r} />)}
        </>
      )}
      <p className="text-t3 text-fs-caption-lg leading-4 mt-2">點一下看完整理由。分級：紙上 → 可小額實盤（日 t ≥ 2 且前向一致）→ 可加大資金（過試驗次數校正）；該停時先試調整方案。</p>
    </Card>
  );
}

export function HealthCard({ s }: { s: StatusResp }) {
  const h = healthSummary(s.health, s.now);
  const tone = h.level === 'bad' ? 'text-down' : h.level === 'warn' ? 'text-warn' : h.level === 'ok' ? 'text-up' : 'text-t2';
  const Icon = h.level === 'bad' ? CircleAlert : h.level === 'ok' ? CircleCheck : Activity;
  return (
    <Card className="h-full">
      <CardTitle title="系統健康" icon={<Activity size={14} />} right="每 3 小時" />
      <p className={`flex items-start gap-1.5 text-fs-label mt-2 leading-[18px] ${tone}`}><Icon size={14} className="mt-0.5 shrink-0" />{h.text}</p>
      {h.items.slice(0, 4).map((t, i) => <p key={i} className="text-fs-note text-t2 leading-4 mt-1.5">・{t}</p>)}
    </Card>
  );
}

export function AutopilotCard({ s }: { s: StatusResp }) {
  // 總開關與資金上限以 config/guardrails.json 為準（只有人能改）；Redis autopilot:alloc 是研究端每週寫的分配結果
  const g = GUARDRAILS;
  const a = s.autopilot;
  const on = g.autopilot_enabled && !a?.halted;
  const Icon = on ? ShieldCheck : ShieldOff;
  return (
    <Card className="h-full">
      <CardTitle title="全自動上線" icon={<Icon size={14} />} right="只有人能改" />
      <p className={`text-fs-label mt-2 ${a?.halted ? 'text-down' : on ? 'text-up' : 'text-t1'}`}>
        總開關 {a?.halted ? `⛔ 停機（${a.halted}）` : g.autopilot_enabled ? '開' : '關'}・自動換版 {g.auto_replace_enabled ? '開' : '關'}
      </p>
      <div className="grid grid-cols-3 gap-2 mt-2.5">
        {([['資金上限', `${g.total_capital_usdt}U`], ['單一策略', `${g.per_strategy_capital_usdt}U`], ['分到資金', `${a?.allocCount ?? 0} 個`]] as const).map(([k, v]) => (
          <div key={k}><p className="text-t3 text-fs-caption-lg">{k}</p><p className="text-t1 text-fs-body num">{v}</p></div>
        ))}
      </div>
      <p className="text-fs-caption-lg text-t3 leading-4 mt-2">設定在 config/guardrails.json；一個指令全停：npm run autopilot-halt</p>
    </Card>
  );
}
