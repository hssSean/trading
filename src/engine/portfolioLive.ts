// live-runner 的帳戶層級風控組合器：讀兩個真倉模組的持倉（Redis s3a-live:pos、s1br-live:pos）、
// 帳戶權益與歷史高點（portfolio:meta.peak），呼叫 portfolioGuard.checkPortfolio。
//   * 上限有設（PORTFOLIO_* 環境變數）：照判斷擋單
//   * 沒設（testnet 預設）：影子模式——用保守值判斷，會擋時只記錄＋推播一次，不擋（不改 testnet 實驗）
// 讀不到持倉或權益時：有設上限 = 擋（看不到風險就不能加風險）；影子模式 = 放行。
import { checkPortfolio, openRiskUsdt, SHADOW_LIMITS, type PortfolioLimits, type RiskPos, type Side } from './portfolioGuard';

export interface PortfolioStore {
  hgetall(key: string): Promise<Record<string, unknown> | null>;
  hset(key: string, kv: Record<string, string>): Promise<unknown>;
}
const parse = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

export async function readPositions(store: PortfolioStore): Promise<RiskPos[]> {
  const out: RiskPos[] = [];
  for (const [sym, v] of Object.entries((await store.hgetall('s3a-live:pos')) ?? {})) {
    const p = parse<{ entry: number; stop: number; qty0: number; tpQty: number; partial: boolean }>(v);
    out.push({ strategy: 's3', symbol: sym, side: 1, riskUsdt: openRiskUsdt({ side: 1, entry: p.entry, stop: p.stop, qty: p.qty0 - (p.partial ? p.tpQty : 0) }) });
  }
  for (const v of Object.values((await store.hgetall('s1br-live:pos')) ?? {})) {
    const p = parse<{ acct: string; symbol: string; side: Side; entry: number; stop: number; qty0: number; tpQty: number; partial: boolean }>(v);
    out.push({ strategy: p.acct, symbol: p.symbol, side: p.side, riskUsdt: openRiskUsdt({ side: p.side, entry: p.entry, stop: p.stop, qty: p.qty0 - (p.partial ? p.tpQty : 0) }) });
  }
  return out;
}

export function makePortfolioCheck(o: {
  store: PortfolioStore; equity: () => Promise<number>; limits: PortfolioLimits | null;
  log: (m: string) => void; notify: (title: string, body: string) => Promise<void>; now: () => number;
}) {
  let shadowNotified = '';
  return async (cand: RiskPos): Promise<{ ok: boolean; reason: string | null }> => {
    const enforce = o.limits != null;
    let equity: number, positions: RiskPos[], peak: number;
    try {
      [equity, positions] = await Promise.all([o.equity(), readPositions(o.store)]);
      const meta = (await o.store.hgetall('portfolio:meta')) ?? {};
      peak = Math.max(Number(meta.peak ?? 0) || 0, equity);
      if (peak > (Number(meta.peak ?? 0) || 0)) await o.store.hset('portfolio:meta', { peak: String(peak), peakAt: String(o.now()) });
    } catch (e) {
      const why = `讀不到帳戶持倉或權益（${String(e).slice(0, 80)}）`;
      return enforce ? { ok: false, reason: why } : { ok: true, reason: null };
    }
    const r = checkPortfolio({ equity, peakEquity: peak, positions, candidate: cand, limits: o.limits ?? SHADOW_LIMITS });
    const line = `總 ${(r.totalRisk * 100).toFixed(1)}%、同向 ${(r.sideRisk * 100).toFixed(1)}%、相關調整 ${(r.corrRisk * 100).toFixed(1)}%、回撤 ${(r.drawdown * 100).toFixed(1)}%`;
    await o.store.hset('portfolio:meta', { last: JSON.stringify({ at: o.now(), cand: `${cand.strategy} ${cand.symbol}`, ok: r.ok, reason: r.reason, enforce, totalRisk: r.totalRisk, sideRisk: r.sideRisk, corrRisk: r.corrRisk, drawdown: r.drawdown }) });
    if (r.ok) return { ok: true, reason: null };
    if (enforce) {
      o.log(`   帳戶層級風控擋下 ${cand.strategy} ${cand.symbol}：${r.reason}（${line}）`);
      return { ok: false, reason: r.reason };
    }
    o.log(`   [影子] 帳戶層級風控「會擋」${cand.strategy} ${cand.symbol}：${r.reason}（${line}）；PORTFOLIO_* 沒設，照常進場`);
    const key = r.reason!.replace(/[\d.]+%/g, '');
    if (key !== shadowNotified) {
      shadowNotified = key;
      await o.notify('⚠ 帳戶層級風控（影子）會擋單', `${cand.strategy} ${cand.symbol}：${r.reason}。主網前要設 PORTFOLIO_* 上限`);
    }
    return { ok: true, reason: null };
  };
}
