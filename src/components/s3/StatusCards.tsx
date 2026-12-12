'use client';
// 首頁「策略總覽」的卡片（2026-12-13）：每個策略的狀態、健康檢查、全自動總開關。資料 /api/s3/status，純顯示。
import { useState } from 'react';
import type { StatusResp, StratRow, StratStatus } from '@/lib/s3s1/statusView';
import { healthSummary } from '@/lib/s3s1/statusView';
import { Card, CardTitle } from './ui';
import { GUARDRAILS } from '@/lib/autopilot/guard';

const BADGE: Record<StratStatus, string> = {
  keep: 'text-up border-up/40 bg-up/10',
  observe: 'text-[#F5B84B] border-[#F5B84B]/40 bg-[#F5B84B]/10',
  shadow: 'text-[#8AB4F8] border-[#8AB4F8]/40 bg-[#8AB4F8]/10',
  error: 'text-down border-down/50 bg-down/10',
  retired: 'text-[#6B7380] border-[#2A313B] bg-transparent',
  unknown: 'text-[#6B7380] border-[#2A313B] bg-transparent',
};

export function Badge({ s, label }: { s: StratStatus; label: string }) {
  return <span className={`shrink-0 text-[10px] leading-4 px-1.5 rounded border ${BADGE[s]}`}>{label}</span>;
}

function StratLine({ r }: { r: StratRow }) {
  const [open, setOpen] = useState(false);
  const dim = r.status === 'retired' || r.status === 'unknown';
  return (
    <button onClick={() => setOpen(o => !o)} className="w-full text-left py-2 border-t border-[#1B222B] first:border-t-0">
      <div className="flex items-center gap-2">
        <p className={`flex-1 min-w-0 text-xs truncate ${dim ? 'text-[#8A94A2]' : 'text-[#E8ECF1]'}`}>{r.name}</p>
        <Badge s={r.status} label={r.label} />
      </div>
      <p className="text-[#565E6B] text-[10px] mt-0.5">{r.where}</p>
      {r.progress && (
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1 rounded bg-[#1B222B] overflow-hidden">
            <div className="h-full bg-[#F5B84B]" style={{ width: `${Math.min(100, (r.progress.have / r.progress.need) * 100)}%` }} />
          </div>
          <span className="text-[10px] text-[#8A94A2] num whitespace-nowrap">{r.progress.have}／{r.progress.need} 進場日</span>
        </div>
      )}
      {r.reason && <p className={`text-[10px] text-[#8A94A2] leading-4 mt-1 ${open ? '' : 'line-clamp-2'}`}>{r.reason}</p>}
    </button>
  );
}

export function StrategyBoardCard({ rows, pipelineAt }: { rows: StratRow[]; pipelineAt: number | null }) {
  const [showRetired, setShowRetired] = useState(false);
  const active = rows.filter(r => r.status !== 'retired');
  const retired = rows.filter(r => r.status === 'retired');
  return (
    <Card accent>
      <CardTitle title="策略狀態" right={pipelineAt ? <>每週檢查 {new Date(pipelineAt).getMonth() + 1}/{new Date(pipelineAt).getDate()}</> : '每週檢查'} />
      <div className="mt-1">
        {active.length === 0 && <p className="text-[#565E6B] text-[11px] py-2">目前沒有在跑或待觀察的策略</p>}
        {active.map(r => <StratLine key={r.key} r={r} />)}
      </div>
      {retired.length > 0 && (
        <>
          <button onClick={() => setShowRetired(v => !v)} className="w-full text-[10px] text-[#8A94A2] py-1.5 mt-1 border-t border-[#1B222B]">
            {showRetired ? '收起' : `已淘汰 ${retired.length} 個（停開新倉、紀錄保留、可還原）`}
          </button>
          {showRetired && retired.map(r => <StratLine key={r.key} r={r} />)}
        </>
      )}
      <p className="text-[#3A424E] text-[9px] leading-4 mt-1.5">點一下看完整理由。判定規則：研究端 pipeline/review.py（先排除程式錯誤，再比前向與回測）。</p>
    </Card>
  );
}

export function HealthCard({ s }: { s: StatusResp }) {
  const h = healthSummary(s.health, s.now);
  const tone = h.level === 'bad' ? 'text-down' : h.level === 'warn' ? 'text-[#F5B84B]' : h.level === 'ok' ? 'text-up' : 'text-[#8A94A2]';
  return (
    <Card>
      <CardTitle title="系統健康" right="每 3 小時" />
      <p className={`text-[11px] mt-1.5 leading-4 ${tone}`}>{h.level === 'ok' ? '✅ ' : h.level === 'bad' ? '🔴 ' : h.level === 'warn' ? '⚠ ' : ''}{h.text}</p>
      {h.items.slice(0, 4).map((t, i) => <p key={i} className="text-[10px] text-[#8A94A2] leading-4 mt-1">・{t}</p>)}
    </Card>
  );
}

export function AutopilotCard({ s }: { s: StatusResp }) {
  // 總開關與資金上限以 config/guardrails.json 為準（只有人能改）；Redis autopilot:alloc 是研究端每週寫的分配結果
  const g = GUARDRAILS;
  const a = s.autopilot;
  const on = g.autopilot_enabled && !a?.halted;
  return (
    <Card>
      <CardTitle title="全自動上線" right="只有人能改" />
      <p className={`text-[11px] mt-1.5 ${a?.halted ? 'text-down' : on ? 'text-up' : 'text-[#E8ECF1]'}`}>
        總開關：{a?.halted ? `⛔ 停機（${a.halted}）` : g.autopilot_enabled ? '開' : '關'}・自動換版：{g.auto_replace_enabled ? '開' : '關'}
      </p>
      <p className="text-[10px] text-[#8A94A2] leading-4 mt-1 num">
        資金上限 {g.total_capital_usdt} USDT（單一策略 {g.per_strategy_capital_usdt}）・分到資金 {a?.allocCount ?? 0} 個策略
      </p>
      <p className="text-[9px] text-[#3A424E] leading-4 mt-1">設定在 config/guardrails.json；一個指令全停：npm run autopilot-halt</p>
    </Card>
  );
}
