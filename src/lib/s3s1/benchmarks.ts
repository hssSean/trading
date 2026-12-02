// 文件 §9 預期績效（回測，含成本）——帳本頁拿來當監控基準。數字照抄 docs/strategy-deploy-2026-10-06.md。
import type { AcctKey } from './engine';

export interface Benchmark {
  perMonth: string;      // 每月筆數（2020–22 / 2023+）
  winRate: string;       // 整筆勝率
  perTradeR: string;     // 每筆 R
  maxDd: string;         // 最大回撤
  maxLossStreak: string; // 最長連虧
  oneYear: string;       // 100 USDT 一年後中位數（最差 10%）
}

export const BENCHMARKS: Record<AcctKey, Benchmark> = {
  s3a: { perMonth: '1.0 / 1.9', winRate: '61% / 60%', perTradeR: '+0.95 / +0.70R', maxDd: '−27%', maxLossStreak: '4 筆', oneYear: '156（90）' },
  s3b: { perMonth: '1.0 / 2.1', winRate: '44% / 41%', perTradeR: '+1.95 / +2.31R', maxDd: '−29%', maxLossStreak: '13 筆', oneYear: '271（92）' },
  // 研究端 bear_rally_check.py：單筆 +0.058 / +0.021R、勝率 72%；上限 20 回撤 −36%。每月筆數是全期 2539 筆 ÷ 78 個月
  br:  { perMonth: '約 33（空頭期才有）', winRate: '72%', perTradeR: '+0.06 / +0.02R', maxDd: '−36%', maxLossStreak: '—', oneYear: '—' },
  // 研究端 round2.py（BTC 濾網版）：+0.64 / +0.23R、勝率 54%、每週 1.6 筆；2026 年 −0.055R
  sq:  { perMonth: '約 6 / 7', winRate: '54%', perTradeR: '+0.64 / +0.23R', maxDd: '—', maxLossStreak: '—', oneYear: '—' },
  // 研究端 combo.py：每筆 +160 / +100bp（名目止損 10% ⇒ +0.16 / +0.10R）、勝率 59%；事件 27～69 次／年，一次多幣
  ds:  { perMonth: '約 200（集中在急跌事件）', winRate: '59%', perTradeR: '+0.16 / +0.10R', maxDd: '−33%（事件 1x）', maxLossStreak: '—', oneYear: '—' },
  s1:  { perMonth: '18 / 29',   winRate: '59% / 59%', perTradeR: '+0.35 / +0.14R', maxDd: '−53%', maxLossStreak: '—',    oneYear: '139（60）' },
};
