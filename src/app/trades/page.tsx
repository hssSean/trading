'use client';
// 交易：上方切「紙上／測試網」。紙上＝六個紙上帳本的單（含進場理由）；測試網＝S3-A＋S3-B 在幣安測試網下的單（不是真錢）。
// 舊網址 /trades 不變；舊策略的交易紀錄在 /legacy/trades。
import { useEffect, useMemo, useState } from 'react';
import { useMoneyTag } from '@/store/useMoneyTag';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { usePriceStore } from '@/store/usePriceStore';
import type { LiveClosed, TradesResp } from '@/lib/s3s1/apiTypes';
import type { PortfolioResp } from '@/lib/portfolio/build';
import { STRATEGY_LABEL } from '@/lib/portfolio/build';
import { filterTrades, type TradeFilter } from '@/lib/portfolio/metrics';
import { ACCTS, type AcctKey } from '@/lib/s3s1/engine';
import { LEGS, LEG_KEYS, legsOf, type LivePos } from '@/engine/s3aLive';
import { legOf } from '@/lib/s3s1/stats';
import { EVENT_LABEL } from '@/components/s3/HomeCards';
import { PaperTradeEntry } from '@/components/paper/PaperTrade';
import { Btn, Entry, KV, Note, Section, Tabs, gl, sgn, tone } from '@/components/paper/ui';
import { Empty, ErrorBox, Loading, PageHeader, Stats, coin, fmtD, fmtPct, fmtPx, fmtR, fmtT, fmtU } from '@/components/s3/ui';

const KEYS = Object.keys(ACCTS) as AcctKey[];

function PaperTrades() {
  const { data: d, error, loading } = useS3Api<PortfolioResp>('/api/s3/portfolio', 120_000);
  const prices = usePriceStore(s => s.prices);
  const setExtra = usePriceStore(s => s.setExtraSymbols);
  const openSyms = useMemo(() => (d ? Array.from(new Set(d.trades.filter(t => t.status === 'open').map(t => t.symbol))) : []), [d]);
  useEffect(() => { setExtra(openSyms); }, [openSyms, setExtra]);
  const [f, setF] = useState<TradeFilter>({ acct: 'all', side: 'all', status: 'all' });
  const [limit, setLimit] = useState(30);
  const rows = useMemo(() => (d ? filterTrades(d.trades, f) : []), [d, f]);
  const used = d ? KEYS.filter(k => d.trades.some(t => t.acct === k)) : [];
  const nOpen = d ? d.trades.filter(t => t.status === 'open').length : 0;
  const set = (p: Partial<TradeFilter>) => { setF({ ...f, ...p }); setLimit(30); };
  return (
    <div>
      <PageHeader title={d ? `紙上共 ${d.trades.length} 筆單：${nOpen} 筆還在持倉，${d.trades.length - nOpen} 筆已平倉` : '讀取紙上單中…'}
        sub="六個紙上帳本（S3-A、S3-B、S1、BR、SQ、DS）每一筆單；每一單的進場理由用當時真的存下來的數值。" />
      {loading && !d && <Loading />}
      {error && <ErrorBox text={error} />}
      {d && (
        <Section title="紙上單" right={`${rows.length} 筆`}>
          <Tabs label="策略" value={f.acct} onChange={v => set({ acct: v })} options={[['all', '全部'], ...used.map(k => [k, STRATEGY_LABEL[k].split(' ')[0]] as [AcctKey, string])]} />
          <Tabs label="多空" value={f.side} onChange={v => set({ side: v })} options={[['all', '都看'], ['long', '做多'], ['short', '做空']]} />
          <Tabs label="狀態" value={f.status} onChange={v => set({ status: v })} options={[['all', '全部'], ['open', '持倉中'], ['done', '已平倉']]} />
          <div className="mt-3">
            {rows.length === 0 && <Empty text="沒有符合條件的單。" />}
            {rows.slice(0, limit).map(t => <PaperTradeEntry key={t.id + t.acct} t={t} d={d} price={prices[t.symbol]?.price || null} />)}
          </div>
          {rows.length > limit && <div className="mt-3"><Btn onClick={() => setLimit(l => l + 30)}>再顯示 30 筆（還有 {rows.length - limit} 筆）</Btn></div>}
          <Note className="mt-3">點一筆展開進場理由與出場原因。理由只用當時真的存下來的數值，沒存的會寫「當時沒有記錄」。</Note>
        </Section>
      )}
    </div>
  );
}

