'use client';
// 九本模擬帳的其中一本：R、資金、曲線、各策略、每一單。
import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMoneyTag } from '@/store/useMoneyTag';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { Book, NineData, NineResp } from '@/lib/books/types';
import { bookGap, curveOf, filterBookTrades, tradesOf, type BookFilter } from '@/lib/books/view';
import { RANGE_LABEL, sliceCurve, type Range } from '@/lib/portfolio/metrics';
import { EquityCurve } from '@/components/paper/EquityCurve';
import { Btn, Empty, ErrorBox, Loading, Note, Section, Tabs, gl, sgn, tone } from '@/components/paper/ui';
import { PageHeader, Row, fmtD, fmtT } from '@/components/s3/ui';
import { BookTradeEntry, NineNotices } from '@/components/books/parts';

function Result({ b, cap }: { b: Book; cap: number }) {
  const big = (k: string, v: string, c = '') => (
    <div className="min-w-0"><p className="text-text-s text-fs-note">{k}</p><p className={`num font-black text-fs-h2 leading-tight ${c}`}>{v}</p></div>
  );
  return (
    <Section grid>
      <div className="grid grid-cols-3 gap-3">
        {big('平均 R', sgn(b.avgR, 2, 'R'), tone(b.avgR))}
        {big('加總 R', b.n ? sgn(b.sumR, 1, 'R') : '—', b.n ? tone(b.sumR) : '')}
        {big('已出場', `${b.n} 單`)}
      </div>
      <div className="mt-4 border-t-4 border-t1 pt-3">
        <p className="text-text-s text-fs-note">資金（含持有中的 {b.open} 單）</p>
        <p className="num font-black text-fs-hero leading-none tracking-tight mt-1">{b.capital.toFixed(2)}U</p>
        <p className="text-fs-body mt-2">從 {cap.toLocaleString('en-US')}U 開始，<span className={`num font-bold ${tone(b.retPct)}`}>{gl(b.retPct)} {sgn(b.capital - cap, 2, 'U')}（{sgn(b.retPct, 2, '%')}）</span></p>
        <p className="num text-fs-body">最大回撤 {b.maxDdPct.toFixed(1)}%，現在離最高點 {b.ddPct.toFixed(1)}%</p>
      </div>
    </Section>
  );
}

function Curve({ b, d }: { b: Book; d: NineData }) {
  const [range, setRange] = useState<Range>('all');
  const pts = useMemo(() => sliceCurve(curveOf(b, d), range, b.until), [b, d, range]);
  return (
    <Section title="資金曲線" right="含持有中的單" grid>
      {b.curve.length < 2 ? <Empty text="還沒有單，曲線從第一次更新後開始畫。" /> : (
        <>
          <Tabs value={range} onChange={setRange} options={(Object.keys(RANGE_LABEL) as Range[]).map(k => [k, RANGE_LABEL[k]] as [Range, string])} />
          <div className="mt-2"><EquityCurve points={pts} initial={d.startCapital} /></div>
        </>
      )}
    </Section>
  );
}

function Baskets({ d }: { d: NineData }) {
  const list = d.baskets, info = d.basketInfo;
  const [n, setN] = useState(7);
  const done = list.filter(x => !x.open);
  const avg = done.length ? done.reduce((a, x) => a + x.pct, 0) / done.length : null;
  return (
    <Section title={info.title} right={`換過 ${done.length} 份，持有 ${list.length - done.length} 份`}>
      <p className="text-fs-body leading-[1.7]">{info.text}平均每份 <b className={`num ${tone(avg)}`}>{sgn(avg, 2, '%')}</b>，合計 <b className={`num ${tone(list.reduce((a, x) => a + x.u, 0))}`}>{sgn(list.reduce((a, x) => a + x.u, 0), 2, 'U')}</b>。</p>
      <Note className="mt-1">{info.note}</Note>
      <div className="mt-2">
        {list.slice(0, n).map(x => <Row key={x.ti} left={x.open ? `${fmtD(x.ti)} 進場・持有中` : `${fmtD(x.ti)}→${fmtD(x.to)}`} sub={`多 ${x.long.join(' ')}　空 ${x.short.join(' ')}`} right={sgn(x.pct, 2, '%')} rc={x.pct} />)}
      </div>
      {list.length > n && <div className="mt-3"><Btn onClick={() => setN(v => v + 14)}>再看 {Math.min(14, list.length - n)} 份</Btn></div>}
    </Section>
  );
}

