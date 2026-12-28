'use client';
// 帳本：S3-A／S3-B／S1／BR／SQ／DS 模擬帳本（不下單，起始各 100 USDT），對照回測基準。淘汰的排到最後（2026-12-13）。
// 資料由 /api/analyze 每天記帳（src/lib/s3s1/engine.ts），這頁透過 /api/s3/ledgers 讀取。
// 最下方 CTREND 週帳本是 EC2 每週一寫的（research/ctrend/ctrend_forward.py，2026-11-13 加）。
import { useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { LedgerAcct, LedgersResp } from '@/lib/s3s1/apiTypes';
import type { CtrendSummary } from '@/lib/ctrend/view';
import { BENCHMARKS } from '@/lib/s3s1/benchmarks';
import { ledgerReview, researchList, type ResearchItem } from '@/lib/s3s1/researchView';
import type { StatusResp } from '@/lib/s3s1/statusView';
import { useMemo } from 'react';
import { Empty, ErrorBox, EXIT_LABEL, PageHeader, Row, Side, Sparkline, Stats, coin, fmtD, fmtPct, fmtPx, fmtR, fmtT, Loading } from '@/components/s3/ui';
import { Badge, StrategyBoardCard } from '@/components/s3/StatusCards';
import { strategyBoard } from '@/lib/s3s1/statusView';
import { Note, Section, Tabs, gl } from '@/components/paper/ui';

function LedgerCard({ a, review }: { a: LedgerAcct; review?: StatusResp['review'] }) {
  const [tab, setTab] = useState<'none' | 'trades' | 'bench'>('none');
  const s = a.summary;
  const rv = ledgerReview(review, s.key);
  const b = BENCHMARKS[s.key];
  const blocked = Object.entries(a.blocked).sort((x, y) => y[1] - x[1]);
  // 最近已出場的單，依出場時間排的累計 R（小折線）
  const curve = a.recent.slice().sort((x, y) => (x.exitT ?? 0) - (y.exitT ?? 0))
    .reduce<number[]>((acc, p) => [...acc, acc[acc.length - 1] + (Number.isFinite(p.netR) ? (p.netR as number) : 0)], [0]);
  return (
    <Section title={s.name} right={<>持倉 {s.open}・風險 {s.riskOpenPct.toFixed(0)}%</>}>
      <p className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-fs-note leading-6 px-2 border border-dashed border-t1">紙上</span>
        {rv && !a.retired && rv.label !== '紙上' && <span className="text-fs-note leading-6 px-2 border border-t1 font-bold">{rv.label}</span>}
        {rv?.weaker && !a.retired && <span className="text-fs-note">有獲利但比回測弱（照跑、不停）</span>}
      </p>
      {a.retired && <p className="font-bold mb-2">⛔ 已淘汰（停開新倉，既有部位照規則出場，紀錄保留）：{a.retired}</p>}
      {s.halted && <p className="font-black text-down mb-2">⛔ 已停用：{s.halted}</p>}
      <Stats items={[
        ['權益', `${s.equity.toFixed(1)}U`, s.equity - s.initial],
        ['報酬', fmtPct(s.retPct), s.retPct],
        ['已結束', `${s.trades}・勝 ${s.wins}`],
        ['每筆淨', fmtR(s.avgR), s.avgR],
      ]} />
      {curve.length >= 2 && (
        <div className="mt-3">
          <Sparkline values={curve} />
          <Note>最近 {curve.length - 1} 筆累計 {gl(curve[curve.length - 1])} {fmtR(curve[curve.length - 1], 1)}</Note>
        </div>
      )}
      <Note className="mt-2 num">回撤 {s.ddPct.toFixed(1)}%（最大 {s.maxDdPct.toFixed(1)}%）・連虧 {s.lossStreak}・合計 {fmtR(s.sumR, 1)}</Note>
      {blocked.length > 0 && <Note className="mt-1">擋掉：{blocked.map(([k, n]) => `${k}×${n}`).join('、')}</Note>}
      <div className="mt-2">
        <Tabs value={tab === 'none' ? ('' as never) : tab} onChange={v => setTab(t => (t === v ? 'none' : v))}
          options={[['trades', `持倉與紀錄（${a.open.length + a.recent.length}）`], ['bench', '回測基準']]} />
      </div>
      {tab === 'trades' && (
        <div className="mt-1">
          {a.open.length + a.recent.length === 0 && <Empty text="還沒有交易" />}
          {a.open.map(p => (
            <Row key={p.id} tag={<Side side={p.side ?? 1} />} left={`${coin(p.symbol)}・持倉中`} sub={`${fmtT(p.entryT)} 進 ${fmtPx(p.entry)}・止損 ${fmtPx(p.stop)}・風險 ${p.riskUsdt.toFixed(2)}U`} right="持倉" />
          ))}
          {a.recent.map(p => (
            <Row key={p.id} tag={<Side side={p.side ?? 1} />} left={`${coin(p.symbol)}・${fmtD(p.entryT)}→${fmtD(p.exitT)}・${EXIT_LABEL[p.exitReason ?? ''] ?? p.exitReason ?? ''}${p.partial ? '（已平 1/3）' : ''}`}
              sub={`進 ${fmtPx(p.entry)} 出 ${fmtPx(p.exitPx)}・${(p.pnlUsdt ?? 0) >= 0 ? '賺 +' : '虧 −'}${Math.abs(p.pnlUsdt ?? 0).toFixed(2)}U${p.addR != null ? `・加碼 ${fmtR(p.addR)}` : ''}`}
              right={fmtR(p.netR)} rc={p.netR} />
          ))}
        </div>
      )}
      {tab === 'bench' && (
        <div className="mt-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-fs-body num">
            {([['每月筆數', b.perMonth], ['整筆勝率', b.winRate], ['每筆', b.perTradeR], ['最大回撤', b.maxDd], ['最長連虧', b.maxLossStreak], ['100U 一年後', b.oneYear]] as const).map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-text-s">{k}</dt><dd className="text-right">{v}</dd></div>
            ))}
          </dl>
          <Note className="mt-1">左邊 2020–22、右邊 2023 年後；一年後是中位數（最差 10%）。</Note>
        </div>
      )}
    </Section>
  );
}

