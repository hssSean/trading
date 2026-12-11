// 帳戶（投資組合）層級的風控（2026-12-12）。
//
// 問題：S3-A、S3-B、S1、BR 共用同一個帳戶，各自的風險上限都是 20%，彼此不知道對方——同時開滿 = 帳戶 80% 在風險中，
// 而且幾乎全是同方向的山寨幣（彼此相關係數通常 0.6～0.9），實際上是一筆大賭注。這裡在「任何策略開新倉前」看全帳戶：
//   1. 帳戶回撤停機：權益 < 歷史高點 ×（1 − maxDrawdown）→ 所有策略停開新倉
//   2. 總風險：所有持倉「打到止損會虧的錢」＋這筆 ≤ 權益 × maxTotalRisk
//   3. 同方向風險：同方向的總和 ≤ 權益 × maxSideRisk
//   4. 相關性調整後的風險：σ = √(ΣΣ ρᵢⱼ rᵢ rⱼ)，ρ = 同幣 1、同方向 rho、反方向 −rho，≤ 權益 × maxCorrRisk
// 純函數（tests/portfolioGuard.test.ts）；live-runner 組資料、呼叫，s3aLive／s1brLive 在下單前問它。
// 只會多擋單、不會多開單。

export type Side = 1 | -1;
export interface RiskPos { strategy: string; symbol: string; side: Side; riskUsdt: number }
export interface PortfolioLimits {
  maxTotalRisk: number;   // 例 0.15
  maxSideRisk: number;    // 例 0.12
  maxCorrRisk: number;    // 例 0.10
  maxDrawdown: number;    // 例 0.25
  rho: number;            // 例 0.7
}
export const DEFAULT_RHO = 0.7;

export interface GuardInput { equity: number; peakEquity: number; positions: RiskPos[]; candidate: RiskPos; limits: PortfolioLimits }
export interface GuardResult {
  ok: boolean; reason: string | null;
  totalRisk: number; sideRisk: number; corrRisk: number; drawdown: number;
}

/** 一個部位「打到目前止損會虧的錢」：剩餘數量 × max(0, 方向 ×（進場 − 止損））。止損移到保本以上 = 0 */
export function openRiskUsdt(p: { side: Side; entry: number; stop: number; qty: number }): number {
  return Math.max(0, p.qty * p.side * (p.entry - p.stop));
}

export function corrRisk(ps: RiskPos[], rho: number): number {
  let v = 0;
  for (const a of ps) for (const b of ps) {
    const r = a === b || a.symbol === b.symbol ? (a.side === b.side ? 1 : -1) : (a.side === b.side ? rho : -rho);
    v += r * a.riskUsdt * b.riskUsdt;
  }
  return Math.sqrt(Math.max(0, v));
}

export function checkPortfolio(i: GuardInput): GuardResult {
  const { equity, peakEquity, limits: L } = i;
  const all = [...i.positions, i.candidate];
  const drawdown = peakEquity > 0 ? Math.max(0, 1 - equity / peakEquity) : 0;
  const totalRisk = equity > 0 ? all.reduce((a, p) => a + p.riskUsdt, 0) / equity : Infinity;
  const sideRisk = equity > 0 ? all.filter(p => p.side === i.candidate.side).reduce((a, p) => a + p.riskUsdt, 0) / equity : Infinity;
  const cr = equity > 0 ? corrRisk(all, L.rho) / equity : Infinity;
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  let reason: string | null = null;
  if (!(equity > 0)) reason = '讀不到帳戶權益';
  else if (drawdown > L.maxDrawdown) reason = `帳戶回撤 ${pct(drawdown)} > ${pct(L.maxDrawdown)}（全部策略停開新倉）`;
  else if (totalRisk > L.maxTotalRisk + 1e-9) reason = `帳戶總風險 ${pct(totalRisk)} > ${pct(L.maxTotalRisk)}`;
  else if (sideRisk > L.maxSideRisk + 1e-9) reason = `同方向風險 ${pct(sideRisk)} > ${pct(L.maxSideRisk)}`;
  else if (cr > L.maxCorrRisk + 1e-9) reason = `相關性調整後風險 ${pct(cr)} > ${pct(L.maxCorrRisk)}`;
  return { ok: reason == null, reason, totalRisk, sideRisk, corrRisk: cr, drawdown };
}

/** 環境變數 → 上限；四個都沒設 = null（testnet：只記錄「會擋」，不擋）。設了一部分就用保守預設補齊 */
export function limitsFromEnv(env: Record<string, string | undefined>): PortfolioLimits | null {
  const n = (k: string) => { const v = Number(env[k]); return Number.isFinite(v) && v > 0 ? v : undefined; };
  const v = { maxTotalRisk: n('PORTFOLIO_MAX_RISK'), maxSideRisk: n('PORTFOLIO_MAX_SIDE_RISK'), maxCorrRisk: n('PORTFOLIO_MAX_CORR_RISK'), maxDrawdown: n('PORTFOLIO_MAX_DD') };
  if (Object.values(v).every(x => x == null)) return null;
  return { maxTotalRisk: v.maxTotalRisk ?? 0.15, maxSideRisk: v.maxSideRisk ?? 0.12, maxCorrRisk: v.maxCorrRisk ?? 0.10, maxDrawdown: v.maxDrawdown ?? 0.25, rho: n('PORTFOLIO_RHO') ?? DEFAULT_RHO };
}
/** 沒設時拿來「影子判斷」的保守值（只記錄，不擋） */
export const SHADOW_LIMITS: PortfolioLimits = { maxTotalRisk: 0.15, maxSideRisk: 0.12, maxCorrRisk: 0.10, maxDrawdown: 0.25, rho: DEFAULT_RHO };