// ───────── 測試網（S3-A＋S3-B，不是真錢） ─────────
const slipBp = (p: LivePos) => (p.refPx ? (p.entry / p.refPx - 1) * 1e4 : null);

function TestnetEvents({ p }: { p: LivePos }) {
  if (!p.events?.length) return <p className="text-text-s">沒有事件紀錄。</p>;
  return (
    <ul className="text-fs-body leading-[1.7] num">
      {p.events.map((e, i) => <li key={i}>{fmtT(e.t)}　{EVENT_LABEL[e.kind] ?? e.kind}{e.px != null ? ` ${fmtPx(e.px)}` : ''}{e.qty != null ? ` × ${e.qty}` : ''}{e.note ? `（${e.note}）` : ''}</li>)}
    </ul>
  );
}

function TestnetEntry({ p }: { p: LiveClosed | (LivePos & { exitAt?: undefined }) }) {
  const done = 'R' in p && p.exitAt != null;
  const d = p as LiveClosed;
  const slip = slipBp(p);
  const sentence = `做多 ${coin(p.symbol)}，${fmtD(p.entryAt)} 進場，${done ? `${fmtD(d.exitAt)} 平倉` : '還沒平倉'}${p.partial ? '（已先平 1/3）' : ''}。`;
  return (
    <Entry side={1} title={coin(p.symbol)} sub={`S3 測試網${done ? '' : '・持倉中'}`} value={done ? fmtR(d.R) : '持倉中'} value2={done ? `${gl(d.netPnl)} ${sgn(d.netPnl, 2, 'U')}` : undefined} valueClass={done ? tone(d.R) : ''}>
      <p className="mb-2 font-bold">{sentence}</p>
      {done && <p className="mb-1"><b className={tone(d.netPnl)}>{gl(d.netPnl)} {sgn(d.netPnl, 2, 'U')}</b>，手續費 {d.fee.toFixed(2)}U，資金費 {fmtU(d.fundingFee)}。</p>}
      <KV items={[
        ['進場價', fmtPx(p.entry)], ...(done ? [['出場價', fmtPx(d.exitAvg)] as [string, string]] : []),
        ['止損', fmtPx(p.stop0)], ['數量', String(p.qty0)],
        ...(slip != null ? [['滑價', `${slip >= 0 ? '+' : '−'}${Math.abs(slip).toFixed(1)}bp`] as [string, string]] : []),
      ]} />
      <div className="mt-2">
        {LEG_KEYS.filter(k => legsOf(p)[k]).map(k => {
          const r = done ? legOf(d, k) : null;
          return <p key={k} className="flex justify-between gap-3"><span>{LEGS[k].name} {legsOf(p)[k]!.qty0}{k === 'B' && (p.addQty ?? 0) > 0 ? `＋加碼 ${p.addQty}${p.addFilled ? '（已成交）' : done ? '（未觸發）' : '（待觸發）'}` : ''}</span>{r && <b className={`num ${tone(r.net)}`}>{fmtU(r.net)}・{fmtR(r.R)}</b>}</p>;
        })}
      </div>
      <h3 className="font-black text-fs-body-lg mt-3 mb-1">事件</h3>
      <TestnetEvents p={p} />
    </Entry>
  );
}

