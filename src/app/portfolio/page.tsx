'use client';
// 資金總覽（2026-12-28）：總資金、資金曲線、持倉中的單、交易紀錄（含進場理由）、各策略成績。
// 只用紙上帳本（Redis s3s1:*，不下單、不是真錢）。資料：/api/s3/portfolio（120 秒）。價格：既有的 PriceFeed。
import { useEffect, useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { usePriceStore } from '@/store/usePriceStore';
import { ACCTS, type AcctKey } from '@/lib/s3s1/engine';
import type { PortfolioResp, PfTrade } from '@/lib/portfolio/build';
import { STRATEGY_BLURB, STRATEGY_LABEL } from '@/lib/portfolio/build';
import {
  RANGE_LABEL, changeSince, drawdown, filterTrades, localDayStart, localMonthStart, openR, openRStatus, signed, sliceCurve, strategyStats,
  type Range, type TradeFilter,
} from '@/lib/portfolio/metrics';
import { entryReason, exitPlan, exitReason } from '@/lib/portfolio/explain';
import { EquityChart } from '@/components/portfolio/EquityChart';
import { Card, CardTitle, Empty, ErrorBox, Loading, PageHeader, Seg, Side, coin, color, fmtPx, fmtT } from '@/components/s3/ui';

const KEYS = Object.keys(ACCTS) as AcctKey[];
const sgn = (x: number | null | undefined) => (x == null ? undefined : x);
const mmdd = (t?: number) => (t ? new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—');

function Delta({ label, abs, pct }: { label: string; abs: number; pct: number | null }) {
  return (
    <div className="min-w-0">
      <p className="text-t3 text-fs-caption-lg leading-4">{label}</p>
      <p className={`text-fs-lead leading-6 num ${color(abs)}`}>{signed(abs, 2, 'U')}</p>
      <p className={`text-fs-caption-lg num ${color(abs)}`}>{pct == null ? '—' : signed(pct, 2, '%')}</p>
    </div>
  );
}

function Hero({ d, now }: { d: PortfolioResp; now: number }) {
  const [open, setOpen] = useState(false);
  const off = -new Date(now).getTimezoneOffset();
  const day = changeSince(d.curve, localDayStart(now, off), d.equityTotal);
  const month = changeSince(d.curve, localMonthStart(now, off), d.equityTotal);
  const dd = drawdown(d.curve, d.equityTotal);
  const total = d.equityTotal - d.initialTotal;
  const lastRun = Math.max(0, ...Object.values(d.ledgerRunAt).map(x => x ?? 0));
  const stale = lastRun > 0 && d.now - lastRun > 14 * 3_600_000;
  return (
    <Card accent>
      <div className="flex items-center justify-between gap-2">
        <p className="text-t2 text-fs-label">紙上總資金</p>
        <span className="text-warn text-fs-caption-lg border border-warn/40 bg-warn/10 rounded-full px-2 leading-5 whitespace-nowrap">紙上交易，不是真錢</span>
      </div>
      <p className="text-t1 text-fs-display-l leading-[42px] num font-semibold mt-1">{d.equityTotal.toFixed(2)}<span className="text-t3 text-fs-lead font-normal"> U</span></p>
      <p className={`text-fs-label num ${color(total)}`}>起始 {d.initialTotal.toFixed(0)}U　累計 {signed(total, 2, 'U')}（{signed(total / d.initialTotal * 100, 2, '%')}）</p>
      <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-c-line">
        <Delta label="今日變化" abs={day.abs} pct={day.pct} />
        <Delta label="本月變化" abs={month.abs} pct={month.pct} />
        <div className="min-w-0">
          <p className="text-t3 text-fs-caption-lg leading-4">目前回撤</p>
          <p className={`text-fs-lead leading-6 num ${dd.ddPct > 0.005 ? 'text-down' : 'text-t1'}`}>{dd.ddPct > 0.005 ? `−${dd.ddPct.toFixed(2)}%` : '0.00%'}</p>
          <p className="text-t3 text-fs-caption-lg num">高點 {dd.peak.toFixed(1)}U</p>
        </div>
      </div>
      <p className="text-t3 text-fs-caption-lg mt-2.5 leading-4 num">
        資料更新：{fmtT(d.now)}　帳本最近記帳：{lastRun ? fmtT(lastRun) : '沒有紀錄'}
      </p>
      {stale && <p className="text-warn text-fs-caption-lg mt-1 leading-4">⚠ 帳本已 {Math.floor((d.now - lastRun) / 3_600_000)} 小時沒記帳（正常每 12 小時內會更新），下面持倉可能已經出場，數字先別當最新。</p>}
      <button onClick={() => setOpen(v => !v)} className="text-accent text-fs-note mt-1.5">{open ? '收起' : '這個總資金是怎麼算的？'}</button>
      {open && (
        <div className="mt-2 space-y-1">
          <p className="text-t2 text-fs-note leading-[17px]">下面 {d.accounts.length} 個紙上帳戶是各自獨立的虛擬帳戶，總資金 = 各帳戶目前權益相加；累計報酬 = 總損益 ÷ 總起始，不是把各策略的 % 相加。權益只算已平倉的損益，持倉中的單不按市價重估。</p>
          {d.accounts.map(a => (
            <p key={a.key} className="flex justify-between text-fs-note num">
              <span className="text-t2">{a.name}{a.retired ? '（已淘汰）' : ''}</span>
              <span className="text-t1">起始 {a.initial.toFixed(0)} → <span className={color(a.equity - a.initial)}>{a.equity.toFixed(2)}U</span></span>
            </p>
          ))}
          <p className="text-t3 text-fs-caption-lg leading-4">S3 testnet 真倉另有帳戶，不在這裡；回測成績在「帳本」頁，不混進這個總數。</p>
          {Math.abs(d.check.diff) > 0.01 && <p className="text-warn text-fs-caption-lg">⚠ 曲線與帳戶權益差 {d.check.diff.toFixed(2)}U（{d.check.missingEquity} 筆已平倉單缺權益紀錄），曲線最後一點以帳戶權益為準。</p>}
        </div>
      )}
    </Card>
  );
}

function Curve({ d, now }: { d: PortfolioResp; now: number }) {
  const [range, setRange] = useState<Range>('all');
  const pts = useMemo(() => sliceCurve(d.curve, range, now), [d.curve, range, now]);
  return (
    <Card>
      <CardTitle title="資金曲線" right="已平倉損益" />
      <div className="mt-2"><Seg value={range} onChange={setRange} options={(Object.keys(RANGE_LABEL) as Range[]).map(k => [k, RANGE_LABEL[k]] as [Range, string])} /></div>
      <div className="mt-2"><EquityChart points={pts} initial={d.initialTotal} /></div>
    </Card>
  );
}

function OpenCard({ t, price, d }: { t: PfTrade; price: number | null; d: PortfolioResp }) {
  const st = openRStatus(t, d.ledgerRunAt, d.now);
  const R = st.ok ? openR(t, price) : null;
  const plan = exitPlan(t);
  return (
    <div className="bg-c0 rounded-xl px-3 py-2.5 num">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-fs-body text-t1 min-w-0"><Side side={t.side} /><span className="truncate">{coin(t.symbol)}</span></p>
        <p className={`text-fs-body-lg ${R == null ? 'text-t3' : color(R)}`}>{R == null ? '—' : signed(R, 2, 'R')}</p>
      </div>
      <p className="text-t2 text-fs-note mt-0.5">{STRATEGY_LABEL[t.acct]}・{mmdd(t.entryT)} 進場</p>
      {!st.ok && <p className="text-warn text-fs-caption-lg mt-1 leading-4">⚠ {st.reason}</p>}
      <p className="text-t3 text-fs-caption-lg mt-1 leading-4">進場價 {fmtPx(t.entry)}{st.ok ? `・現價 ${fmtPx(price)}` : ''}・停損 {plan.stopText}</p>
      <p className="text-t3 text-fs-caption-lg leading-4">停利：{plan.tpText}</p>
      <p className="text-t3 text-fs-caption-lg leading-4">出場條件：{plan.rule}</p>
    </div>
  );
}

function TradeRow({ t, dsHi }: { t: PfTrade; dsHi: number }) {
  const [open, setOpen] = useState(false);
  const done = t.status === 'done';
  const why = open ? entryReason(t, dsHi) : null;
  return (
    <div className="bg-c0 rounded-xl px-3 py-2.5 num" onClick={() => setOpen(v => !v)}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-fs-label-lg text-t1 min-w-0"><Side side={t.side} /><span className="truncate">{coin(t.symbol)}</span><span className="text-t3 text-fs-caption-lg truncate">{STRATEGY_LABEL[t.acct].split(' ')[0]}</span></p>
        <p className={`text-fs-body ${done ? color(t.netR) : 'text-accent'}`}>{done ? signed(t.netR, 2, 'R') : '持倉中'}</p>
      </div>
      <p className="text-t3 text-fs-caption-lg mt-0.5">{mmdd(t.entryT)}{done ? ` → ${mmdd(t.exitT)}` : ''}・進 {fmtPx(t.entry)}{done ? ` 出 ${fmtPx(t.exitPx)}` : ''}{done && t.pnlUsdt != null ? `・${signed(t.pnlUsdt, 2, 'U')}` : ''}</p>
      {open && why && (
        <div className="mt-2 pt-2 border-t border-c-line space-y-2" onClick={e => e.stopPropagation()}>
          <div>
            <p className="text-t1 text-fs-note-lg font-medium">為什麼進場</p>
            {why.lines.map((l, i) => <p key={i} className={`text-fs-note-lg leading-[18px] mt-0.5 ${why.recorded ? 'text-t2' : 'text-t3'}`}>{l}</p>)}
          </div>
          <div>
            <p className="text-t1 text-fs-note-lg font-medium">怎麼出場</p>
            <p className="text-t2 text-fs-note-lg leading-[18px] mt-0.5">{exitReason(t)}</p>
            <p className="text-t3 text-fs-caption-lg mt-0.5">策略：{STRATEGY_LABEL[t.acct]}・停損 {t.kind === 'DS' ? '無（持有 24 小時）' : fmtPx(t.stop)}・這單最多賠 {t.riskUsdt.toFixed(2)}U（= 1R）</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Trades({ d }: { d: PortfolioResp }) {
  const [f, setF] = useState<TradeFilter>({ acct: 'all', side: 'all', status: 'all' });
  const [limit, setLimit] = useState(30);
  const rows = useMemo(() => filterTrades(d.trades, f), [d.trades, f]);
  const used = KEYS.filter(k => d.trades.some(t => t.acct === k));
  return (
    <Card>
      <CardTitle title="交易紀錄" right={`${rows.length} 筆`} />
      <div className="mt-2 space-y-1.5">
        <Seg value={f.acct} onChange={v => { setF({ ...f, acct: v }); setLimit(30); }} options={[['all', '全部策略'], ...used.map(k => [k, STRATEGY_LABEL[k].split(' ')[0]] as [AcctKey, string])]} />
        <Seg value={f.side} onChange={v => { setF({ ...f, side: v }); setLimit(30); }} options={[['all', '多空都看'], ['long', '只看多'], ['short', '只看空']]} />
        <Seg value={f.status} onChange={v => { setF({ ...f, status: v }); setLimit(30); }} options={[['all', '全部'], ['open', '持倉中'], ['done', '已平倉']]} />
      </div>
      <div className="mt-2.5 space-y-1">
        {rows.length === 0 && <Empty text="沒有符合條件的單。" />}
        {rows.slice(0, limit).map(t => <TradeRow key={t.id + t.acct} t={t} dsHi={d.dsHi} />)}
        {rows.length > limit && <button onClick={() => setLimit(l => l + 30)} className="w-full text-fs-label text-accent py-2">再顯示 30 筆（還有 {rows.length - limit} 筆）</button>}
      </div>
      <p className="text-t3 text-fs-caption-lg mt-2 leading-4">點一筆展開進場理由與出場原因。理由只用當時真的存下來的數值，沒存的會寫「當時沒有記錄」。</p>
    </Card>
  );
}

function Strategies({ d }: { d: PortfolioResp }) {
  const stats = strategyStats(d.trades, KEYS);
  return (
    <Card>
      <CardTitle title="各策略成績" right="紙上・已平倉" />
      <div className="mt-2 divide-y divide-c-line">
        {stats.map(s => {
          const a = d.accounts.find(x => x.key === s.acct)!;
          return (
            <div key={s.acct} className="py-2.5 first:pt-0">
              <p className="text-t1 text-fs-label-lg">{STRATEGY_LABEL[s.acct]}{a.retired ? <span className="text-t3 text-fs-caption-lg">　已淘汰，不再開新倉</span> : null}</p>
              {s.n === 0 ? <p className="text-t3 text-fs-note-lg mt-1">還沒有已平倉的單，沒有資料。</p> : (
                <div className="grid grid-cols-3 gap-2 mt-1.5 num">
                  <div><p className="text-t3 text-fs-caption-lg">平均 R</p><p className={`text-fs-lead ${color(sgn(s.avgR))}`}>{signed(s.avgR, 2, 'R')}</p></div>
                  <div><p className="text-t3 text-fs-caption-lg">加總 R</p><p className={`text-fs-lead ${color(s.sumR)}`}>{signed(s.sumR, 1, 'R')}</p></div>
                  <div><p className="text-t3 text-fs-caption-lg">筆數</p><p className="text-t1 text-fs-lead">{s.n}<span className="text-t3 text-fs-caption-lg">（勝 {s.wins}）</span></p></div>
                </div>
              )}
              <p className="text-t3 text-fs-caption-lg mt-1 leading-4">{STRATEGY_BLURB[s.acct]}{a.open ? `　目前持倉 ${a.open} 筆。` : ''}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default function PortfolioPage() {
  const { data, error, loading } = useS3Api<PortfolioResp>('/api/s3/portfolio', 120_000);
  const prices = usePriceStore(s => s.prices);
  const setExtra = usePriceStore(s => s.setExtraSymbols);
  const open = useMemo(() => (data ? data.trades.filter(t => t.status === 'open') : []), [data]);
  useEffect(() => { setExtra(Array.from(new Set(open.map(t => t.symbol)))); }, [open, setExtra]);
  const now = data?.now ?? Date.now();

  return (
    <div className="min-h-screen bg-page text-t1">
      <PageHeader title="資金總覽" sub="紙上帳本合計・不是真錢・不下單" />
      <div className="px-4 py-3 space-y-2.5 pb-24">
        {loading && !data && <Loading />}
        {error && <ErrorBox text={error} />}
        {data && (
          <>
            <Hero d={data} now={now} />
            <Curve d={data} now={now} />
            <Card>
              <CardTitle title="持倉中" right={`${open.length} 筆`} />
              <p className="text-t3 text-fs-caption-lg leading-4 mt-1">R：1R = 這單停損會虧的金額，+1R 就是賺了一份停損的錢。目前 R 用現價換算，未扣手續費與資金費。</p>
              <div className="mt-2 space-y-1.5">
                {open.length === 0 ? <Empty text="目前沒有持倉。" /> : open.map(t => <OpenCard key={t.id + t.acct} t={t} d={data} price={prices[t.symbol]?.price || null} />)}
              </div>
            </Card>
            <Trades d={data} />
            <Strategies d={data} />
          </>
        )}
      </div>
    </div>
  );
}
