// 推薦單：掃描規則、名稱、說明都不在這個公開的 repo，全部從私人資料進來（AlertConfig，存在 Redis）。
// 這裡只有格式，和一套通用的 K 線計算（expr.ts）。
import type { Expr } from './expr';

export type Tf = '1h' | '4h' | '12h' | '1d';
export interface Bars { t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; qv: number[] }

export interface ChartLine { label: string; at: Expr; kind: 'level' | 'curve' }
/** 過去的勝率（%）和賺、賠的單平均幾 R，已扣成本。一定三個一起顯示，不只給勝率 */
export interface Odds { win: number; avgWin: number; avgLoss: number }
export interface AlertRule {
  id: string; name: string; short: string; badge?: string;
  /** 看哪個週期的收盤 */
  tf: Exclude<Tf, '1d'>;
  side: 1 | -1;
  /** 只做這些幣；沒寫就用全部（可再用 top 只留成交額前幾名） */
  only?: string[]; exclude?: string[]; top?: number;
  /** 便宜的初篩：只用現價、24h 成交額和每日數值 */
  pre?: Expr;
  /** 還要抓哪些週期的 K 線、是否要資金費率 */
  more?: Exclude<Tf, '1d'>[]; funding?: boolean;
  /** 要抓幾根（預設 499） */
  bars?: number;
  /** 事件成立（收盤那根） */
  when: Expr;
  /** 事件去重之後才看的條件（例如大盤狀況）：事件照樣佔掉去重的名額 */
  gate?: Expr;
  /** 名額不夠時誰先：數字大的先。沒寫就用 24 小時成交額 */
  score?: Expr;
  /** 同一個幣幾根內只算一次（從事件算，不管後來有沒有做） */
  cooldown: number;
  stop: Expr; minStop: number; maxStop: number;
  rr: number; holdH: number; validMin: number; chaseR: number;
  group: string; priority: number;
  /** 為什麼進場：{名稱} 會換成 vars 算出來的數字 */
  why: string[]; vars?: Record<string, { at: Expr; fmt: 'px' | 'pct' | 'n1' | 'int' }>;
  lines: ChartLine[]; chartBars: number;
  /** 過去回測的一句話（給畫面看） */
  record?: string;
  odds?: Odds;
  hold?: Hold;
}
/** 短線或長線、通常抱幾小時（回測的中位數）；最久看 holdH */
export interface Hold { kind: 'short' | 'long'; typ: number; max?: number }
export interface AlertConfig {
  v: 1; version: string; test?: boolean;
  /** 每天收盤後算一次的數值（日線） */
  prep: Record<string, Expr>;
  /** of：只算成立的幣當分母（沒寫就是前 top 名全部）。
   *  全市場的比例，例如多少幣在均線上 */
  share: Record<string, { top: number; by: string; at: Expr; of?: Expr }>;
  /** 早於日線抓得到的範圍的補充數值，例如 {"XXXUSDT": {"name": 1.23}} */
  seed?: Record<string, Record<string, number>>;
  /** 不看的合約（穩定幣、黃金、股票等）；universe：每日數值要成立才看 */
  skip?: string[]; universe?: Expr;
  groups: Record<string, { perBar: number; perDay: number; maxOpen: number }>;
  /** 每次成交的成本（算結果用） */
  cost: number;
  rules: AlertRule[];
  /** 只通知這家交易所有的合約 */
  needBingx: boolean;
  notes?: string[];
  /** 總風險：最多會同時有幾張、上限怎麼來的（畫面上的字） */
  risk?: { many: number; note?: string };
}

export type AlertState = 'open' | 'win' | 'loss' | 'time';
export interface Alert {
  id: string; rule: string; name: string; badge?: string; sym: string; side: 1 | -1; tf: string;
  /** 訊號 K 收盤、送出通知（沒通知 = null）的時間 */
  ts: number; sentAt: number | null; muted?: string;
  ref: number; stop: number; tp: number; rr: number;
  /** 超過這個價就不要追；反彈過這個價也先不要做 */
  chase: number; giveUp: number;
  validUntil: number; endAt: number; q24: number; bingx: boolean;
  why: string[]; record?: string; odds?: Odds; hold?: Hold;
  chart: { tf: string; bars: [number, number, number, number, number][]; lines: { label: string; v?: number; pts?: [number, number][] }[] };
  state: AlertState; checked: number; exitAt?: number; exitPx?: number; r?: number;
  /** 使用者自己記的實際進場；之後自己往前追，停利照實際進場價重算 */
  mine?: Mine;
  test?: boolean;
  /** 名額不夠時的先後 */
  score?: number;
}
export interface Mine { px: number; at: number; checked: number; state: AlertState | 'manual'; exitPx?: number; exitAt?: number; r?: number;
  /** 碰到停損約虧多少 U（使用者自己填的，含手續費） */
  u?: number }
/** 總風險：資金、每張打算虧多少（都是 U，沒填 = null）、全部碰到停損最多占資金幾 % */
export interface RiskPrefs { capital: number | null; per: number | null; maxPct: number }
export interface AlertPrefs { push: boolean; off: string[]; quiet: [number, number] | null; results: boolean;
  /** 每天報平安的時間（台北幾點），null = 不報 */
  daily: number | null; risk: RiskPrefs }
export const DEFAULT_PREFS: AlertPrefs = { push: true, off: [], quiet: null, results: true, daily: 9, risk: { capital: null, per: null, maxPct: 5 } };
export interface AlertStatus { lastScan: number | null; lastPrep: number | null; coins: number; error?: string; errorAt?: number; ms?: number;
  /** 最近 200 個（8 天）檢查成功的整點 */
  done?: number[];
  /** 最近一次開始掃（沒有掃完就看得出卡在哪） */
  startedAt?: number; stage?: string;
  /** 最近一次通知沒有送到任何手機 */
  pushFail?: number }
export interface AlertsResp {
  ok: boolean; reason?: string; now: number; alerts: Alert[]; prefs: AlertPrefs; status: AlertStatus | null;
  rules: { id: string; name: string; badge?: string; record?: string; odds?: Odds; hold?: Hold; side: number; tf: string; why: string }[]; notes: string[]; test: boolean;
  /** 還在進行、同方向的單（看單張時才有）：全部推薦／自己有進場的 */
  same?: { all: number; mine: number };
  /** 別張有進場、還在進行的單（看單張時才有） */
  others?: { n: number; u: number; unknown: number };
  /** 最多會同時有幾張、上限怎麼來的（私人設定裡的字） */
  risk?: { many: number; note?: string };
  health: { state: 'ok' | 'down' | 'new'; ok: number; total: number; missed: number[] };
}
