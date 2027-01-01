'use client';
// 推薦單：現在有哪些單可以看、之前的結果、通知設定。只通知，不會幫你下單。
import { useEffect, useMemo, useState } from 'react';
import { useS3Api } from '@/lib/s3s1/useS3Api';
import { appFetch } from '@/lib/appFetch';
import { usePriceStore } from '@/store/usePriceStore';
import type { AlertPrefs, AlertsResp } from '@/lib/alerts/types';
import { TF_TEXT, left, oddsText, tally } from '@/lib/alerts/view';
import { KIND, holdText } from '@/lib/alerts/scan';
import { RiskBox } from '@/components/alerts/RiskBox';
import { AlertRow } from '@/components/alerts/AlertRow';
import { Btn, KV, Note, Section, Tabs, sgn, tone } from '@/components/paper/ui';
import { Empty, ErrorBox, Loading, PageHeader, fmtT } from '@/components/s3/ui';
import { useNow } from '@/components/s3/HomeCards';

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function Score({ label, t }: { label: string; t: ReturnType<typeof tally> }) {
  if (!t) return <div><p className="text-text-s text-fs-note">{label}</p><p className="text-fs-body">還沒有</p></div>;
  return (
    <div className="min-w-0">
      <p className="text-text-s text-fs-note">{label}</p>
      <p className={`num font-black text-fs-body-lg leading-tight ${tone(t.avg)}`}>平均 {sgn(t.avg, 2, 'R')}</p>
      <p className={`num text-fs-body leading-snug ${tone(t.sum)}`}>加總 {sgn(t.sum, 1, 'R')}</p>
      <p className="num text-fs-note text-text-s">{t.n} 單，賺 {t.win} 單</p>
    </div>
  );
}

function Switch({ on, label, sub, onChange, busy }: { on: boolean; label: string; sub?: string; onChange: (v: boolean) => void; busy?: boolean }) {
  return (
    <button role="switch" aria-checked={on} disabled={busy} onClick={() => onChange(!on)} className="w-full flex items-center justify-between gap-3 text-left py-3 min-h-[52px] border-b border-hair last:border-b-0 disabled:opacity-60">
      <span className="min-w-0"><span className="block text-fs-body font-bold">{label}</span>{sub && <span className="block text-text-s text-fs-note leading-[1.6] whitespace-pre-line">{sub}</span>}</span>
      <span className={`shrink-0 min-w-[56px] text-center px-3 leading-8 rounded-ctl text-fs-body ${on ? 'bg-sel-bg text-sel-fg font-black' : 'bg-page text-text-s'}`}>{on ? '開' : '關'}</span>
    </button>
  );
}

