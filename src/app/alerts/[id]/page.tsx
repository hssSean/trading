'use client';
// 一張推薦單：能不能進、價位、為什麼、圖、要下多少、我進場了。
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { appFetch } from '@/lib/appFetch';
import { usePriceStore } from '@/store/usePriceStore';
import type { AlertsResp } from '@/lib/alerts/types';
import { KIND, holdText, tpFrom } from '@/lib/alerts/scan';
import { fu, level, perTrade } from '@/lib/alerts/risk';
import { TF_TEXT, canEnter, fmtQty, fp, left, oddsText, plan } from '@/lib/alerts/view';
import { AlertChart } from '@/components/alerts/AlertChart';
import { END } from '@/components/alerts/AlertRow';
import { Btn, KV, Note, Section, SideBox, sgn, tone } from '@/components/paper/ui';
import { ErrorBox, Loading, coin, fmtT } from '@/components/s3/ui';
import { useNow } from '@/components/s3/HomeCards';

const COST = 0.001, KEY = 'alerts:size';
const num = (s: string) => { const x = parseFloat(s.replace(/,/g, '')); return Number.isFinite(x) && x > 0 ? x : null; };

function Copy({ v }: { v: number }) {
  const [ok, setOk] = useState(false), t = fp(v);
  return <button onClick={async () => { try { await navigator.clipboard.writeText(t); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* 不能複製就算了 */ } }} className="num font-black text-fs-body-lg leading-tight min-h-[44px] text-left" aria-label={`複製 ${t}`}>{t}<span className="block text-fs-note font-normal text-text-s leading-tight">{ok ? '已複製' : '點一下複製'}</span></button>;
}
function Field({ label, value, onChange, unit, hint }: { label: string; value: string; onChange: (v: string) => void; unit: string; hint?: string }) {
  return (
    <label className="block py-2">
      <span className="block text-fs-body font-bold">{label}</span>
      <span className="flex items-center gap-2 mt-1"><input inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} placeholder={hint} className="flex-1 min-w-0 min-h-[48px] px-3 rounded-ctl bg-page text-t1 num text-fs-body-lg placeholder:text-text-s placeholder:text-fs-body" /><span className="text-fs-body text-text-s w-6">{unit}</span></span>
    </label>
  );
}

