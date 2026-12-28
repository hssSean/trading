// 資金總覽的資料層（純函數，伺服端與測試共用；不碰 Redis、不碰網路）。
// 輸入：各紙上帳本（Redis s3s1:*）的帳戶狀態、單、訊號紀錄。輸出：前端一次畫完所需的資料。
//
// 口徑（與 stats.ts 相同）：權益只算已平倉的損益，持倉中的單不按市價重估。
// 總資金 = 各紙上帳戶「權益」相加；起始 = 各帳戶起始相加。帳戶之間不做報酬率平均。
import { ACCTS, type AcctKey, type AcctKind, type AcctState, type Position, type SignalLog } from '@/lib/s3s1/engine';

/** 畫面用的策略白話名稱 */
export const STRATEGY_LABEL: Record<AcctKey, string> = {
  s3a: 'S3-A 日線突破', s3b: 'S3-B 日線突破＋加碼', s1: 'S1 12H 通道突破',
  br: 'BR 空頭反彈做空', sq: 'SQ 波動壓縮突破', ds: 'DS 急跌反轉 24H',
};
export const STRATEGY_BLURB: Record<AcctKey, string> = {
  s3a: '日線創 20 日新高、市場偏多才進場，賺大賠小的趨勢單。',
  s3b: '跟 S3-A 同一套訊號，賺 1R 後加碼的對照組。',
  s1: '12H 收盤突破通道上軌就追多，短線單，標為實驗性。',
  br: '空頭市場裡，反彈過熱（RSI 很高）時做空，12H 收回均線下就收。',
  sq: '波動縮到很小之後向上突破才追多。',
  ds: '1H 急跌、分數夠高就抄底做多，一律持有 24 小時。',
};

export interface SignalSnap {
  ind: Record<string, number>; btcOk: boolean; breadth: number; funding?: number; score?: number; close: number; stop: number; at: number;
}

export interface PfAccount {
  key: AcctKey; name: string; kind: AcctKind; initial: number; equity: number; peak: number;
  trades: number; wins: number; open: number; retired: string | null; halted: string | null;
}

export interface PfTrade {
  id: string; acct: AcctKey; strategy: string; kind: AcctKind; symbol: string; side: 1 | -1;
  status: 'open' | 'done';
  entryT: number; entry: number; stop: number; riskUsdt: number; qty: number;
  breadth: number; funding: number; score?: number; dist: number;
  exitT?: number; exitPx?: number; exitReason?: string; partial?: boolean; netR?: number; pnlUsdt?: number;
  /** 進場當下真的存下來的訊號數值；找不到（訊號紀錄只留最近 300 筆）= null */
  signal: SignalSnap | null;
}

export interface CurvePoint { t: number; equity: number }

export interface PortfolioResp {
  ok: boolean; reason?: string; now: number;
  accounts: PfAccount[];
  initialTotal: number; equityTotal: number;
  trades: PfTrade[];
  curve: CurvePoint[];
  /** 帳本最近一次記帳（毫秒）；沒有 = null */
  ledgerRunAt: { s3: number | null; s1: number | null; br: number | null; ds: number | null; sq: number | null };
  /** 核對：曲線最後一個事件的總權益 vs 各帳戶狀態相加；missingEquity = 已平倉但缺損益或出場時間的單數 */
  check: { curveEnd: number; stateSum: number; diff: number; missingEquity: number };
  dsHi: number;
}

export interface AcctInput { key: AcctKey; state: AcctState | null; positions: Position[] }

const sigKey = (a: string, s: string, t: number) => `${a}|${s}|${t}`;

/**
 * 曲線 = 各帳戶「起始 + 依平倉時間累加的損益（pnlUsdt）」相加。
 * 不用 equityAfter：帳本是批次結算，equityAfter 反映的是結算順序，不是平倉時間順序（實測 BR、DS 最後一筆差 0.04～0.15U）；
 * 累加 pnlUsdt 與帳戶狀態的權益一致到浮點誤差。
 */