function Trades({ b, d }: { b: Book; d: NineData }) {
  const all = useMemo(() => tradesOf(d, b.key), [d, b.key]);
  const [f, setF] = useState<BookFilter>({ s: 'all', status: 'all' });
  const [limit, setLimit] = useState(20);
  const rows = useMemo(() => filterBookTrades(all, f), [all, f]);
  const set = (p: Partial<BookFilter>) => { setF({ ...f, ...p }); setLimit(20); };
  if (all.length === 0) return <Section title="每一單"><Empty text="這本還沒有單。" /></Section>;
  return (
    <Section title="每一單" right={`${rows.length} 單`}>
      <Tabs label="狀態" value={f.status} onChange={v => set({ status: v })} options={[['all', '全部'], ['open', '持有中'], ['done', '已出場']]} />
      {b.byStrat.length > 1 && <Tabs label="策略" value={f.s} onChange={v => set({ s: v })} options={[['all', '全部'], ...b.byStrat.map(x => [x.s, d.strategies[x.s].short] as [string, string])]} />}
      <Note className="mt-2">點一單看為什麼進場。1R 是那單停損會虧的金額。</Note>
      <div className="mt-1">
        {rows.length === 0 && <Empty text="沒有符合條件的單。" />}
        {rows.slice(0, limit).map(t => <BookTradeEntry key={t.id} t={t} d={d} book={b} />)}
      </div>
      {rows.length > limit && <div className="mt-3"><Btn onClick={() => setLimit(v => v + 20)}>再顯示 {Math.min(20, rows.length - limit)} 單（還有 {rows.length - limit} 單）</Btn></div>}
    </Section>
  );
}

export default function NineBookPage() {
  useMoneyTag('paper');
  const { book } = useParams<{ book: string }>();
  const { data: r, error, loading } = useS3Api<NineResp>('/api/books', 600_000);
  const d = r?.data ?? null;
  const b = d?.books.find(x => x.key === book) ?? null;
  const gap = d && b ? bookGap(d, b) : 0;
  return (
    <div>
      <PageHeader back="/ledgers" title={b ? `${b.name}：${b.blurb}` : loading && !r ? '讀取中…' : '這本帳還沒有資料'} sub={d ? `新九本之一，資料到 ${fmtT(d.until)}` : undefined} />
      {loading && !r && <Loading />}
      {error && <ErrorBox text={error} />}
      {d && b && (
        <>
          <NineNotices d={d} now={r!.now} />
          {Math.abs(gap) > (b.basket ? 0.05 + 0.006 * d.baskets.length : 0.05) && <p className="font-bold text-fs-body mb-3">⚠ 每單損益相加和資金差 {gap.toFixed(2)}U，數字先別當真。</p>}
          <Result b={b} cap={d.startCapital} />
          {b.note && <p className="text-fs-body leading-[1.7] mb-4 px-1">{b.note}</p>}
          <Curve b={b} d={d} />
          {b.byStrat.length > 0 && (
            <Section title="各策略">
              {b.byStrat.map(x => (
                <Row key={x.s} left={<b>{d.strategies[x.s].name}</b>} sub={x.n ? `已出場 ${x.n} 單，平均 ${sgn(x.avgR, 2, 'R')}，加總 ${sgn(x.sumR, 1, 'R')}${x.open ? `；持有 ${x.open} 單` : ''}` : `還沒有出場的單；持有 ${x.open} 單`} right={sgn(x.u, 2, 'U')} rc={x.u} />
              ))}
              <Note className="mt-2">右邊是這個策略在這本帳賺賠的錢，含持有中的單。</Note>
            </Section>
          )}
          {b.basket && d.baskets.length > 0 && <Baskets d={d} />}
          <Trades b={b} d={d} />
          <Section title="策略怎麼做">
            {b.rules.map(x => (
              <div key={x.name} className="border-b border-hair last:border-b-0 py-3">
                <p className="font-black text-fs-body-lg">{x.name}</p>
                <p className="text-fs-body leading-[1.7]">{x.text}</p>
              </div>
            ))}
          </Section>
        </>
      )}
    </div>
  );
}
