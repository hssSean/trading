'use client';
// 紙上單：一句話一列，點開看進場理由、止損到進場到現價的線、數值。
import type { PfTrade, PortfolioResp } from '@/lib/portfolio/build';
import { STRATEGY_LABEL } from '@/lib/portfolio/build';
import { entryReason, exitPlan, exitReason } from '@/lib/portfolio/explain';
import { openR, openRStatus } from '@/lib/portfolio/metrics';
import { tradeSentence } from '@/lib/portfolio/sentence';
import { fmtD, fmtPx, fmtT, fmtU } from '@/components/s3/ui';
import { Entry, KV, PriceLine, gl, sgn, tone } from './ui';

const coinOf = (x: string) => x.replace(/USDT$/, '');

export function PaperTradeEntry({ t, d, price }: { t: PfTrade; d: PortfolioResp; price?: number | null }) {
  const done = t.status === 'done';
  const st = done ? ({ ok: true } as const) : openRStatus(t, d.ledgerRunAt, d.now);
  const R = done ? (t.netR ?? null) : st.ok ? openR(t, price ?? null) : null;
  const why = entryReason(t, d.dsHi);
  const plan = exitPlan(t);
  const noStop = t.kind === 'DS';
  const valueText = R == null ? (!done && st.ok ? '取價中' : '—') : sgn(R, 2, 'R');
  const pnl = done ? (t.pnlUsdt ?? null) : R != null ? R * t.riskUsdt : null;
  const value2 = pnl == null ? undefined : `${gl(pnl)} ${sgn(pnl, 2, 'U')}`;
  return (
    <Entry side={t.side} title={coinOf(t.symbol)} sub={`${STRATEGY_LABEL[t.acct]}${done ? '' : '・持倉中'}`} value={valueText} value2={value2} valueClass={tone(done ? t.netR : R)}>
      <p className="mb-2 font-bold">{tradeSentence(t)}</p>
      {done ? (
        <p className="mb-1"><b className={tone(t.netR)}>{gl(t.netR)} {sgn(t.netR, 2, 'R')}</b>（{fmtU(t.pnlUsdt)}）。{fmtT(t.entryT)} 進場，{fmtT(t.exitT)} 平倉。</p>
      ) : st.ok ? (
        <p className="mb-1">現在 <b className={tone(R)}>{R == null ? '還沒抓到現價' : `${gl(R)} ${sgn(R, 2, 'R')}`}</b>（未扣手續費與資金費）。1R ＝ 這單停損會虧的金額，約 {t.riskUsdt.toFixed(2)}U。</p>
      ) : (
        <p className="mb-1 font-bold">⚠ {st.reason}</p>
      )}
      <PriceLine stop={noStop ? null : t.stop} entry={t.entry} now={done ? (t.exitPx ?? null) : (st.ok ? (price ?? null) : null)} side={t.side} fmt={fmtPx} nowLabel={done ? '出場' : '現價'} />
      <h3 className="font-black text-fs-body-lg mt-3 mb-1">為什麼進場</h3>
      {why.lines.map((l, i) => <p key={i} className={`mb-1 ${why.recorded ? '' : 'text-text-s'}`}>{l}</p>)}
      <h3 className="font-black text-fs-body-lg mt-3 mb-1">{done ? '怎麼出場' : '什麼時候出場'}</h3>
      <p className="mb-2">{done ? exitReason(t) : plan.rule}</p>
      <KV items={[
        ['策略', STRATEGY_LABEL[t.acct]],
        ['進場價', fmtPx(t.entry)],
        ['止損', noStop ? '無（持有 24 小時）' : fmtPx(t.stop)],
        [done ? '出場價' : '停利', done ? fmtPx(t.exitPx) : plan.tpText],
        ['這單最多賠', `${t.riskUsdt.toFixed(2)}U（＝ 1R）`],
        ['進場時間', fmtT(t.entryT)],
        ...(done ? [['出場時間', fmtT(t.exitT)] as [string, string]] : []),
      ]} />
      <p className="text-text-s text-fs-note mt-2">{fmtD(t.entryT)} 的訊號數值取自當時存下的紀錄；沒存的寫「當時沒有記錄」。</p>
    </Entry>
  );
}