export function buildCurve(inputs: AcctInput[], now: number): { curve: CurvePoint[]; check: PortfolioResp['check'] } {
  const initialTotal = inputs.reduce((a, x) => a + ACCTS[x.key].initial, 0);
  const events: { t: number; acct: AcctKey; pnl: number }[] = [];
  let missing = 0;
  for (const x of inputs) for (const p of x.positions) {
    if (p.status !== 'done') continue;
    if (!Number.isFinite(p.exitT) || !Number.isFinite(p.pnlUsdt)) { missing++; continue; }
    events.push({ t: p.exitT as number, acct: x.key, pnl: p.pnlUsdt as number });
  }
  events.sort((a, b) => a.t - b.t);
  const firstEntry = Math.min(...inputs.flatMap(x => x.positions.map(p => p.entryT)).filter(Number.isFinite), now);
  const curve: CurvePoint[] = [{ t: firstEntry, equity: initialTotal }];
  let curveEnd = initialTotal;
  for (const e of events) {
    curveEnd += e.pnl;
    curve.push({ t: e.t, equity: curveEnd });
  }
  const stateSum = inputs.reduce((a, x) => a + (x.state?.equity ?? ACCTS[x.key].initial), 0);
  curve.push({ t: now, equity: stateSum });
  return { curve, check: { curveEnd, stateSum, diff: stateSum - curveEnd, missingEquity: missing } };
}

export function buildPortfolio(opts: {
  inputs: AcctInput[]; signals: SignalLog[]; now: number;
  retired: Record<string, string>; ledgerRunAt: PortfolioResp['ledgerRunAt']; dsHi: number;
}): PortfolioResp {
  const { inputs, signals, now } = opts;
  const sigMap = new Map<string, SignalLog>();
  for (const s of signals) if (s.decision === 'open') sigMap.set(sigKey(s.acct, s.symbol, s.signalT), s);
  const accounts: PfAccount[] = inputs.map(x => {
    const cfg = ACCTS[x.key];
    const st = x.state;
    return {
      key: x.key, name: STRATEGY_LABEL[x.key], kind: cfg.kind, initial: cfg.initial,
      equity: st?.equity ?? cfg.initial, peak: st?.peak ?? cfg.initial,
      trades: st?.trades ?? 0, wins: st?.wins ?? 0, open: x.positions.filter(p => p.status === 'open').length,
      retired: opts.retired[x.key] ?? (x.key === 's3b' ? opts.retired.s3a : undefined) ?? null, halted: st?.halted ?? null,
    };
  });
  const trades: PfTrade[] = inputs.flatMap(x => x.positions.map((p): PfTrade => {
    const s = sigMap.get(sigKey(x.key, p.symbol, p.signalT));
    return {
      id: p.id, acct: x.key, strategy: STRATEGY_LABEL[x.key], kind: p.kind, symbol: p.symbol, side: p.side === -1 ? -1 : 1,
      status: p.status, entryT: p.entryT, entry: p.entry, stop: p.stop, riskUsdt: p.riskUsdt, qty: p.qty,
      breadth: p.breadth, funding: p.funding, score: p.score, dist: p.dist,
      exitT: p.exitT, exitPx: p.exitPx, exitReason: p.exitReason, partial: p.partial, netR: p.netR, pnlUsdt: p.pnlUsdt,
      signal: s ? { ind: s.ind, btcOk: s.btcOk, breadth: s.breadth, funding: s.funding, score: s.score, close: s.close, stop: s.stop, at: s.at } : null,
    };
  })).sort((a, b) => b.entryT - a.entryT);
  const { curve, check } = buildCurve(inputs, now);
  return {
    ok: true, now, accounts, trades, curve, check, ledgerRunAt: opts.ledgerRunAt, dsHi: opts.dsHi,
    initialTotal: accounts.reduce((a, x) => a + x.initial, 0),
    equityTotal: accounts.reduce((a, x) => a + x.equity, 0),
  };
}
