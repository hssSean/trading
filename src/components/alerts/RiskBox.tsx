'use client';
// 總風險：手上的單全部碰到停損一共虧多少。只算給人看、超過就提醒，不擋單。
import { useEffect, useState } from 'react';
import type { AlertsResp, RiskPrefs } from '@/lib/alerts/types';
import { fu, level, mineRisk, openCount, perTrade } from '@/lib/alerts/risk';
import { Btn, Note, Section } from '@/components/paper/ui';

const num = (s: string) => { const x = parseFloat(s.replace(/,/g, '')); return Number.isFinite(x) && x > 0 ? x : null; };
const pct = (x: number) => `${x.toFixed(1)}%`;

function Line({ label, n, u, sub, p, unknown = 0 }: { label: string; n: number; u: number | null; sub?: string; p: RiskPrefs; unknown?: number }) {
  const l = u == null ? null : level(u, n, p);
  return (
    <div className="min-w-0">
      <p className="text-text-s text-fs-note">{label}</p>
      <p className={`num font-black text-fs-h2 leading-tight ${l?.over ? 'text-down' : ''}`}>{!n ? '沒有單' : l && (l.u > 0 || !unknown) ? `虧 ${fu(l.u)}U` : '還不知道'}</p>
      {n > 0 && l && l.u > 0 && l.pct != null && <p className={`num text-fs-body leading-snug ${l.over ? 'font-bold' : ''}`}>資金的 {pct(l.pct)}</p>}
      {sub && <p className="num text-fs-note text-text-s leading-snug">{sub}</p>}
    </div>
  );
}
function Num({ label, unit, value, onChange }: { label: string; unit: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block py-2">
      <span className="block text-fs-body font-bold">{label}</span>
      <span className="flex items-center gap-2 mt-1"><input inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} className="flex-1 min-w-0 min-h-[48px] px-3 rounded-ctl bg-page text-t1 num text-fs-body-lg" /><span className="text-fs-body text-text-s w-6">{unit}</span></span>
    </label>
  );
}

export function RiskBox({ data, risk, onSave, busy }: { data: AlertsResp; risk: RiskPrefs; onSave: (r: RiskPrefs) => void; busy?: boolean }) {
  const [open, setOpen] = useState(false), [cap, setCap] = useState(''), [per, setPer] = useState(''), [max, setMax] = useState('');
  useEffect(() => { setCap(risk.capital ? String(risk.capital) : ''); setPer(risk.per ? String(risk.per) : ''); setMax(String(risk.maxPct)); }, [risk.capital, risk.per, risk.maxPct]);
  const mine = mineRisk(data.alerts), all = openCount(data.alerts), advise = perTrade(risk, data.risk?.many), each = risk.per ?? advise;
  const lm = level(mine.u, mine.n, risk), la = each ? level(each * all.n, all.n, risk) : null;
  const edit = open || !risk.capital;
  const warn = lm.over ? `你手上的單加起來超過你設的 ${risk.maxPct}% 了。${mine.n} 單都想留著的話，每單最多虧 ${fu(lm.each!)}U 才在上限內，可以每單減一點。`
    : la?.over ? `${all.n} 張都照每張虧 ${fu(each!)}U 下，會超過你設的 ${risk.maxPct}%。想全跟的話，每張最多虧 ${fu(la.each!)}U。` : null;
  return (
    <Section title="全部碰到停損會虧多少" id="risk" right={risk.capital ? `上限 ${risk.maxPct}%` : undefined}>
      <div className="grid grid-cols-2 gap-4">
        <Line label="你有進場的" n={mine.n} u={mine.u} unknown={mine.unknown} p={risk} sub={mine.n ? `${mine.n} 單${mine.unknown ? `，${mine.unknown} 單沒填金額` : ''}` : undefined} />
        <Line label="推薦單全部都跟" n={all.n} u={each ? each * all.n : null} unknown={each ? 0 : 1} p={risk} sub={all.n ? `${all.n} 張：做多 ${all.long}、做空 ${all.short}${each ? `，每張虧 ${fu(each)}U` : ''}` : undefined} />
      </div>
      {warn && <p role="status" className="text-fs-body font-bold leading-[1.7] mt-3">{warn}</p>}
      {mine.unknown > 0 && <Note className="mt-2">沒填金額的單沒有算進去。點進那張單，補上碰到停損會虧多少。</Note>}
      {!edit && advise && <p className="text-fs-body leading-[1.7] mt-3">照你的資金 {fu(risk.capital!)}U，建議每張最多虧 <b className="num">{fu(advise)}U</b>。</p>}
      {edit ? (
        <div className="mt-2 border-t border-hair pt-2">
          <Num label="你拿來做這個的資金" unit="U" value={cap} onChange={setCap} />
          <Num label="每張打算虧多少（不填就用建議的）" unit="U" value={per} onChange={setPer} />
          <Num label="全部碰到停損，最多虧資金的" unit="%" value={max} onChange={setMax} />
          <div className="mt-2"><Btn disabled={busy || !num(cap) || !num(max)} onClick={() => { onSave({ capital: num(cap), per: num(per), maxPct: Math.min(100, Math.max(0.5, num(max)!)) }); setOpen(false); }}>存起來</Btn></div>
        </div>
      ) : <button onClick={() => setOpen(true)} className="mt-1 underline underline-offset-4 text-fs-body min-h-[44px]">改資金和上限</button>}
      <Note className="mt-2">{data.risk?.note ? `${data.risk.note}` : ''}這裡只提醒，不會擋單。快速跳價時可能虧得比這個多。</Note>
    </Section>
  );
}