/** 紙上 vs 回測：同一張表，每一格「紙上／回測」 */
function PaperVsBacktest({ data }: { data: LedgersResp }) {
  return (
    <Section title="紙上對回測" right="前向（紙上）對研究端回測基準">
      <div className="overflow-x-auto">
        <table className="w-full text-fs-note num border-collapse">
          <thead>
            <tr className="border-b-2 border-t1 text-left">
              <th scope="col" className="py-2 pr-2 font-black">策略</th>
              <th scope="col" className="py-2 px-1 font-black text-right">紙上筆數</th>
              <th scope="col" className="py-2 px-1 font-black text-right">每筆 R<br />紙上</th>
              <th scope="col" className="py-2 px-1 font-black text-right">每筆 R<br />回測</th>
              <th scope="col" className="py-2 px-1 font-black text-right">最大回撤<br />紙上／回測</th>
            </tr>
          </thead>
          <tbody>
            {data.accounts.map(a => {
              const s = a.summary, b = BENCHMARKS[s.key];
              return (
                <tr key={s.key} className="border-b border-hair align-top">
                  <th scope="row" className="py-2 pr-2 text-left font-bold whitespace-nowrap">{s.key.toUpperCase().replace('S3A', 'S3-A').replace('S3B', 'S3-B')}</th>
                  <td className="py-2 px-1 text-right">{s.trades}</td>
                  <td className="py-2 px-1 text-right font-bold">{s.avgR == null ? '—' : `${gl(s.avgR)} ${fmtR(s.avgR)}`}</td>
                  <td className="py-2 px-1 text-right text-text-s">{b.perTradeR}</td>
                  <td className="py-2 px-1 text-right">{s.maxDdPct.toFixed(1)}%／<span className="text-text-s">{b.maxDd}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Note className="mt-2">回測格子是研究端的歷史回測（扣成本）；紙上是上線後真的記帳的結果。筆數少的先別下結論。BR 少於 100 筆、其他少於 30 筆前只能參考。</Note>
    </Section>
  );
}

function CtrendCard({ c, retired }: { c: CtrendSummary | null; retired?: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="CTREND 週帳本" right={c?.openWeek ? <>持倉週 {c.openWeek.slice(5)}</> : '前向驗證'}>
      <p className="mb-2"><span className="text-fs-note leading-6 px-2 border border-dashed border-t1">紙上</span></p>
      {retired && <p className="font-bold mb-2">⛔ 已淘汰（等 EC2 停 ctrend.timer）：{retired}</p>}
      {!c ? (
        <Note>還沒跑過。EC2 安裝後每週一 09:30（台灣）記一筆：docs/EC2-ctrend.md</Note>
      ) : (
        <>
          {c.stale && !retired && <p className="font-black text-down mb-2">⚠ 超過 8 天沒更新（EC2 的 ctrend.timer 可能停了）</p>}
          <Stats items={[
            ['週數', `${c.weeks}`],
            ['累積', fmtPct(c.cumNet * 100), c.cumNet],
            ['平均／週', fmtPct(c.meanNet * 100, 2), c.meanNet],
            ['t', c.tNet == null ? '—' : c.tNet.toFixed(2)],
          ]} />
          <Note className="mt-2 num">最後更新 {fmtT(c.lastRun)}・多 {c.topLong.map(coin).join(' ') || '—'}・空 {c.topShort.map(coin).join(' ') || '—'}</Note>
          <div className="mt-1"><Tabs value={open ? 'recent' : ('' as never)} onChange={() => setOpen(o => !o)} options={[['recent', `最近 ${c.recent.length} 週`]]} /></div>
          {open && (
            <div>
              {c.recent.length === 0 && <Empty text="第一週還沒結算" />}
              {c.recent.map(w => (
                <Row key={w.wk} left={`${w.wk} 那週`} sub={`多 ${w.nLong}／空 ${w.nShort}（幣池 ${w.nUniverse}）・換手 ${w.turnover.toFixed(2)}・前 100 ${fmtPct(w.top100.net * 100, 2)}`}
                  right={fmtPct(w.net * 100, 2)} rc={w.net} />
              ))}
            </div>
          )}
        </>
      )}
      <Note className="mt-2">
        論文 CTREND（28 個技術指標的橫截面趨勢分數）多最高 1/5、空最低 1/5，每週一換倉；扣手續費與資金費。只記帳不下單。
        前 26 週不看結果；滿 52 週平均 &gt; 0 且 t &gt; 1.5 才考慮下一步，≤ 0 結案。
      </Note>
    </Section>
  );
}

function ResearchLine({ i }: { i: ResearchItem }) {
  return (
    <div className="py-3 border-b border-hair">
      <div className="flex items-start justify-between gap-3">
        <p className={`flex-1 min-w-0 text-fs-body font-bold break-words ${i.group === 'rejected' ? 'text-text-s' : ''}`}>{i.name}</p>
        <span className={`shrink-0 text-fs-note leading-6 px-2 border ${i.stage === 'shadow' ? 'border-dashed' : ''} border-t1 font-bold`}>{i.stageLabel}</span>
      </div>
      {i.progress && (
        <div className="mt-1.5 h-[3px] bg-hair"><div className="h-full bg-t1" style={{ width: `${Math.min(100, (i.progress.have / Math.max(1, i.progress.need)) * 100)}%` }} /></div>
      )}
      <p className="text-fs-note text-text-s leading-[1.6] mt-1">{i.detail}</p>
    </div>
  );
}

/** 研究端登記測試的策略：合格（通過驗證、紙上、前向追蹤）在前，沒通過的收合 */
function ResearchCard({ data }: { data: LedgersResp }) {
  const [showRejected, setShowRejected] = useState(false);
  const { qualified, rejected } = researchList(data.pipeline ?? null, data.shadow ?? null);
  return (
    <Section title="研究端登記測試" right={data.pipeline ? <>試驗數 N={data.pipeline.nTrials}</> : undefined}>
      <Note>每個新策略都先登記、照固定門檻驗證；通過的自動上紙上、出現在這裡。上面的帳本也每週照同一套規則檢查。</Note>
      <div className="mt-2">
        {qualified.length === 0 ? <Empty text="目前沒有通過驗證的新策略；通過後會自動出現在這裡。" /> : qualified.map(i => <ResearchLine key={i.id} i={i} />)}
      </div>
      {rejected.length > 0 && (
        <>
          <button onClick={() => setShowRejected(v => !v)} className="underline underline-offset-4 text-fs-body min-h-[44px]">
            {showRejected ? '收起' : `沒通過驗證的候選 ${rejected.length} 個（看原因）`}
          </button>
          {showRejected && rejected.map(i => <ResearchLine key={i.id} i={i} />)}
        </>
      )}
    </Section>
  );
}

export default function LedgersPage() {
  const { data, error, loading } = useS3Api<LedgersResp>('/api/s3/ledgers');
  const status = useS3Api<StatusResp>('/api/s3/status', 120_000);
  const rows = useMemo(() => (status.data ? strategyBoard(status.data) : []), [status.data]);
  const withTrades = data?.accounts.filter(a => a.summary.trades > 0) ?? [];
  const headline = data
    ? (withTrades.length === 0
      ? `${data.accounts.length} 個策略帳本都還沒有成交`
      : `${data.accounts.length} 個策略帳本：${withTrades.map(a => `${a.summary.key.toUpperCase()} ${gl(a.summary.sumR)} ${fmtR(a.summary.sumR, 1)}`).join('、')}，其餘還沒有成交`)
    : '讀取策略帳本中…';
  return (
    <div>
      <PageHeader money="paper" title={headline}
        sub={data ? <>每個帳本起始 100 USDT・只記帳不下單。起點 S3 {fmtT(data.trackStart.s3)}／S1 {fmtT(data.trackStart.s1)}・最近記帳 S3 {fmtD(data.lastRun.s3)}／S1 {fmtT(data.lastRun.s1)}</> : 'S3 每天 09:05、S1 每 12 小時記帳'} />
      {status.error && <ErrorBox text={status.error} />}
      {status.data && <StrategyBoardCard rows={rows} pipelineAt={status.data.pipelineAt} />}
      {loading && !data && <Loading />}
      {error && <ErrorBox text={error} />}
      {data && <PaperVsBacktest data={data} />}
      {data?.accounts.map(a => <LedgerCard key={a.summary.key} a={a} review={data.pipeline?.review} />)}
      {data && <CtrendCard c={data.ctrend ?? null} retired={data.ctrendRetired} />}
      {data && <ResearchCard data={data} />}
      {data && (
        <Note className="py-4 border-t border-hair">
          R ＝ 以止損距離為 1 單位的報酬，已扣手續費與資金費率。權益只算已平倉的單。
          每個帳本每週由研究端檢查（pipeline/review.py，分級門檻）：先排除程式錯誤；回測扣成本後為正就繼續紙上，
          前向滿 10 個進場日且明顯比回測差（低於回測分布 5 百分位）才會先試調整方案，全部沒過才停用（紀錄保留、可還原）。
          原本的停用條件（回撤、連虧）照舊有效。
        </Note>
      )}
    </div>
  );
}
