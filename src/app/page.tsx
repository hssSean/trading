'use client';
// 總覽（原首頁＋原「資金」頁合併，2026-12-28 報紙版）：數字白話標題、資金、曲線、持倉、為什麼沒有多單、今天平倉。
// 資料：/api/s3/portfolio（紙上帳本合計）、/api/s3/overview（今天的市場條件）、/api/s3/ledgers（被擋原因統計）。
import { useEffect, useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { usePriceStore } from '@/store/usePriceStore';
import type { LedgersResp, OverviewResp } from '@/lib/s3s1/apiTypes';
import type { PortfolioResp } from '@/lib/portfolio/build';
import { changeSince, drawdown, localDayStart, localMonthStart, RANGE_LABEL, sliceCurve, type Range } from '@/lib/portfolio/metrics';
import { overviewHeadline } from '@/lib/portfolio/sentence';
import { regimeNote, todaySummary } from '@/lib/s3s1/view';
import { EquityCurve } from '@/components/paper/EquityCurve';
import { PaperTradeEntry } from '@/components/paper/PaperTrade';
import { Btn, Gain, Headline, KV, Lead, Note, Section, Tabs, gl, sgn, tone } from '@/components/paper/ui';
import { useMoneyTag } from '@/store/useMoneyTag';
import { Empty, ErrorBox, Loading, coin, fmtT } from '@/components/s3/ui';
import { AlertsCard } from '@/components/alerts/AlertsCard';
import { useS3Store } from '@/store/useS3Store';

const LONG_ACCTS = ['s3a', 's3b', 's1', 'sq'];

function Money({ d, now, headline }: { d: PortfolioResp; now: number; headline: string }) {
  const [open, setOpen] = useState(false);
  const off = -new Date(now).getTimezoneOffset();
  const day = changeSince(d.curve, localDayStart(now, off), d.equityTotal);
  const month = changeSince(d.curve, localMonthStart(now, off), d.equityTotal);
  const dd = drawdown(d.curve, d.equityTotal);
  const total = d.equityTotal - d.initialTotal;
  const lastRun = Math.max(0, ...Object.values(d.ledgerRunAt).map(x => x ?? 0));
  const stale = lastRun > 0 && d.now - lastRun > 14 * 3_600_000;
  const cell = (label: string, v: number, extra?: string) => (
    <div className="min-w-0">
      <p className="text-text-s text-fs-note">{label}</p>
      <p className={`num font-black text-fs-body-lg leading-tight ${tone(v)}`}>{gl(v)} {sgn(v, 2, 'U')}</p>
      {extra && <p className={`num text-fs-note ${tone(v)}`}>{extra}</p>}
    </div>
  );
  return (
    <>
      <Section grid>
        <p className="text-fs-body text-text-s">舊六本總資金（U）</p>
        <p className="num font-black text-fs-hero leading-none tracking-tight mt-1">{d.equityTotal.toFixed(2)}</p>
        <p className="text-fs-body-lg mt-2">從開始（{d.initialTotal.toFixed(0)}U）到現在：<Gain v={total} unit="U" />（{sgn(total / d.initialTotal * 100, 2, '%')}）</p>
        <div className="mt-4 border-t-4 border-t1 pt-3 grid grid-cols-3 gap-3">
          {cell('今天', day.abs, day.pct == null ? undefined : sgn(day.pct, 2, '%'))}
          {cell('這個月', month.abs, month.pct == null ? undefined : sgn(month.pct, 2, '%'))}
          <div className="min-w-0">
            <p className="text-text-s text-fs-note">離最高點</p>
            <p className={`num font-black text-fs-body-lg leading-tight ${dd.ddPct > 0.005 ? 'text-down' : ''}`}>{dd.ddPct > 0.005 ? `虧 −${dd.ddPct.toFixed(2)}%` : '沒有回撤'}</p>
            <p className="num text-fs-note text-text-s">最高 {dd.peak.toFixed(2)}U</p>
          </div>
        </div>
        <Note className="mt-3">資料更新 {fmtT(d.now)}・帳本最近記帳 {lastRun ? fmtT(lastRun) : '沒有紀錄'}。權益只算已平倉的損益，持倉中的單不按市價重估。</Note>
        {stale && <p className="font-bold mt-2">⚠ 帳本已 {Math.floor((d.now - lastRun) / 3_600_000)} 小時沒記帳（正常 12 小時內會更新），下面持倉可能已經出場，數字先別當最新。</p>}
        <button onClick={() => setOpen(v => !v)} className="mt-1 underline underline-offset-4 text-fs-body min-h-[44px]">{open ? '收起' : '這個總資金是怎麼算的？'}</button>
        {open && (
          <div className="mt-1">
            <Note>下面 {d.accounts.length} 個紙上帳戶是各自獨立的虛擬帳戶，總資金＝各帳戶目前權益相加；累計報酬＝總損益 ÷ 總起始，不是把各策略的 % 相加。</Note>
            <div className="mt-2"><KV items={d.accounts.map(a => [`${a.name}${a.retired ? '（已淘汰）' : ''}`, <span key={a.key}>起始 {a.initial.toFixed(0)} → <b className={tone(a.equity - a.initial)}>{a.equity.toFixed(2)}U</b></span>])} /></div>
            <Note className="mt-2">測試網帳戶另外算，不在這裡；回測成績在「策略」分頁，不混進這個總數。</Note>
            {Math.abs(d.check.diff) > 0.01 && <p className="font-bold mt-2">⚠ 曲線與帳戶權益差 {d.check.diff.toFixed(2)}U（{d.check.missingEquity} 筆已平倉單缺損益紀錄），曲線最後一點以帳戶權益為準。</p>}
          </div>
        )}
      </Section>
      <Headline>{headline}</Headline>
    </>
  );
}

function Curve({ d, now }: { d: PortfolioResp; now: number }) {
  const [range, setRange] = useState<Range>('all');
  const pts = useMemo(() => sliceCurve(d.curve, range, now), [d.curve, range, now]);
  return (
    <Section title="資金曲線" right="已平倉損益" grid>
      <Tabs value={range} onChange={setRange} options={(Object.keys(RANGE_LABEL) as Range[]).map(k => [k, RANGE_LABEL[k]] as [Range, string])} />
      <div className="mt-2"><EquityCurve points={pts} initial={d.initialTotal} /></div>
    </Section>
  );
}

export default function OverviewPage() {
  const pf = useS3Api<PortfolioResp>('/api/s3/portfolio', 120_000);
  const ov = useS3Api<OverviewResp>('/api/s3/overview', 60_000);
  const led = useS3Api<LedgersResp>('/api/s3/ledgers', 300_000);
  const prices = usePriceStore(s => s.prices);
  const setExtra = usePriceStore(s => s.setExtraSymbols);
  const setNav = useS3Store(s => s.set);
  const d = pf.data;
  const now = d?.now ?? Date.now();
  const open = useMemo(() => (d ? d.trades.filter(t => t.status === 'open') : []), [d]);
  useEffect(() => { setExtra(Array.from(new Set(open.map(t => t.symbol)))); }, [open, setExtra]);
  useEffect(() => { if (d) setNav({ openCount: open.length }); }, [d, open.length, setNav]);

  const off = -new Date(now).getTimezoneOffset();
  const dayStart = localDayStart(now, off);
  const day = d ? changeSince(d.curve, dayStart, d.equityTotal) : null;
  const closedToday = useMemo(() => (d ? d.trades.filter(t => t.status === 'done' && (t.exitT ?? 0) >= dayStart).sort((a, b) => (b.exitT ?? 0) - (a.exitT ?? 0)) : []), [d, dayStart]);

  const today = useMemo(() => (ov.data ? todaySummary(ov.data.snapshot, ov.data.signals, Date.now()) : null), [ov.data]);
  const btcExt = ov.data?.snapshot?.btcExt?.[String((today?.X ?? 0) - 86_400_000)] ?? null;
  const note = today?.ready ? regimeNote(today.btcOk, btcExt, today.breadth) : null;
  const blocked = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of led.data?.accounts ?? []) if (LONG_ACCTS.includes(a.summary.key)) for (const [k, n] of Object.entries(a.blocked)) m[k] = (m[k] ?? 0) + n;
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [led.data]);
  const longOpen = open.filter(t => t.side === 1).length;

  useMoneyTag('paper');
  const headline = d && day ? `${overviewHeadline(day.abs, d.equityTotal)}。目前持倉 ${open.length} 筆（做多 ${longOpen}、做空 ${open.length - longOpen}），今天平倉 ${closedToday.length} 筆。` : '';
  return (
    <div>
      <AlertsCard />
      {pf.loading && !d && <Loading />}
      {pf.error && <ErrorBox text={pf.error} />}
      {d && (
        <>
          <Money d={d} now={now} headline={headline} />
          <Curve d={d} now={now} />
          <Section title="新九本模擬帳">
            <Lead>另外跑的九本新帳，和上面的舊六本分開算。</Lead>
            <div className="mt-3"><Btn href="/ledgers">比較新九本</Btn></div>
          </Section>
          <Section title="持倉中" right={`${open.length} 筆`}>
            <Note className="mb-2">R：1R ＝ 這單停損會虧的金額；+1R 就是賺了一份停損的錢。點一筆看進場理由與價位。</Note>
            {open.length === 0 ? <Empty text="目前沒有持倉。" /> : open.map(t => <PaperTradeEntry key={t.id + t.acct} t={t} d={d} price={prices[t.symbol]?.price || null} />)}
          </Section>
          <Section title="為什麼沒有多單">
            {ov.loading && !ov.data && <p className="text-text-s">讀取今天的市場條件中…</p>}
            {ov.error && <ErrorBox text={ov.error} />}
            {today && !today.ready && <Lead>今天的市場資料在台灣 08:05 之後才會產生。</Lead>}
            {today?.ready && (
              <>
                <Lead>
                  {longOpen === 0 ? '目前紙上沒有做多的單。' : `目前紙上有 ${longOpen} 筆做多的單。`}
                  BTC 日線{today.btcOk ? '站上' : '在'} EMA50{today.btcOk ? '' : ' 下方'}
                  {btcExt != null ? `（${sgn(btcExt, 1)} 個 ATR）` : ''}，市場廣度 {today.breadth == null ? '—' : `${(today.breadth * 100).toFixed(0)}%`}（上限 93%），今天通過條件的候選 {today.candidates} 個。
                </Lead>
                {note && <p className="mt-2 text-fs-body leading-[1.7]">{note.text}</p>}
                {blocked.length > 0 && <Note className="mt-2">各做多策略的紙上帳本被擋下的原因：{blocked.map(([k, n]) => `${k} ${n} 次`).join('、')}。</Note>}
                {today.opened.length > 0 && <p className="mt-2">今天開倉：{today.opened.map(coin).join('、')}</p>}
              </>
            )}
          </Section>
          <Section title="今天平倉" right={`${closedToday.length} 筆`}>
            {closedToday.length === 0 ? <Empty text="今天還沒有平倉的單。" /> : (
              <>
                <Lead>今天平倉 {closedToday.length} 筆，合計 <Gain v={closedToday.reduce((a, t) => a + (t.pnlUsdt ?? 0), 0)} unit="U" />。</Lead>
                <div className="mt-2">{closedToday.map(t => <PaperTradeEntry key={t.id + t.acct} t={t} d={d} />)}</div>
              </>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
