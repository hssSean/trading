'use client';
// 策略狀態、系統健康、全自動上線總開關（資料 /api/s3/status，純顯示；總開關只有人能改，這裡不能按）。
// 2026-12-28 報紙版：沒有卡片，用細線分段；狀態用文字加框，不只靠顏色。
import { useState } from 'react';
import type { StatusResp, StratRow, StratStatus } from '@/lib/s3s1/statusView';
import { healthSummary } from '@/lib/s3s1/statusView';
import { GUARDRAILS } from '@/lib/autopilot/guard';
import { Section } from '@/components/paper/ui';

const MARK: Record<StratStatus, string> = { keep: '✓', observe: '…', optimizing: '調', shadow: '追', error: '!', retired: '停', unknown: '?' };
const STRONG: Record<StratStatus, boolean> = { keep: false, observe: false, optimizing: false, shadow: false, error: true, retired: false, unknown: false };

export function Badge({ s, label }: { s: StratStatus; label: string }) {
  return (
    <span className={`shrink-0 inline-flex items-center gap-1 text-fs-note leading-6 px-2.5 rounded-full border ${s === 'shadow' ? 'border-dashed' : ''} ${STRONG[s] ? 'border-down text-down font-black' : 'border-t1 text-t1 font-bold'}`}>
      <span aria-hidden>{MARK[s]}</span>{label}
    </span>
  );
}

function StratLine({ r }: { r: StratRow }) {
  const [open, setOpen] = useState(false);
  const dim = r.status === 'retired' || r.status === 'unknown';
  return (
    <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full text-left py-3 border-b border-hair">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className={`text-fs-body-lg font-black leading-snug ${dim ? 'text-text-s' : ''}`}>{r.name}</p>
          <p className="text-text-s text-fs-note leading-5">{r.where}</p>
        </div>
        <Badge s={r.status} label={r.label} />
      </div>
      {r.progress && (
        <div className="mt-2">
          <div className="h-[3px] bg-hair"><div className="h-full bg-t1" style={{ width: `${Math.min(100, (r.progress.have / r.progress.need) * 100)}%` }} /></div>
          <p className="text-fs-note text-text-s num mt-1">{r.progress.have}／{r.progress.need} 進場日</p>
        </div>
      )}
      {r.reason && <p className={`text-fs-body text-t1 leading-[1.7] mt-1.5 ${open ? '' : 'line-clamp-2'}`}>{r.reason}</p>}
    </button>
  );
}

export function StrategyBoardCard({ rows, pipelineAt }: { rows: StratRow[]; pipelineAt: number | null }) {
  const [showRetired, setShowRetired] = useState(false);
  const active = rows.filter(r => r.status !== 'retired');
  const retired = rows.filter(r => r.status === 'retired');
  return (
    <Section title="策略狀態" right={pipelineAt ? <>每週檢查 {new Date(pipelineAt).getMonth() + 1}/{new Date(pipelineAt).getDate()}</> : '每週檢查'}>
      {active.length === 0 && <p className="text-text-s text-fs-body py-2">目前沒有在跑的策略</p>}
      {active.map(r => <StratLine key={r.key} r={r} />)}
      {retired.length > 0 && (
        <>
          <button onClick={() => setShowRetired(v => !v)} className="underline underline-offset-4 text-fs-body min-h-[44px]">
            {showRetired ? '收起' : `已停用 ${retired.length} 個（紀錄保留、可還原）`}
          </button>
          {showRetired && retired.map(r => <StratLine key={r.key} r={r} />)}
        </>
      )}
      <p className="text-text-s text-fs-note leading-[1.6] mt-2">點一下看完整理由。分級：紙上 → 可小額實盤（日 t ≥ 2 且前向一致）→ 可加大資金（過試驗次數校正）；該停時先試調整方案。</p>
    </Section>
  );
}

export function HealthCard({ s }: { s: StatusResp }) {
  const h = healthSummary(s.health, s.now);
  return (
    <Section title="系統健康" right="每 3 小時檢查">
      <p className={`text-fs-body-lg leading-[1.7] ${h.level === 'bad' ? 'font-black text-down' : h.level === 'warn' ? 'font-black' : ''}`}>
        {h.level === 'bad' ? '⚠ ' : h.level === 'ok' ? '✓ ' : ''}{h.text}
      </p>
      {h.items.slice(0, 4).map((t, i) => <p key={i} className="text-fs-body text-t1 leading-[1.7] mt-1">・{t}</p>)}
    </Section>
  );
}

export function AutopilotCard({ s }: { s: StatusResp }) {
  // 總開關與資金上限以 config/guardrails.json 為準（只有人能改）；Redis autopilot:alloc 是研究端每週寫的分配結果
  const g = GUARDRAILS;
  const a = s.autopilot;
  return (
    <Section title="全自動上線" right="只有人能改">
      <p className={`text-fs-body-lg leading-[1.7] ${a?.halted ? 'font-black text-down' : 'font-bold'}`}>
        總開關 {a?.halted ? `⛔ 停機（${a.halted}）` : g.autopilot_enabled ? '開' : '關'}・自動換版 {g.auto_replace_enabled ? '開' : '關'}
      </p>
      <dl className="grid grid-cols-3 gap-3 mt-2">
        {([['資金上限', `${g.total_capital_usdt}U`], ['單一策略', `${g.per_strategy_capital_usdt}U`], ['分到資金', `${a?.allocCount ?? 0} 個`]] as const).map(([k, v]) => (
          <div key={k}><dt className="text-text-s text-fs-note">{k}</dt><dd className="text-fs-body-lg font-bold num">{v}</dd></div>
        ))}
      </dl>
      <p className="text-text-s text-fs-note leading-[1.6] mt-2">設定在 config/guardrails.json；一個指令全停：npm run autopilot-halt。這個畫面只能看，不能改。</p>
    </Section>
  );
}