export default function AlertsPage() {
  const { data, error, loading, reload } = useS3Api<AlertsResp>('/api/alerts', 30_000);
  const setExtra = usePriceStore(s => s.setExtraSymbols), prices = usePriceStore(s => s.prices), now = useNow(10_000);
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [tab, setTab] = useState<'done' | 'muted'>('done'), [limit, setLimit] = useState(15);
  useEffect(() => { if (data) setPrefs(data.prefs); }, [data]);
  const g = useMemo(() => {
    const all = data?.alerts ?? [], sent = all.filter(a => !a.muted);
    return {
      live: sent.filter(a => a.state === 'open' && now < a.validUntil && !a.mine), run: sent.filter(a => a.state === 'open' && (now >= a.validUntil || a.mine) || a.mine?.state === 'open' && a.state !== 'open'),
      done: sent.filter(a => a.state !== 'open' && a.mine?.state !== 'open' && !a.test), muted: all.filter(a => a.muted),
      lag: sent.filter(a => a.sentAt && !a.test).slice(0, 20).map(a => (a.sentAt! - a.ts) / 60_000),
    };
  }, [data, now]);
  useEffect(() => { setExtra(Array.from(new Set([...g.live, ...g.run].map(a => a.sym)))); }, [g, setExtra]);

  const post = async (body: unknown): Promise<Record<string, unknown> | null> => {
    setBusy(true); setMsg('');
    try {
      const r = await appFetch('/api/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json();
      if (!j.ok) { setMsg(j.reason ?? '沒有成功，再試一次'); return null; }
      return j;
    } catch { setMsg('連不上，再試一次'); return null; } finally { setBusy(false); }
  };
  const save = async (p: Partial<AlertPrefs>) => {
    const old = prefs; if (old) setPrefs({ ...old, ...p });
    const j = await post({ prefs: p }); setPrefs(j ? j.prefs as AlertPrefs : old);
  };
  const test = async () => {
    const j = await post({ test: true }); if (!j) return;
    setMsg(j.sent ? '測試通知送出了，幾秒內手機應該會跳出來。' : j.devices ? '測試單做好了，但手機沒收到通知，請到設定頁重新開一次手機推播。' : '測試單做好了，但還沒有手機開啟推播，請先到設定頁開啟。');
    reload();
  };

  const st = data?.status, price = (s: string) => prices[s]?.price || null, noRules = !!data && !data.rules.length;
  const h = data?.health, down = h?.state === 'down', err = !!st?.error && (st.errorAt ?? 0) > (st.lastScan ?? 0);
  const lag = g.lag.length ? g.lag.reduce((x, y) => x + y, 0) / g.lag.length : null;
  const gap = data?.health.quick ? 900_000 : 3_600_000, next = Math.floor(now / gap + 1) * gap;
  const both = [...g.live, ...g.run].filter(a => !a.test), up = both.filter(a => a.side > 0).length, big = Math.max(up, both.length - up);
  const list = tab === 'done' ? g.done : g.muted;
  return (
    <div>
      <PageHeader title={!data ? '讀取推薦單中…' : noRules ? '規則還沒放進來，所以還不會有推薦單' : down ? '檢查停了，現在有單也不會通知你' : g.live.length ? `現在有 ${g.live.length} 張推薦單可以看` : '現在沒有推薦單，有的時候會通知你'}
        sub={data && !noRules && !down ? `${h?.quick ? '每 15 分鐘收盤後檢查一次' : '每個整點收盤後檢查一次'}，下一次大約 ${left(next - now)}後。這裡只通知，要不要下單、下多少都由你決定。` : undefined} />
      {loading && !data && <Loading />}
      {error && <ErrorBox text={error} />}
      {down ? <ErrorBox text={`上次檢查成功是 ${fmtT(st?.lastScan)}，之後的單都沒有看到。${err ? `原因：抓行情失敗（${st!.error}）。` : '原因：排程沒有來。'}恢復後會通知你。`} />
        : err && <ErrorBox text={`剛剛那次檢查沒有成功（${st!.error}），會再試。上次成功是 ${fmtT(st?.lastScan)}。`} />}
      {st?.pushFail && prefs?.push && <ErrorBox text={`${fmtT(st.pushFail)} 的通知沒有送到手機。請到設定頁把手機推播關掉再開一次，再回來送一則測試通知。`} />}
      {data && (
        <>
          {big >= 3 && <p className="bg-card rounded-card p-4 mb-3 text-fs-body leading-[1.7]"><b>現在 {both.length} 張裡有 {big} 張是{up === big ? '做多' : '做空'}。</b>同方向的單通常一起賺、一起賠，等於押同一邊。想全跟，就每張下小一點，下面有幫你算。</p>}
          {g.live.length > 0 && <Section title="現在可以看的單">{g.live.map(a => <AlertRow key={a.id} a={a} price={price(a.sym)} now={now} mode="live" />)}</Section>}
          {g.run.length > 0 && <Section title="還在進行的單" right="照現價算">{g.run.map(a => <AlertRow key={a.id} a={a} price={price(a.sym)} now={now} mode="run" />)}</Section>}
          {prefs && !noRules && <RiskBox data={data} risk={prefs.risk} busy={busy} onSave={r => save({ risk: r })} />}
          <Section title="上線後的成績">
            <div className="grid grid-cols-2 gap-4"><Score label="你記的單" t={tally((data.alerts).map(a => a.test ? undefined : a.mine?.r))} /><Score label="所有推薦單" t={tally(g.done.map(a => a.r))} /></div>
            <Note className="mt-3">R 是「碰到停損會虧的金額」的倍數，已扣手續費。「所有推薦單」是假設訊號一出來就進場，你手動會晚一點，結果會比較差。</Note>
          </Section>
          <Section title="之前的單">
            <Tabs value={tab} onChange={v => { setTab(v); setLimit(15); }} options={[['done', `結束的 ${g.done.length}`], ['muted', `沒通知的 ${g.muted.length}`]]} />
            {list.length === 0 && <Empty text={tab === 'done' ? '還沒有結束的單。' : '沒有被略過的單。'} />}
            {list.slice(0, limit).map(a => <AlertRow key={a.id} a={a} price={null} now={now} mode={tab} />)}
            {list.length > limit && <div className="mt-3"><Btn onClick={() => setLimit(l => l + 30)}>再顯示 {Math.min(30, list.length - limit)} 張</Btn></div>}
            {tab === 'muted' && <Note className="mt-3">條件有成立，但名額滿了或你關掉了，所以沒有通知。留著是為了看錯過了什麼。</Note>}
          </Section>
          {prefs && (
            <Section title="通知設定" id="settings">
              <Switch on={prefs.push} label="有推薦單時通知手機" sub="關掉後，單子還是會出現在這一頁，檢查停掉也不會通知。" onChange={v => save({ push: v })} busy={busy} />
              <Switch on={prefs.results} label="我記的單結束時也通知" onChange={v => save({ results: v })} busy={busy} />
              <Switch on={prefs.daily !== null} label="每天報一次平安" sub="告訴你過去一天檢查了幾次、出了幾張單。檢查停掉會馬上另外通知，跟這個開關無關。" onChange={v => save({ daily: v ? 9 : null })} busy={busy || !prefs.push} />
              {prefs.daily !== null && (
                <label className="flex items-center gap-2 py-3 border-b border-hair text-fs-body">每天
                  <select value={prefs.daily} disabled={busy} onChange={e => save({ daily: +e.target.value })} className="min-h-[44px] px-3 rounded-ctl bg-page text-t1 num text-fs-body">
                    {HOURS.map(x => <option key={x} value={x}>{String(x).padStart(2, '0')}:00</option>)}
                  </select>報平安
                </label>
              )}
              <Switch on={!!prefs.quiet} label="睡覺時間不要吵" sub={prefs.quiet ? '這段時間的單不會通知，也不會補通知。平安和檢查停掉的通知，會等這段時間過了再送。' : undefined} onChange={v => save({ quiet: v ? [0, 8] : null })} busy={busy} />
              {prefs.quiet && (
                <div className="flex items-center gap-2 py-3 border-b border-hair text-fs-body">
                  {([0, 1] as const).map(i => (
                    <label key={i} className="flex items-center gap-2">{i ? '到' : '從'}
                      <select value={prefs.quiet![i]} disabled={busy} onChange={e => { const q: [number, number] = [...prefs.quiet!]; q[i] = +e.target.value; save({ quiet: q }); }} className="min-h-[44px] px-3 rounded-ctl bg-page text-t1 num text-fs-body">
                        {HOURS.map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2 mt-4"><Btn onClick={test} disabled={busy}>送一則測試通知</Btn><a href="/settings#push" className="inline-flex items-center min-h-[44px] px-2 text-fs-body underline underline-offset-4">開啟手機推播</a></div>
              {msg && <p role="status" className="font-bold text-fs-body mt-3">{msg}</p>}
            </Section>
          )}
          {data.rules.length > 0 && prefs && (
            <Section title="哪些做法會推薦">
              {data.rules.map(r => {
                const on = !prefs.off.includes(r.id);
                return <Switch key={r.id} on={on} busy={busy} label={`${r.name}${r.badge ? `（${r.badge}）` : ''}`} sub={`${r.side > 0 ? '做多' : '做空'}・${r.hours ? `每天 ${r.hours.map(h => `${String(h).padStart(2, '0')}:00`).join('、')} 看一次` : `看 ${TF_TEXT[r.tf] ?? r.tf} K 線`}${r.hold ? `\n${KIND[r.hold.kind]}，${holdText(r.hold)}` : ''}${r.odds ? `\n${oddsText(r.odds).win}・${oddsText(r.odds).size}` : ''}${r.record ? `\n${r.record}` : ''}`} onChange={v => save({ off: v ? prefs.off.filter(x => x !== r.id) : [...prefs.off, r.id] })} />;
              })}
              {data.notes.map(n => <Note key={n} className="mt-3">{n}</Note>)}
            </Section>
          )}
          <Section title="檢查狀況" id="health" right={h?.state === 'ok' ? '正常' : down ? '停了' : undefined}>
            <KV items={[...(h?.total ? [[h.total >= 24 ? '過去一天' : '開始記錄後', `整點 ${h.total} 次成功 ${h.ok} 次`] as [string, string]] : []), ...(h?.quick?.total ? [['每 15 分鐘', `${h.quick.total} 次成功 ${h.quick.ok} 次`] as [string, string]] : []), ['上次檢查', fmtT(st?.lastScan)], ['看了幾個幣', st?.coins ? `${st.coins} 個` : '—'], ['收盤到通知', lag == null ? '還沒有資料' : `平均 ${lag.toFixed(1)} 分鐘`]]} />
            {!!h?.missed.length && <p className="num text-fs-body leading-[1.7] mt-2">漏掉的整點：{h.missed.map(fmtT).join('、')}</p>}
            {h?.quick?.state === 'down' && <p className="text-fs-body font-bold leading-[1.7] mt-2">每 15 分鐘那一輪停了，最近一次成功是 {fmtT(h.quick.last)}。看 15 分 K 的單現在不會通知你。</p>}
            <Note className="mt-2">整個網站或手機推播壞掉的時候，通知也送不出來。所以有開每天報平安的話，時間到了沒收到，就是該來看一下。</Note>
          </Section>
        </>
      )}
    </div>
  );
}
