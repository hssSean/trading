'use client';
// 訊號：S3-A 真倉（s3a-live:signals）與各帳本（s3s1:signals）每一個通過訊號條件的 K 線，包含被擋掉的與理由
// （文件 §7.1：分數被擋掉的 S3 訊號一定要記錄——那是唯一能用新資料驗證分數有沒有用的方法）。
// 舊策略的信號頁搬到 /legacy/signals。
import { useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { SignalsResp } from '@/lib/s3s1/apiTypes';
import { reasonKey } from '@/lib/s3s1/stats';
import { mergeS3Rows, rowMatches, type SignalItem as Item, type SignalRow, type SignalSrc as Src } from '@/lib/s3s1/signalsView';
import { Empty, ErrorBox, PageHeader, Side, coin, fmtPx, fmtT, Loading } from '@/components/s3/ui';
import { Btn, Note, Section, Tabs } from '@/components/paper/ui';
import { AlertsCard } from '@/components/alerts/AlertsCard';
import { useMoneyTag } from '@/store/useMoneyTag';

const SRC_LABEL: Record<Src, string> = { live: '測試網 S3-A＋B', s3a: '帳本 S3-A', s3b: '帳本 S3-B', s1: '帳本 S1', br: '帳本 BR', sq: '帳本 SQ', ds: '帳本 DS' };

const PART_LABEL = ['止損距離', 'BTC 強度', '7 日漲幅'];
const PAGE = 30;

/** 合併列的來源：真倉 S3-A＋B・帳本 S3-A／S3-B；主列是帳本時寫成 帳本 S3-A／S3-B */
function srcLabel(s: SignalRow): string {
  const ledgers = [s, ...s.also].filter(a => a.src !== 'live').map(a => SRC_LABEL[a.src].replace('帳本 ', ''));
  if (s.also.length === 0) return SRC_LABEL[s.src];
  return s.src === 'live' ? `${SRC_LABEL.live}・帳本 ${ledgers.join('／')}` : `帳本 ${ledgers.join('／')}`;
}

function SignalItem({ s }: { s: SignalRow }) {
  const open = s.decision === 'open';
  return (
    <div className="border-b border-hair py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 flex flex-wrap items-center gap-x-2 text-fs-body num"><Side side={s.src === 'br' ? -1 : 1} /><b>{coin(s.symbol)}</b><span className="text-text-s text-fs-note">{srcLabel(s)}・訊號 {fmtT(s.t)}</span></p>
        <span className={`shrink-0 text-fs-note px-2 border font-bold ${open ? 'border-t1 text-t1' : 'border-hair-strong text-text-s'}`}>{open ? '開倉' : '擋掉'}</span>
      </div>
      <p className="text-fs-note text-text-s mt-1 num leading-[1.6]">
        收盤 {fmtPx(s.close)}・止損 {fmtPx(s.stop)}{s.dist != null ? `・距離 ${(s.dist * 100).toFixed(1)}%` : ''}
        {s.score != null && <>・分數 {s.score}{s.parts ? `（${s.parts.map((v, i) => `${PART_LABEL[i]} ${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`).join('、')}）` : ''}</>}
      </p>
      {!open && s.reason && <p className="text-fs-body mt-0.5">擋下的原因：{s.reason}</p>}
      {s.legs && (
        <p className="text-fs-note mt-0.5">
          {(['A', 'B'] as const).filter(k => s.legs![k]).map(k => (
            <span key={k} className="mr-3">S3-{k}：{s.legs![k] === 'open' ? '開倉' : s.legs![k]}</span>
          ))}
        </p>
      )}
      {s.also.filter(a => a.decision !== s.decision || a.reason !== s.reason).map(a => (
        <p key={a.src} className="text-fs-note text-text-s mt-0.5">
          {SRC_LABEL[a.src]}：{a.decision === 'open' ? '開倉' : `擋掉・${a.reason ?? '?'}`}
        </p>
      ))}
    </div>
  );
}

export default function SignalsPage() {
  useMoneyTag('paper');
  const { data, error, loading } = useS3Api<SignalsResp>('/api/s3/signals');
  const [src, setSrc] = useState<'all' | Src>('all');
  const [dec, setDec] = useState<'all' | 'open' | 'skip'>('all');
  const [limit, setLimit] = useState(PAGE);
  const [hideRetired, setHideRetired] = useState(true);   // 淘汰帳本每天仍記候選（理由「帳戶已停用：淘汰」），預設不顯示

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const live: Item[] = data.live.map(s => ({ src: 'live', symbol: s.symbol, t: s.signalDay, decision: s.decision, reason: s.reason,
      close: s.close, stop: s.stop, score: s.score, parts: s.scoreParts, dist: s.dist, legs: s.legs }));
    const ledger: Item[] = data.ledger.map(s => ({ src: s.acct, symbol: s.symbol, t: s.signalT, decision: s.decision, reason: s.reason,
      close: s.close, stop: s.stop, score: s.score, parts: s.scoreParts, dist: s.dist }));
    return [...live, ...ledger].sort((a, b) => b.t - a.t);
  }, [data]);

  // 原因統計照每個來源各算一次；列表則把同一個 S3 訊號合併成一列（只在「全部」來源時）
  const isRetiredSkip = (s: Item) => s.decision === 'skip' && (s.reason ?? '').startsWith('帳戶已停用：淘汰');
  const shown = items.filter(s => (src === 'all' || s.src === src) && (dec === 'all' || s.decision === dec) && !(hideRetired && isRetiredSkip(s)));
  const rows = useMemo(() => {
    const base = items.filter(s => (src === 'all' || s.src === src) && !(hideRetired && isRetiredSkip(s)));
    const merged = src === 'all' ? mergeS3Rows(base) : base.map(s => ({ ...s, also: [] }));
    return merged.filter(r => rowMatches(r, dec));
  }, [items, src, dec, hideRetired]);
  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of shown) if (s.decision === 'skip') m.set(reasonKey(s.reason), (m.get(reasonKey(s.reason)) ?? 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [shown]);
  const opens = shown.filter(s => s.decision === 'open').length;

  return (
    <div>
      <AlertsCard />
      <PageHeader
        title={data ? `最近 ${rows.length} 個訊號：${opens} 個開倉、${shown.length - opens} 個被擋下` : '讀取訊號中…'}
        sub="S3／S1／BR／SQ／DS 每一個通過訊號條件的 K 線，含被擋掉的與理由（各帳本分開算）。測試網的 S3 訊號標「測試網」。" />
      <Section title="篩選" strong>
        <Tabs label="來源" value={src} onChange={v => { setSrc(v); setLimit(PAGE); }} options={[['all', '全部'], ['live', '測試網'], ['s3a', 'S3-A'], ['s3b', 'S3-B'], ['s1', 'S1'], ['br', 'BR'], ['sq', 'SQ'], ['ds', 'DS']]} />
        <Tabs label="結果" value={dec} onChange={v => { setDec(v); setLimit(PAGE); }} options={[['all', '全部'], ['open', '開倉'], ['skip', '擋掉']]} />
        {items.some(isRetiredSkip) && (
          <button onClick={() => setHideRetired(h => !h)} className="underline underline-offset-4 text-fs-body min-h-[44px] text-left">
            {hideRetired ? `已隱藏淘汰帳本的 ${items.filter(isRetiredSkip).length} 筆停用紀錄（點一下顯示）` : '隱藏淘汰帳本的停用紀錄'}
          </button>
        )}
      </Section>
      {loading && !data && <Loading />}
      {error && <ErrorBox text={error} />}
      {reasons.length > 0 && (
        <Section title="擋掉的原因">
          <p className="text-fs-body leading-[1.8] num">{reasons.map(([k, n]) => <span key={k} className="mr-4 whitespace-nowrap">{k} <b>{n}</b></span>)}</p>
        </Section>
      )}
      <Section title="訊號清單" right={`${rows.length} 個`}>
        {data && rows.length === 0 && <Empty text="還沒有訊號。S3 只在日線收盤（台灣 08:00）時產生，一個月約幾個。" />}
        {rows.slice(0, limit).map((s, i) => <SignalItem key={`${s.src}-${s.symbol}-${s.t}-${i}`} s={s} />)}
        {rows.length > limit && <div className="mt-3"><Btn onClick={() => setLimit(l => l + PAGE)}>再顯示 {Math.min(PAGE, rows.length - limit)} 個（還有 {rows.length - limit} 個）</Btn></div>}
        <Note className="mt-3">「開倉」＝帳本（或測試網）真的下了單；「擋掉」＝通過訊號但被規則擋下，原因寫在下面。</Note>
      </Section>
    </div>
  );
}
