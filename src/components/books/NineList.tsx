'use client';
// 九本模擬帳的比較：上面一張表比平均 R、加總 R、單數、資金，下面每本一格看小曲線和回撤；點進去看每一單。
import Link from 'next/link';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import type { Book, NineResp } from '@/lib/books/types';
import { booksIn, hasTrades, sharedRange } from '@/lib/books/view';
import { ErrorBox, Headline, Loading, Note, Section, gl, sgn, tone } from '@/components/paper/ui';
import { fmtT } from '@/components/s3/ui';
import { MiniCurve, NineNotices } from './parts';

/** 九本一眼比完：R 在前，再來單數和資金 */
function CompareTable({ books }: { books: Book[] }) {
  const cols = 'grid grid-cols-[minmax(0,1fr)_54px_62px_34px_48px] gap-x-1 items-center';
  return (
    <div className="num">
      <div className={`${cols} text-text-s text-fs-note text-right pb-1 border-b-4 border-t1`}><span className="text-left">模擬帳</span><span>平均 R</span><span>加總 R</span><span>單數</span><span>資金 U</span></div>
      {books.map(b => (
        <Link key={b.key} href={`/ledgers/nine/${b.key}`} className={`${cols} min-h-[44px] border-b border-hair last:border-b-0 text-right text-fs-body active:opacity-70`}>
          <b className="text-left leading-tight">{b.name}</b>
          <b className={tone(b.avgR)}>{sgn(b.avgR, 2)}</b>
          <b className={b.n ? tone(b.sumR) : ''}>{b.n ? sgn(b.sumR, 1) : '—'}</b>
          <span>{b.n}</span>
          <span className={tone(b.retPct)}>{b.capital.toFixed(0)}</span>
        </Link>
      ))}
    </div>
  );
}

function BookRow({ b, lo, hi, cap }: { b: Book; lo: number; hi: number; cap: number }) {
  return (
    <li className="border-b border-hair last:border-b-0">
      <Link href={`/ledgers/nine/${b.key}`} className="block py-3 active:opacity-70">
        <span className="flex items-baseline justify-between gap-3"><b className="text-fs-body-lg font-black">{b.name}</b><span aria-hidden className="text-fs-body-lg">›</span></span>
        <span className="block text-text-s text-fs-note leading-[1.6]">{b.blurb}</span>
        <span className="flex items-center gap-3 mt-2">
          <span className="flex-1 min-w-0"><MiniCurve pts={b.curve} lo={lo} hi={hi} base={cap} /></span>
          <span className="shrink-0 text-right num">
            <span className={`block text-fs-body font-bold leading-tight ${tone(b.retPct)}`}>{gl(b.retPct)} {sgn(b.retPct, 1, '%')}</span>
            <span className="block text-text-s text-fs-note">最大回撤 {b.maxDdPct.toFixed(1)}%</span>
            <span className="block text-text-s text-fs-note">持有 {b.open} 單</span>
          </span>
        </span>
      </Link>
    </li>
  );
}

export function NineList() {
  const { data: r, error, loading } = useS3Api<NineResp>('/api/books', 600_000);
  const d = r?.data ?? null;
  const [lo, hi] = d ? sharedRange(d.books, d.startCapital) : [0, 1];
  const any = d ? hasTrades(d) : false;
  return (
    <div>
      {loading && !r && <Loading />}
      {error && <ErrorBox text={error} />}
      {r && !d && <Headline sub="每晚約 8 點半更新。">新九本模擬帳還沒有第一次更新</Headline>}
      {d && (
        <>
          <NineNotices d={d} now={r!.now} />
          <Headline sub={`${fmtT(d.start)} 以後進場的單才算，每晚約 8 點半更新，行情慢一天。`}>
            {any ? `九本都從 ${d.startCapital.toLocaleString('en-US')}U 開始，資料到 ${fmtT(d.until)}` : `還沒有單，九本都還是 ${d.startCapital.toLocaleString('en-US')}U`}
          </Headline>
          <Section title="比一比" right="已出場的單" grid><CompareTable books={booksIn(d, d.groups.flatMap(g => g.keys))} /></Section>
          {d.groups.map(g => (
            <Section key={g.title} title={g.title}>
              <ul className="-mt-3">{booksIn(d, g.keys).map(b => <BookRow key={b.key} b={b} lo={lo} hi={hi} cap={d.startCapital} />)}</ul>
            </Section>
          ))}
          <Section title="怎麼看">
            {d.howto.map((x, i) => <Note key={x} className={i ? 'mt-2' : ''}>{x}</Note>)}
          </Section>
        </>
      )}
    </div>
  );
}