export default function AlertPage() {
  const id = decodeURIComponent(String(useParams().id));
  const { data, error, loading, reload } = useS3Api<AlertsResp>(`/api/alerts?id=${encodeURIComponent(id)}`, 60_000);
  const a = data?.alerts[0] ?? null, now = useNow(5_000), setExtra = usePriceStore(s => s.setExtraSymbols), tick = usePriceStore(s => (a ? s.prices[a.sym]?.price : 0)) || null;
  const [entryS, setEntry] = useState(''), [loseS, setLose] = useState(''), [levS, setLev] = useState(''), [exitS, setExit] = useState(''), [riskS, setRisk] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (a) setExtra([a.sym]); }, [a?.sym, setExtra]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (s.lose) setLose(s.lose); if (s.lev) setLev(s.lev); } catch { /* 沒存過 */ } }, []);
  const per = data?.prefs.risk.per;
  useEffect(() => { if (per) setLose(x => x || String(per)); }, [per]);
  useEffect(() => { const m = a?.mine; setRisk(m?.u ? String(m.u) : ''); }, [a?.mine?.u]);   // eslint-disable-line react-hooks/exhaustive-deps
  const remember = (lose: string, lev: string) => { setLose(lose); setLev(lev); try { localStorage.setItem(KEY, JSON.stringify({ lose, lev })); } catch { /* 存不了就下次再填 */ } };

  if (!a) return <div><Back />{loading && <Loading />}{error && <ErrorBox text={error} />}</div>;
  const s = canEnter(a, tick, now), typed = num(entryS), entry = a.mine?.px ?? typed ?? (s.go === 'ok' && tick ? tick : a.ref), tp = tpFrom(a, entry), wrong = a.side * (entry - a.stop) <= 0;
  const p = plan(a, entry, num(loseS) ?? 0, num(levS), COST), swPct = Math.abs(1 - a.stop / entry) * 100;
  const post = async (mine: { px: number | null; exit?: number; u?: number }, done: string) => {
    setBusy(true); setMsg('');
    try {
      const j = await (await appFetch('/api/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mine: { id: a.id, ...mine } }) })).json();
      setMsg(j.ok ? done : j.reason ?? '沒有存成功，再試一次'); await reload();
    } catch { setMsg('連不上，再試一次'); } finally { setBusy(false); }
  };
  const m = a.mine, runR = m?.state === 'open' && tick ? a.side * (tick / m.px - 1) / Math.abs(1 - a.stop / m.px) : null;
  // 加上這一單，全部碰到停損一共虧多少
  const rp = data!.prefs.risk, o = data?.others ?? { n: 0, u: 0, unknown: 0 }, lose = num(loseS), tot = lose ? level(o.u + lose, o.n + 1, rp) : null, room = tot?.limit != null ? tot.limit - o.u : null, advise = perTrade(rp, data?.risk?.many);
  const good = s.go === 'ok', mayEnter = !m && (a.state === 'open' || a.test);
  return (
    <div>
      <Back />
      <div className="flex items-center gap-3 pb-3">
        <SideBox side={a.side} />
        <div className="min-w-0"><p className="text-fs-h1 font-black leading-tight">{coin(a.sym)} {a.side > 0 ? '做多' : '做空'}{a.hold && <span className="ml-2 align-middle inline-block px-3 leading-7 rounded-full border border-t1 text-fs-body font-bold">{KIND[a.hold.kind]}</span>}{a.tag && <span className="ml-1 align-middle inline-block px-3 leading-7 rounded-full border border-t1 text-fs-body font-bold">{a.tag}</span>}</p><p className="text-text-s text-fs-body leading-snug">{a.name}{a.badge ? `（${a.badge}）` : ''}・{fmtT(a.ts)}</p></div>
      </div>
      {a.test && <p className="bg-card rounded-card p-4 mb-3 font-bold text-fs-body">這是測試單，不要照著下單。</p>}
      {a.muted && <p className="bg-card rounded-card p-4 mb-3 text-fs-body">這張當時沒有通知你：{a.muted}。</p>}
      {!m && (
        <section className={`rounded-card p-4 mb-3 ${good ? 'bg-sel-bg text-sel-fg' : 'bg-card'}`} aria-live="polite">
          <p className="text-fs-h2 font-black leading-tight">{s.text}</p>
          <p className="num text-fs-body mt-1">{tick ? `現價 ${fp(tick)}` : '現價讀取中'}{a.state === 'open' && now < a.validUntil ? `・${fmtT(a.validUntil).split(' ')[1]} 前有效，還剩 ${left(a.validUntil - now)}` : ''}{a.state !== 'open' && a.r != null ? `・${sgn(a.r, 2, 'R')}` : ''}</p>
        </section>
      )}
      {m && (
        <Section title="你的這一單" right={END[m.state]}>
          <p className={`num font-black text-fs-hero leading-none ${tone(m.r ?? runR)}`}>{m.r != null ? sgn(m.r, 2, 'R') : runR != null ? sgn(runR, 2, 'R') : '—'}</p>
          <p className="num text-fs-body mt-2">進場 {fp(m.px)}{m.exitPx ? `，出場 ${fp(m.exitPx)}` : tick ? `，現價 ${fp(tick)}` : ''}</p>
          {m.state === 'open' && <Note className="mt-1">{a.endAt === null ? '沒有時間限制，放到碰到停損或停利，碰到就全部出場。' : `最晚 ${fmtT(a.endAt)} 出場，不管有沒有碰到停利。`}</Note>}
        </Section>
      )}
      <Section title="價位">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <div><p className="text-text-s text-fs-note">{m ? '你的進場' : typed ? '你填的進場' : good && tick ? '進場（現價）' : '進場（訊號價）'}</p><Copy v={entry} /></div>
          <div><p className="text-text-s text-fs-note">停損（離進場 {swPct.toFixed(1)}%）</p><Copy v={a.stop} /></div>
          <div><p className="text-text-s text-fs-note">停利（賺停損的 {a.rr} 倍）</p><Copy v={tp} /></div>
          <div><p className="text-text-s text-fs-note">不要追（{a.side > 0 ? '高於' : '低於'}這個價）</p><Copy v={a.chase} /></div>
        </div>
        {a.hold && <p className="text-fs-body font-bold leading-[1.7] mt-3">{KIND[a.hold.kind]}：{holdText(a.hold)}。</p>}
        <div className="mt-3"><KV items={[['訊號出來時的價格', fp(a.ref)], ['走反了先不要進', `${a.side > 0 ? '低於' : '高於'} ${fp(a.giveUp)}`], ['最晚出場', a.endAt === null ? '沒有限制' : fmtT(a.endAt)]]} /></div>
        <Note className="mt-2">停損不要動。進場價跟訊號價不一樣時，停利已經照你的進場價重算。價格是幣安的，跟 BingX 會差一點點。</Note>
      </Section>
      {a.odds && (
        <Section title={oddsText(a.odds).win} right="過去這個做法">
          <p className="num text-fs-body leading-[1.7]">{oddsText(a.odds).size}。</p>
          <Note className="mt-1">{a.odds.win < 50 ? '輸的次數比贏的多，是靠贏的時候賺比較多。' : '贏輸次數差不多，是靠贏的時候賺比較多。'}這是過去的平均，不是這一張會贏的機率。</Note>
        </Section>
      )}
      <Section title="為什麼進場">
        <ul className="text-fs-body leading-[1.8] space-y-1">{a.why.map(w => <li key={w} className="flex gap-2"><span aria-hidden>・</span><span>{w}</span></li>)}</ul>
        {a.record && <Note className="mt-3">{a.record}</Note>}
      </Section>
      <Section title="K 線圖" right={TF_TEXT[a.chart.tf] ?? a.chart.tf}><AlertChart a={a} entry={wrong ? a.ref : entry} tp={wrong ? a.tp : tp} /></Section>
      {mayEnter && s.go !== 'done' && s.go !== 'late' && (
        <Section title="算要下多少">
          {(data?.same?.mine ?? 0) > 0 ? <p className="text-fs-body font-bold leading-[1.7] mb-1">你還有 {data!.same!.mine} 單也在{a.side > 0 ? '做多' : '做空'}，行情反過來會一起賠，看一下下面的合計。</p>
            : (data?.same?.all ?? 0) >= 3 ? <Note className="mb-1">現在還有 {data!.same!.all} 張推薦單也是{a.side > 0 ? '做多' : '做空'}，通常會一起賺、一起賠，每張下小一點。</Note> : null}
          <Field label="碰到停損時，最多願意虧多少" unit="U" hint={advise ? `建議最多 ${fu(advise)}` : '自己填，例如 5'} value={loseS} onChange={v => remember(v, levS)} />
          <Field label="用幾倍槓桿（可以不填）" unit="倍" value={levS} onChange={v => remember(loseS, v)} />
          <Field label="打算進場的價格（可以不填）" unit="" hint={`不填就用 ${fp(entry)}`} value={entryS} onChange={setEntry} />
          {wrong ? <p className="text-fs-body font-bold mt-2">這個進場價已經超過停損 {fp(a.stop)} 了，檢查一下。</p> : p ? (
            <div className="mt-2">
              <p className="text-text-s text-fs-note">下單金額（倉位價值）</p>
              <p className="num font-black text-fs-hero leading-none">{p.notional.toFixed(1)}U</p>
              <div className="mt-3"><KV items={[['數量', `${fmtQty(p.qty)} ${coin(a.sym)}`], ...(p.margin != null ? [['要準備的保證金', `${p.margin.toFixed(1)}U`] as [string, string]] : []), ['碰到停損', `約虧 ${p.loss.toFixed(2)}U`], ['碰到停利', `約賺 ${p.gain.toFixed(2)}U`]]} /></div>
              {p.warn && <p className="text-fs-body font-bold mt-3">{p.warn}</p>}
              {tot && (o.n > 0 || rp.capital) && (
                <div className="mt-3 border-t border-hair pt-3">
                  <p className="text-fs-body leading-[1.7]">{o.n ? `加上你手上的 ${o.n} 單，全部碰到停損` : '這單碰到停損'}一共虧 <b className="num">{fu(tot.u)}U</b>{tot.pct != null ? `，資金的 ${tot.pct.toFixed(1)}%` : ''}。{o.unknown ? `有 ${o.unknown} 單沒填金額，沒算進去。` : ''}</p>
                  {tot.over && <p role="status" className="text-fs-body font-bold leading-[1.7]">超過你設的 {rp.maxPct}% 了。{room! > 0 ? `這單最多虧 ${fu(room!)}U 才在上限內。` : '你手上的單已經到上限，這單先不要下，或先把別單減小。'}</p>}
                </div>
              )}
              <Note className="mt-2">已經算進手續費。快速跳價時，實際可能虧得比這個多。</Note>
            </div>
          ) : <Note className="mt-1">填了願意虧的金額，這裡就會算出要下多少。</Note>}
        </Section>
      )}
      <Section title={m ? '這筆紀錄' : '進場後記一下'}>
        {mayEnter && !a.test && (<>
          <p className="text-fs-body leading-[1.7]">在 BingX 下完單後按這裡，App 會幫你追到結束，算你自己的成績。這不會下單。</p>
          <Field label="實際成交價" unit="" hint={fp(entry)} value={entryS} onChange={setEntry} />
          <Field label="碰到停損約虧多少（算總風險用）" unit="U" value={loseS} onChange={v => remember(v, levS)} />
          <div className="mt-3"><Btn disabled={busy || wrong} onClick={() => post({ px: entry, ...(lose ? { u: lose } : {}) }, '記好了')}>我進場了，價格 {fp(entry)}</Btn></div>
        </>)}
        {a.test && <Note>測試單不能記進場。</Note>}
        {!m && !mayEnter && <Note>這張單已經結束，不能再記進場。</Note>}
        {m?.state === 'open' && (<>
          <Field label="碰到停損約虧多少（算總風險用）" unit="U" value={riskS} onChange={setRisk} />
          {num(riskS) && num(riskS) !== m.u ? <Btn disabled={busy} onClick={() => post({ px: m.px, u: num(riskS)! }, '記好了')}>存這個金額</Btn> : null}
          <Field label="自己先出場了？填出場價" unit="" value={exitS} onChange={setExit} />
          <div className="flex flex-wrap gap-2 mt-1"><Btn disabled={busy || !num(exitS)} onClick={() => post({ px: m.px, exit: num(exitS)! }, '記好了')}>我出場了</Btn></div>
        </>)}
        {m && <button disabled={busy} onClick={() => post({ px: null }, '已經拿掉紀錄')} className="mt-2 underline underline-offset-4 text-fs-body min-h-[44px]">記錯了，拿掉這筆</button>}
        {msg && <p role="status" className="font-bold text-fs-body mt-2">{msg}</p>}
      </Section>
    </div>
  );
}
const Back = () => <a href="/alerts" className="inline-flex items-center min-h-[44px] text-fs-body underline underline-offset-4">← 所有推薦單</a>;