const csvCell = (v: unknown) => {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function exportCsv(rows: (LivePos & Partial<LiveClosed>)[]) {
  const iso = (t?: number | null) => (t ? new Date(t).toISOString() : '');
  const data = rows.map(p => ({
    symbol: p.symbol, signalDay: iso(p.signalDay), entryAt: iso(p.entryAt), refPx: p.refPx, entry: p.entry, slippageBp: slipBp(p),
    qty0: p.qty0, stop0: p.stop0, stopNow: p.stop, partial: p.partial, score: p.score, dist: p.dist, btcExt: p.btcExt, ret7: p.ret7,
    breadth: p.breadth, fundingRate: p.funding, exitAt: iso(p.exitAt), exitAvg: p.exitAvg, R: p.R, netPnl: p.netPnl, fee: p.fee,
    fundingFee: p.fundingFee,
    qtyA: legsOf(p).A?.qty0, qtyB: legsOf(p).B?.qty0, addQty: p.addQty, addFilled: p.addFilled, addEntry: p.addEntry,
    netA: p.exitAt ? legOf(p as LiveClosed, 'A')?.net : null, R_A: p.exitAt ? legOf(p as LiveClosed, 'A')?.R : null,
    netB: p.exitAt ? legOf(p as LiveClosed, 'B')?.net : null, R_B: p.exitAt ? legOf(p as LiveClosed, 'B')?.R : null,
    events: p.events,
  }));
  const cols = Object.keys(data[0] ?? { symbol: '' });
  const body = [cols.join(','), ...data.map(r => cols.map(c => csvCell((r as Record<string, unknown>)[c])).join(','))].join('\n');
  const blob = new Blob(['﻿' + body + '\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `s3a-trades-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function TestnetTrades() {
  const { data, error, loading } = useS3Api<TradesResp>('/api/s3/trades');
  const n = data ? data.open.length + data.done.length : 0;
  return (
    <div>
      <PageHeader title={data ? `測試網共 ${n} 筆單：已結束 ${data.done.length} 筆，持倉 ${data.open.length} 筆` : '讀取測試網的單中…'}
        sub="S3-A＋S3-B 在幣安測試網下的單（同一個帳戶、內部分帳）。測試網的錢不是真錢。" />
      {loading && !data && <Loading />}
      {error && <ErrorBox text={error} />}
      {data?.summaries.map(s => (
        <Section key={s.leg} title={`${s.name} 累計`} right={s.halted ? <b>⛔ {s.halted}</b> : undefined}>
          <Stats items={[
            ['已實現', fmtU(s.realized, 1), s.realized],
            ['報酬', fmtPct(s.retPct, 2), s.retPct],
            ['已結束', `${s.trades}（勝 ${s.wins}）`],
            ['每筆淨', fmtR(s.avgR), s.avgR],
          ]} />
          <Note className="mt-2">回撤 {s.ddPct == null ? '—' : `${s.ddPct.toFixed(1)}%`}・連虧 {s.lossStreak}・回測基準 {s.leg === 'A' ? '每筆 +0.70R、勝率 60%' : '每筆 +2.31R、勝率 41%'}</Note>
        </Section>
      ))}
      {data && n === 0 && <Section title="測試網的單"><Empty text="還沒有交易。第一筆會在出現符合條件的日線突破時，於台灣 08:00 後進場。" /></Section>}
      {data && n > 0 && (
        <Section title="測試網的單" right={n > 0 ? <Btn onClick={() => exportCsv([...data.open, ...data.done])}>匯出 CSV</Btn> : undefined}>
          {data.open.map(p => <TestnetEntry key={`o-${p.symbol}`} p={p} />)}
          {data.done.map(p => <TestnetEntry key={`d-${p.symbol}-${p.entryDay}`} p={p} />)}
        </Section>
      )}
    </div>
  );
}

export default function TradesPage() {
  const [tab, setTab] = useState<'paper' | 'testnet'>('paper');
  useMoneyTag(tab === 'paper' ? 'paper' : 'testnet');
  return (
    <div>
      <Tabs value={tab} onChange={setTab} options={[['paper', '紙上'], ['testnet', '測試網']]} label="這是哪種錢" />
      {tab === 'paper' ? <PaperTrades /> : <TestnetTrades />}
    </div>
  );
}
