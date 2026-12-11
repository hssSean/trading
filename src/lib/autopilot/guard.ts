// 全自動流程在「執行端」的最後一道護欄（2026-12-12）。研究端 autopilot 只決定級別與資金（Redis autopilot:alloc），
// 任何自動上線的策略在 live-runner 下單前都必須呼叫 autopilotOrderAllowed——就算 alloc 被寫錯，也突破不了
// config/guardrails.json（只有人能改、程式只讀）。純函數，測試 tests/autopilotGuard.test.ts。
//
// 注意：目前還沒有「自動上線策略」的通用執行器（S3／S1／BR 有各自的模組，不經過這裡）。這個函數是執行器的必經介面，
// 寫好、測好，等第一個策略真的通過紙上階段再接。

import guardrailsJson from '../../../config/guardrails.json';

export interface Guardrails {
  autopilot_enabled: boolean; auto_replace_enabled: boolean;
  total_capital_usdt: number; per_strategy_capital_usdt: number; max_live_strategies: number; risk_per_trade: number;
  tiers: number[]; account_max_drawdown: number; daily_loss_usdt: number;
}
export const GUARDRAILS = guardrailsJson as unknown as Guardrails;

export interface AllocEntry { tier: number; capitalUsdt: number; riskPerTradeUsdt: number; family: string }
export interface AllocDoc { at: number; enabled: boolean; halted: string | null; sha256: string | null; alloc: Record<string, AllocEntry> }

export interface OrderCheckInput {
  guard: Guardrails;
  alloc: AllocDoc | null;
  killSwitchActive: boolean;
  haltFlag: string | null;            // Redis autopilot:halt
  strategy: string;                   // 版本 id（例 pool-trend@trend-75f1a192）
  riskUsdt: number;                   // 這筆打到止損會虧的錢
  openRiskByStrategy: Record<string, number>;   // 自動上線策略目前的持倉風險（USDT）
  equity: number; peakEquity: number;
  loss24hUsdt: number | null;         // 近 24 小時淨虧損（正數 = 虧）；null = 讀不到
}

const ALLOC_MAX_AGE_MS = 10 * 86_400_000;

export function autopilotOrderAllowed(i: OrderCheckInput, now: number): { ok: boolean; reason: string | null } {
  const g = i.guard;
  const no = (reason: string) => ({ ok: false, reason });
  if (!g.autopilot_enabled) return no('總開關關閉（config/guardrails.json autopilot_enabled=false）');
  if (i.killSwitchActive) return no('kill switch 啟動中');
  if (i.haltFlag) return no(`autopilot 已停機：${i.haltFlag}`);
  if (!i.alloc || !i.alloc.enabled) return no('沒有有效的資金分配（autopilot:alloc）');
  if (i.alloc.halted) return no(`研究端已停機：${i.alloc.halted}`);
  if (now - i.alloc.at > ALLOC_MAX_AGE_MS) return no('資金分配超過 10 天沒更新（研究端每週流程停了）');
  const a = i.alloc.alloc[i.strategy];
  if (!a || !(a.capitalUsdt > 0)) return no(`${i.strategy} 沒有分到資金`);
  const live = Object.keys(i.alloc.alloc).length;
  if (live > g.max_live_strategies) return no(`分配裡有 ${live} 個策略 > 上限 ${g.max_live_strategies}`);
  const allocated = Object.values(i.alloc.alloc).reduce((s, x) => s + x.capitalUsdt, 0);
  if (allocated > g.total_capital_usdt + 1e-6) return no(`分配總額 ${allocated} > 總資金上限 ${g.total_capital_usdt}`);
  const cap = Math.min(a.capitalUsdt, g.per_strategy_capital_usdt);
  const perTrade = Math.min(a.riskPerTradeUsdt, cap * g.risk_per_trade);
  if (!(i.riskUsdt > 0) || i.riskUsdt > perTrade * 1.0001) return no(`這筆風險 ${i.riskUsdt.toFixed(2)} > 每筆上限 ${perTrade.toFixed(2)} USDT`);
  const mine = (i.openRiskByStrategy[i.strategy] ?? 0) + i.riskUsdt;
  if (mine > cap * 0.2 + 1e-9) return no(`${i.strategy} 持倉風險 ${mine.toFixed(2)} > 資金 ${cap} 的 20%`);
  const total = Object.values(i.openRiskByStrategy).reduce((s, x) => s + x, 0) + i.riskUsdt;
  if (total > g.total_capital_usdt * 0.2 + 1e-9) return no(`自動策略總持倉風險 ${total.toFixed(2)} > 總資金的 20%`);
  if (!(i.equity > 0) || !(i.peakEquity > 0)) return no('讀不到帳戶權益');
  if (1 - i.equity / i.peakEquity > g.account_max_drawdown) return no(`帳戶回撤 ${((1 - i.equity / i.peakEquity) * 100).toFixed(1)}% > ${(g.account_max_drawdown * 100).toFixed(0)}%`);
  const dailyCap = g.daily_loss_usdt > 0 ? g.daily_loss_usdt : g.total_capital_usdt * 0.03;
  if (i.loss24hUsdt == null) return no('讀不到近 24 小時損益（看不到虧損就不開倉）');
  if (i.loss24hUsdt >= dailyCap) return no(`近 24 小時虧損 ${i.loss24hUsdt.toFixed(2)} ≥ 上限 ${dailyCap.toFixed(2)}`);
  return { ok: true, reason: null };
}
