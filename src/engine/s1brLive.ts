// S1＋BR 在幣安 testnet 真的下單：跟著模擬帳本（Redis s3s1:s1:open、s3s1:br:open）照做。
// 設計：docs/superpowers/specs/2026-12-01-s1br-live-design.md。與 S3 共用同一個 testnet 帳戶。
//
// 帳本（Vercel /api/analyze，12H 收盤 +1h05）是唯一的決策來源；這裡只負責執行：
//   - 帳本出現新倉（3 小時內）→ 市價進場（數量以實際成交價重算，風險 = 錢包 × 1%）→ 掛止損；
//     S1 另掛 1/3 止盈（E′ + 0.75R），成交後止損移到保本。
//   - 帳本出場（id 從 open 消失）→ 市價平掉剩餘。交易所止損先觸發的，部位歸零時照成交紀錄結算。
//   - 該幣已有部位或掛單（S3、手動、另一策略）→ 不進場。
// 狀態在記憶體（SbState），有變動才寫 Redis s1br-live:*；帳本 5 分鐘讀一次（Upstash 指令數）。
import { floorTo, ceilTo, roundTick, confirmEntry, type Fill } from './s3aLive';
import type { RiskPos } from './portfolioGuard';
import { estimateFill, type Book } from './bookFill';

export type SbAcct = 's1' | 'br';
const H = 3_600_000;
export const SB = {
  F: 0.01, HEAT: 0.20, CAP: 20, MIN_QTY_RISK_MULT: 1.5, MIN_RISK_FRAC: 0.002,
  LATE_MS: 3 * H, LEDGER_EVERY_MS: 5 * 60_000, PART_R: 0.75, MAX_LEV: 10, SEEN_KEEP_MS: 30 * 24 * H,
};
const TAG: Record<SbAcct, string> = { s1: 'S1', br: 'BR' };

/** 帳本持倉裡用得到的欄位（engine.ts Position 的子集） */
export interface LedgerPos { id: string; acct: SbAcct; symbol: string; side?: 1 | -1; entryT: number; stop: number; entry: number }

export interface SbPos {
  id: string; acct: SbAcct; symbol: string; side: 1 | -1;
  ledgerEntry: number; entry: number; stop0: number; stop: number;
  qty0: number; tpQty: number; stopAlgoId: number | null; tpAlgoId: number | null; stopQty: number;
  partial: boolean; entryAt: number; miss: number; stopFailures: number; exiting?: boolean;
}

// ════════════════════════════════════════════════════════════════════
// 純函數
// ════════════════════════════════════════════════════════════════════
export function planActions(ledger: Map<string, LedgerPos>, live: Map<string, SbPos>, seen: Set<string>, now: number) {
  const open: LedgerPos[] = [], late: LedgerPos[] = [];
  for (const l of Array.from(ledger.values())) {
    if (live.has(l.id) || seen.has(l.id)) continue;
    (now - l.entryT <= SB.LATE_MS ? open : late).push(l);
  }
  const exit = Array.from(live.values()).filter(p => !ledger.has(p.id));
  return { open, late, exit };
}

export function sizeSb(equity: number, entry: number, stop: number, side: 1 | -1, flt: { stepSize: number; minQty: number; minNotional: number })
  : { qty: number; minQtyUsed: boolean } | { skip: string } {
  const budget = equity * SB.F;
  const risk = side * (entry - stop);
  if (!(risk > 0)) return { skip: '止損在錯的一邊（價格已越過止損）' };
  if (!(risk / entry > SB.MIN_RISK_FRAC)) return { skip: '止損距離 ≤ 0.2%' };
  const qty = floorTo(budget / risk, flt.stepSize);
  if (qty > 0 && qty >= flt.minQty && qty * entry >= flt.minNotional) return { qty, minQtyUsed: false };
  const qMin = Math.max(flt.minQty, ceilTo(flt.minNotional / entry, flt.stepSize), flt.stepSize);
  if (qMin * risk <= SB.MIN_QTY_RISK_MULT * budget) return { qty: qMin, minQtyUsed: true };
  return { skip: `低於最小下單量（最小量風險 ${(qMin * risk).toFixed(2)} > 1.5×${budget.toFixed(2)}）` };
}

export function capSkip(acct: SbAcct, live: Map<string, { acct: SbAcct }>): string | null {
  const n = Array.from(live.values()).filter(p => p.acct === acct).length;
  if (n >= SB.CAP || (n + 1) * SB.F > SB.HEAT + 1e-9) return `${TAG[acct]} 已達持倉／風險上限（${n} 筆）`;
  return null;
}

/** 逐倉槓桿：強平距離至少是止損距離的 1.5 倍＋維持保證金率 */
export function leverageSb(entry: number, stop: number): number {
  const dist = Math.abs(entry - stop) / entry;
  return Math.max(1, Math.min(SB.MAX_LEV, Math.floor(1 / (1.5 * dist + 0.01))));
}

export type SbCheck =
  | { kind: 'closed' } | { kind: 'tp_filled' } | { kind: 'stop_missing'; priceThrough: boolean } | { kind: 'stop_resize' }
  | { kind: 'wait' } | { kind: 'tp_missing'; priceThrough: boolean } | { kind: 'ok' };

/** 每輪檢查一個持倉。qtyAbs = 交易所上同方向的部位數量（反方向或沒有 = 0） */
export function checkSb(p: SbPos, qtyAbs: number, algoIds: Set<number>, price: number): SbCheck {
  if (qtyAbs <= 0) return { kind: 'closed' };
  const tol = 1e-6 * Math.max(1, p.qty0);
  const gone = (id: number | null) => id == null || !algoIds.has(id);
  const tpGone = !p.partial && p.tpQty > 0 && gone(p.tpAlgoId);
  const expected = p.qty0 - (p.partial ? p.tpQty : 0);
  // 部位變小，只有「止盈單不見」能解釋時才當成止盈成交（CLAUDE.md：部位變小不等於止盈發生）
  if (tpGone && Math.abs(qtyAbs - (expected - p.tpQty)) <= tol) return { kind: 'tp_filled' };
  if (gone(p.stopAlgoId)) return { kind: 'stop_missing', priceThrough: p.side * (price - p.stop) <= 0 };
  if (Math.abs(p.stopQty - qtyAbs) > tol) return { kind: 'stop_resize' };
  if (tpGone) {
    const lvl = p.entry + p.side * SB.PART_R * Math.abs(p.entry - p.stop0);
    return p.miss >= 1 ? { kind: 'tp_missing', priceThrough: p.side * (price - lvl) >= 0 } : { kind: 'wait' };
  }
  return { kind: 'ok' };
}

/** 結算：已實現 − 手續費 + 資金費，除以真倉自己的 1R */
export function netR(p: SbPos, fills: Fill[], funding: number) {
  const gross = fills.reduce((a, f) => a + +f.realizedPnl, 0);
  const fee = fills.reduce((a, f) => a + +f.commission, 0);
  const net = gross - fee + funding;
  const exits = fills.filter(f => f.side === (p.side === 1 ? 'SELL' : 'BUY'));
  const q = exits.reduce((a, f) => a + +f.qty, 0);
  const exitAvg = q > 0 ? exits.reduce((a, f) => a + +f.qty * +f.price, 0) / q : null;
  const exitAt = exits.reduce((a, f) => Math.max(a, f.time), p.entryAt);
  const risk0 = p.qty0 * Math.abs(p.entry - p.stop0);
  return { net, R: risk0 > 0 ? net / risk0 : NaN, exitAvg, exitAt, gross, fee };
}

// ════════════════════════════════════════════════════════════════════
// 執行
// ════════════════════════════════════════════════════════════════════
type Side = 'BUY' | 'SELL';
export interface SbClient {
  getBalance(): Promise<Array<{ asset: string; balance: string }>>;
  getPositionRisk(symbol?: string): Promise<Array<{ symbol: string; positionAmt: string; entryPrice: string }>>;
  getOpenOrders(symbol?: string): Promise<Array<{ symbol: string }>>;
  getOpenAlgoOrders(symbol?: string): Promise<Array<{ algoId: number; symbol: string; clientAlgoId?: string }>>;
  getUserTrades(symbol: string, params?: { startTime?: number; limit?: number }): Promise<Fill[]>;
  getIncome(params: { symbol?: string; incomeType?: string; startTime?: number; limit?: number }): Promise<Array<{ income: string }>>;
  setLeverage(symbol: string, leverage: number): Promise<unknown>;
  setMarginType(symbol: string, marginType: 'ISOLATED' | 'CROSSED'): Promise<unknown>;
  placeOrder(p: { symbol: string; side: Side; type: 'MARKET' | 'STOP_MARKET' | 'TAKE_PROFIT_MARKET'; quantity?: number; stopPrice?: number; reduceOnly?: boolean; newClientOrderId?: string }): Promise<{ orderId: number }>;
  cancelOrder(symbol: string, orderId: number, isAlgo?: boolean): Promise<unknown>;
  tickerPrice(symbol: string): Promise<number>;
}
export interface SbStore {
  hgetall(key: string): Promise<Record<string, unknown> | null>;
  hset(key: string, kv: Record<string, string>): Promise<unknown>;
  hdel(key: string, ...f: string[]): Promise<unknown>;
  lpush(key: string, ...values: string[]): Promise<unknown>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
}
export interface SbCtx {
  client: SbClient; store: SbStore;
  filters: Map<string, { stepSize: number; tickSize: number; minNotional: number; minQty?: number }>;
  notify(title: string, body: string): Promise<void>;
  log(msg: string): void;
  dryRun: boolean; now: number;
  maxNotionalUsdt?: number;
  entryConfirmWaitMs?: number;
  /** 帳戶層級風控（src/engine/portfolioGuard.ts）：下單前問全帳戶；沒給 = 不檢查 */
  portfolio?: (cand: RiskPos) => Promise<{ ok: boolean; reason: string | null }>;
  /** 主網訂單簿（試跑估成交價用）；沒給或失敗就用 tickerPrice */
  depth?: (symbol: string) => Promise<Book>;
}
/** live-runner 持有的記憶體狀態 */
export interface SbState {
  loaded: boolean; pos: Map<string, SbPos>; seen: Map<string, number>;
  ledgerAt: number; ledger: Map<string, LedgerPos> | null;
  /** 試跑模式「會下的單」（Redis s1br-dry:pos）；只在 dryRun 用 */
  dry?: Map<string, DryPos>;
}
export const newSbState = (): SbState => ({ loaded: false, pos: new Map(), seen: new Map(), ledgerAt: 0, ledger: null });

/**
 * 試跑的紙上成交（2026-12-12）：試跑不下單，但記下「這一刻市價進場／出場會拿到的價格」（tickerPrice，
 * 不含點差與深度），跟帳本價比，量執行落差（延遲＋滑價）。存在 s1br-dry:*，跟真倉的 s1br-live:* 分開。
 * S1 的 1/3 止盈與交易所止損不模擬：出場一律在「帳本出場後 runner 看到的那一刻」。
 */
export interface DryPos {
  id: string; acct: SbAcct; symbol: string; side: 1 | -1;
  ledgerEntry: number; entry: number; stop: number; qty: number; entryT: number; entryAt: number;
  /** 估價來源：book = 主網訂單簿走一遍；ticker = 最後成交價（不含點差） */
  px?: 'book' | 'ticker'; tickerPx?: number; entryCostBps?: number; spreadBps?: number; filledFrac?: number;
}

/** 市價單會拿到的價：有訂單簿就走一遍（含點差與衝擊），否則 ticker */
export async function dryFillPx(ctx: { depth?: (s: string) => Promise<Book>; client: { tickerPrice(s: string): Promise<number> } }, symbol: string, side: 'BUY' | 'SELL', qty: number) {
  const ticker = await ctx.client.tickerPrice(symbol);
  if (ctx.depth) {
    try {
      const e = estimateFill(await ctx.depth(symbol), side, qty);
      if (e) return { px: e.avgPx, src: 'book' as const, ticker, costBps: e.costBps, spreadBps: e.spreadBps, filledFrac: e.filledFrac };
    } catch { /* 退回 ticker */ }
  }
  return { px: ticker, src: 'ticker' as const, ticker };
}
export function dryDone(p: DryPos, exitPx: number, now: number, exitCostBps?: number) {
  const risk = Math.abs(p.entry - p.stop);
  return {
    ...p, exitAt: now, exit: exitPx,
    entrySlipBps: p.ledgerEntry > 0 ? (p.side * (p.entry - p.ledgerEntry) / p.ledgerEntry) * 1e4 : null,
    entryDelayMin: (p.entryAt - p.entryT) / 60_000, exitCostBps: exitCostBps ?? null,
    grossR: risk > 0 ? (p.side * (exitPx - p.entry)) / risk : null,
  };
}

const parse = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;
const coin = (s: string) => s.replace(/USDT$/, '');
const fmt = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(2) : x.toPrecision(5));
const opp = (side: 1 | -1): Side => (side === 1 ? 'SELL' : 'BUY');
const cid = (p: { acct: SbAcct; symbol: string }, kind: string, now: number) => `${p.acct}-${kind}-${coin(p.symbol)}-${now.toString(36)}`.slice(0, 36);

async function readLedger(store: SbStore): Promise<Map<string, LedgerPos> | null> {
  try {
    const out = new Map<string, LedgerPos>();
    for (const acct of ['s1', 'br'] as const) {
      const raw = await store.hgetall(`s3s1:${acct}:open`);
      for (const [id, v] of Object.entries(raw ?? {})) {
        const p = parse<LedgerPos & { acct: string }>(v);
        out.set(id, { id, acct, symbol: p.symbol, side: acct === 'br' ? -1 : 1, entryT: p.entryT, stop: p.stop, entry: p.entry });
      }
    }
    return out;
  } catch { return null; } // 讀不到 ≠ 帳本空了：不能拿來判斷出場
}

async function savePos(ctx: SbCtx, p: SbPos) { if (!ctx.dryRun) await ctx.store.hset('s1br-live:pos', { [p.id]: JSON.stringify(p) }); }
async function saveSeen(ctx: SbCtx, st: SbState) {
  for (const [id, t] of Array.from(st.seen.entries())) if (ctx.now - t > SB.SEEN_KEEP_MS) st.seen.delete(id);
  if (!ctx.dryRun) await ctx.store.hset('s1br-live:meta', { seen: JSON.stringify(Object.fromEntries(st.seen)) });
}
async function logEvent(ctx: SbCtx, e: Record<string, unknown>) {
  const k = ctx.dryRun ? 's1br-dry:log' : 's1br-live:log'; // 試跑的決策另存，不跟真倉紀錄混
  await ctx.store.lpush(k, JSON.stringify({ ...e, at: ctx.now }));
  await ctx.store.ltrim(k, 0, 999);
}

async function placeStop(ctx: SbCtx, p: SbPos, qty: number, px: number): Promise<number> {
  const tick = ctx.filters.get(p.symbol)?.tickSize ?? 0;
  const r = await ctx.client.placeOrder({ symbol: p.symbol, side: opp(p.side), type: 'STOP_MARKET', quantity: qty,
    stopPrice: roundTick(px, tick), reduceOnly: true, newClientOrderId: cid(p, 'sl', ctx.now) });
  return r.orderId;
}
async function placeTp(ctx: SbCtx, p: SbPos): Promise<number> {
  const tick = ctx.filters.get(p.symbol)?.tickSize ?? 0;
  const lvl = p.entry + p.side * SB.PART_R * Math.abs(p.entry - p.stop0);
  const r = await ctx.client.placeOrder({ symbol: p.symbol, side: opp(p.side), type: 'TAKE_PROFIT_MARKET', quantity: p.tpQty,
    stopPrice: roundTick(lvl, tick), reduceOnly: true, newClientOrderId: cid(p, 'tp', ctx.now) });
  return r.orderId;
}
async function cancelQuiet(ctx: SbCtx, symbol: string, id: number | null) {
  if (id == null) return;
  try { await ctx.client.cancelOrder(symbol, id, true); } catch { /* 已不在 */ }
}
async function marketClose(ctx: SbCtx, p: SbPos, qty: number, why: string) {
  if (ctx.dryRun) { ctx.log(`   [試跑] ${TAG[p.acct]} ${p.symbol} 會市價平倉 ${qty}（${why}）`); return; }
  await ctx.client.placeOrder({ symbol: p.symbol, side: opp(p.side), type: 'MARKET', quantity: qty, reduceOnly: true, newClientOrderId: cid(p, 'x', ctx.now) });
  ctx.log(`   ⏹ ${TAG[p.acct]} ${p.symbol} 市價平倉 ${qty}（${why}）`);
}

async function finalize(ctx: SbCtx, st: SbState, p: SbPos, algos: Array<{ algoId: number; symbol: string }>) {
  for (const a of algos.filter(a => a.symbol === p.symbol && (a.algoId === p.stopAlgoId || a.algoId === p.tpAlgoId))) await cancelQuiet(ctx, p.symbol, a.algoId);
  let fills: Fill[] = [];
  try { fills = await ctx.client.getUserTrades(p.symbol, { startTime: p.entryAt - 60_000, limit: 1000 }); } catch { /* 結算用 0 */ }
  let funding = 0;
  try { funding = (await ctx.client.getIncome({ symbol: p.symbol, incomeType: 'FUNDING_FEE', startTime: p.entryAt, limit: 1000 })).reduce((a, x) => a + +x.income, 0); } catch { /* 0 */ }
  const r = netR(p, fills, funding);
  const rec = { ...p, status: 'done', exitAt: r.exitAt, exitAvg: r.exitAvg, netPnl: r.net, fee: r.fee, fundingFee: funding, R: r.R,
    slipBps: p.ledgerEntry > 0 ? (p.side * (p.entry - p.ledgerEntry) / p.ledgerEntry) * 1e4 : null };
  st.pos.delete(p.id);
  if (!ctx.dryRun) {
    await ctx.store.hset('s1br-live:done', { [p.id]: JSON.stringify(rec) });
    await ctx.store.hdel('s1br-live:pos', p.id);
  }
  const txt = `${r.net >= 0 ? '+' : ''}${r.net.toFixed(2)}U（${Number.isFinite(r.R) ? `${r.R >= 0 ? '+' : ''}${r.R.toFixed(2)}R` : '—'}）`;
  ctx.log(`   ✅ ${TAG[p.acct]} ${p.symbol} 平倉 ${txt}`);
  await ctx.notify(`${TAG[p.acct]} 出場 ${coin(p.symbol)}`, txt);
}

async function enter(ctx: SbCtx, st: SbState, l: LedgerPos, equity: number,
  busy: Set<string>, logSkip: (l: LedgerPos, reason: string) => Promise<void>) {
  const { client } = ctx;
  const side = l.side ?? 1;
  if (busy.has(l.symbol)) return logSkip(l, '該幣已有部位或掛單');
  const cap = capSkip(l.acct, ctx.dryRun ? (st.dry ?? new Map()) : st.pos); // 試跑：上限照紙上部位算
  if (cap) return logSkip(l, cap);
  const flt = ctx.filters.get(l.symbol);
  if (!flt) return logSkip(l, 'testnet 沒有這個合約');
  const px = await client.tickerPrice(l.symbol);
  const sz = sizeSb(equity, px, l.stop, side, { stepSize: flt.stepSize, minQty: flt.minQty ?? 0, minNotional: flt.minNotional });
  if ('skip' in sz) return logSkip(l, sz.skip);
  if (ctx.maxNotionalUsdt != null && sz.qty * px > ctx.maxNotionalUsdt) return logSkip(l, `名目 ${(sz.qty * px).toFixed(0)} > 上限 ${ctx.maxNotionalUsdt}`);
  if (ctx.portfolio) {
    const g = await ctx.portfolio({ strategy: l.acct, symbol: l.symbol, side, riskUsdt: sz.qty * Math.max(0, side * (px - l.stop)) });
    if (!g.ok) return logSkip(l, `帳戶層級風控：${g.reason}`);
  }
  const tag = `${TAG[l.acct]} ${coin(l.symbol)}`;
  if (ctx.dryRun) {
    ctx.log(`   [試跑] ${tag} 會${side === 1 ? '做多' : '做空'} ${sz.qty} @≈${fmt(px)}，止損 ${fmt(l.stop)}（帳本進場 ${fmt(l.entry)}）`);
    st.seen.set(l.id, ctx.now);
    const f = await dryFillPx(ctx, l.symbol, side === 1 ? 'BUY' : 'SELL', sz.qty);
    const d: DryPos = { id: l.id, acct: l.acct, symbol: l.symbol, side, ledgerEntry: l.entry, entry: f.px, stop: l.stop, qty: sz.qty, entryT: l.entryT, entryAt: ctx.now,
      px: f.src, tickerPx: f.ticker, ...(f.src === 'book' ? { entryCostBps: f.costBps, spreadBps: f.spreadBps, filledFrac: f.filledFrac } : {}) };
    (st.dry ??= new Map()).set(d.id, d);
    busy.add(l.symbol);
    await ctx.store.hset('s1br-dry:pos', { [d.id]: JSON.stringify(d) });
    await logEvent(ctx, { id: l.id, acct: l.acct, symbol: l.symbol, decision: 'open', entry: px, ledgerEntry: l.entry, stop: l.stop, qty: sz.qty });
    return;
  }
  try { await client.setMarginType(l.symbol, 'ISOLATED'); } catch { /* 已是逐倉 */ }
  try { await client.setLeverage(l.symbol, leverageSb(px, l.stop)); } catch (e) { ctx.log(`   ${tag} 設槓桿失敗（照樣下單）：${String(e).slice(0, 80)}`); }
  st.seen.set(l.id, ctx.now);
  await saveSeen(ctx, st); // 先記「處理過」再下單：下單後程式掛掉也不會重複進場
  let sendErr: unknown = null;
  try {
    await client.placeOrder({ symbol: l.symbol, side: side === 1 ? 'BUY' : 'SELL', type: 'MARKET', quantity: sz.qty, newClientOrderId: cid(l, 'in', ctx.now) });
  } catch (e) { sendErr = e; }
  const got = await confirmEntry(async () => {
    const r = (await client.getPositionRisk(l.symbol)).find(x => x.symbol === l.symbol);
    const amt = r ? side * +r.positionAmt : 0;
    return r ? { amt, entry: +r.entryPrice } : null;
  }, ctx.entryConfirmWaitMs ?? 1000);
  if (!got) {
    ctx.log(`   ❌ ${tag} 進場沒成交${sendErr ? `：${String(sendErr).slice(0, 120)}` : ''}`);
    return logEvent(ctx, { id: l.id, acct: l.acct, symbol: l.symbol, decision: 'error', reason: sendErr ? String(sendErr).slice(0, 120) : '查不到部位' });
  }
  const qty0 = got.amt;
  const p: SbPos = {
    id: l.id, acct: l.acct, symbol: l.symbol, side, ledgerEntry: l.entry, entry: got.entry, stop0: l.stop, stop: l.stop,
    qty0, tpQty: l.acct === 's1' ? floorTo(qty0 / 3, flt.stepSize) : 0,
    stopAlgoId: null, tpAlgoId: null, stopQty: qty0, partial: false, entryAt: ctx.now, miss: 0, stopFailures: 0,
  };
  st.pos.set(p.id, p);
  await savePos(ctx, p); // 先存檔再掛單：掛止損失敗時下一輪會看到「止損單不見了」並補掛
  try { p.stopAlgoId = await placeStop(ctx, p, qty0, p.stop); } catch (e) { ctx.log(`   ❌ ${tag} 掛止損失敗（下一輪補）：${String(e).slice(0, 120)}`); }
  if (p.tpQty > 0) { try { p.tpAlgoId = await placeTp(ctx, p); } catch (e) { ctx.log(`   ❌ ${tag} 掛止盈失敗（下一輪補）：${String(e).slice(0, 120)}`); } }
  await savePos(ctx, p);
  busy.add(l.symbol);
  await logEvent(ctx, { id: l.id, acct: l.acct, symbol: l.symbol, decision: 'open', entry: p.entry, ledgerEntry: l.entry, stop: l.stop, qty: qty0 });
  const msg = `${side === 1 ? '做多' : '做空'} ${qty0} @${fmt(p.entry)}（帳本 ${fmt(l.entry)}），止損 ${fmt(l.stop)}`;
  ctx.log(`   🟢 ${tag} ${msg}`);
  await ctx.notify(`${tag} 進場`, msg);
}

/** live-runner 每 60 秒呼叫一次（kill switch 啟動時不要呼叫） */
export async function runS1BrLive(ctx: SbCtx, st: SbState): Promise<void> {
  const { client, store, now } = ctx;
  if (!st.loaded) {
    const raw = (await store.hgetall('s1br-live:pos')) ?? {};
    st.pos = new Map(Object.entries(raw).map(([id, v]) => [id, parse<SbPos>(v)]));
    const meta = (await store.hgetall('s1br-live:meta')) ?? {};
    st.seen = new Map(Object.entries(meta.seen ? parse<Record<string, number>>(meta.seen) : {}));
    if (ctx.dryRun) {
      st.dry = new Map(Object.entries((await store.hgetall('s1br-dry:pos')) ?? {}).map(([id, v]) => [id, parse<DryPos>(v)]));
      for (const d of Array.from(st.dry.values())) st.seen.set(d.id, d.entryAt); // 重啟後不重複紙上進場
    }
    st.loaded = true;
  }
  const freshLedger = now - st.ledgerAt >= SB.LEDGER_EVERY_MS;
  if (freshLedger) {
    const l = await readLedger(store);
    if (l) { st.ledger = l; st.ledgerAt = now; }
  }
  const plan = st.ledger && freshLedger ? planActions(st.ledger, st.pos, new Set(st.seen.keys()), now) : null;

  // ── 試跑：紙上部位跟著帳本出場，記下這一刻的市價 ──
  if (ctx.dryRun && plan && st.dry?.size) {
    for (const d of Array.from(st.dry.values())) {
      if (st.ledger!.has(d.id)) continue;
      try {
        const f = await dryFillPx(ctx, d.symbol, d.side === 1 ? 'SELL' : 'BUY', d.qty);
        const rec = dryDone(d, f.px, now, f.src === 'book' ? f.costBps : undefined);
        await store.hset('s1br-dry:done', { [d.id]: JSON.stringify(rec) });
        await store.hdel('s1br-dry:pos', d.id);
        st.dry.delete(d.id);
        ctx.log(`   [試跑] ${TAG[d.acct]} ${coin(d.symbol)} 帳本出場，紙上平倉 @${fmt(rec.exit)}（進場滑價 ${rec.entrySlipBps?.toFixed(1)} bps）`);
      } catch (e) { ctx.log(`   [試跑] ${d.symbol} 紙上平倉失敗：${String(e).slice(0, 100)}`); }
    }
  }
  if (!st.pos.size && !plan?.open.length && !plan?.late.length) return;

  const risks = await client.getPositionRisk();
  const amtOf = new Map(risks.map(r => [r.symbol, +r.positionAmt]));
  const algos = await client.getOpenAlgoOrders();
  const algoIds = new Set(algos.map(a => a.algoId));

  // ── 管理既有持倉 ──
  for (const p of Array.from(st.pos.values())) {
    const tag = `${TAG[p.acct]} ${coin(p.symbol)}`;
    try {
      const qtyAbs = Math.max(0, p.side * (amtOf.get(p.symbol) ?? 0));
      const price = qtyAbs > 0 ? await client.tickerPrice(p.symbol) : 0;
      const c = checkSb(p, qtyAbs, algoIds, price);
      if (c.kind !== 'wait' && c.kind !== 'tp_missing') p.miss = 0;
      if (c.kind === 'closed') { await finalize(ctx, st, p, algos); continue; }
      if (plan?.exit.some(x => x.id === p.id)) {
        await marketClose(ctx, p, qtyAbs, '帳本出場');
        p.exiting = true;
        await cancelQuiet(ctx, p.symbol, p.tpAlgoId); // 止損留著，平倉沒成交時仍有保護；歸零後 finalize 會撤
        await savePos(ctx, p);
        continue;
      }
      if (c.kind === 'tp_filled' || (c.kind === 'tp_missing' && c.priceThrough)) {
        if (c.kind === 'tp_missing') await marketClose(ctx, p, p.tpQty, '止盈單不見且價格已過');
        p.partial = true; p.stop = p.entry;
        const left = c.kind === 'tp_filled' ? qtyAbs : Math.max(0, qtyAbs - p.tpQty);
        if (!ctx.dryRun) {
          const old = p.stopAlgoId;
          p.stopAlgoId = await placeStop(ctx, p, left, p.stop); // 先掛新、再撤舊
          p.stopQty = left;
          await cancelQuiet(ctx, p.symbol, old);
        }
        ctx.log(`   🎯 ${tag} 1/3 止盈，止損移到保本 ${fmt(p.entry)}`);
        await ctx.notify(`${tag} 部分止盈`, `平 1/3，止損移到保本 ${fmt(p.entry)}`);
      } else if (c.kind === 'tp_missing') {
        if (!ctx.dryRun) p.tpAlgoId = await placeTp(ctx, p);
        ctx.log(`   ↻ ${tag} 止盈單被拒絕，重掛`);
      } else if (c.kind === 'wait') {
        p.miss++;
      } else if (c.kind === 'stop_resize') {
        if (!ctx.dryRun) { const old = p.stopAlgoId; p.stopAlgoId = await placeStop(ctx, p, qtyAbs, p.stop); p.stopQty = qtyAbs; await cancelQuiet(ctx, p.symbol, old); }
      } else if (c.kind === 'stop_missing') {
        if (c.priceThrough || p.stopFailures >= 3) {
          await marketClose(ctx, p, qtyAbs, c.priceThrough ? '止損單不見且價格已穿過' : '止損連續 3 次補不上');
        } else if (!ctx.dryRun) {
          try { p.stopAlgoId = await placeStop(ctx, p, qtyAbs, p.stop); p.stopQty = qtyAbs; p.stopFailures = 0; ctx.log(`   🛡 ${tag} 補掛止損 ${fmt(p.stop)}`); }
          catch (e) { p.stopFailures++; await ctx.notify(`${tag} ⚠ 沒有止損單`, `補掛失敗第 ${p.stopFailures} 次，第 3 次會市價平倉`); ctx.log(`   ❌ ${tag} 補掛止損失敗：${String(e).slice(0, 120)}`); }
        }
      }
      await savePos(ctx, p);
    } catch (e) { ctx.log(`   ❌ ${tag} 管理失敗：${String(e).slice(0, 150)}`); }
  }

  if (!plan) return;
  const logSkip = async (l: LedgerPos, reason: string) => {
    st.seen.set(l.id, now);
    ctx.log(`   ${TAG[l.acct]} ${coin(l.symbol)} 不進場：${reason}`);
    await logEvent(ctx, { id: l.id, acct: l.acct, symbol: l.symbol, decision: 'skip', reason, ledgerEntry: l.entry, stop: l.stop });
  };
  for (const l of plan.late) await logSkip(l, `太晚（帳本進場後 ${((now - l.entryT) / H).toFixed(1)} 小時才看到）`);
  if (plan.open.length) {
    const orders = await client.getOpenOrders();
    const busy = new Set<string>([
      ...risks.filter(r => +r.positionAmt !== 0).map(r => r.symbol), ...orders.map(o => o.symbol), ...algos.map(a => a.symbol),
      ...Array.from(st.pos.values()).map(p => p.symbol),
      ...(ctx.dryRun ? Array.from(st.dry?.values() ?? []).map(d => d.symbol) : []),
    ]);
    const bal = (await client.getBalance()).find(b => b.asset === 'USDT');
    const equity = bal ? +bal.balance : 0;
    for (const l of plan.open) {
      try { await enter(ctx, st, l, equity, busy, logSkip); }
      catch (e) { ctx.log(`   ❌ ${TAG[l.acct]} ${l.symbol} 進場失敗：${String(e).slice(0, 150)}`); }
    }
  }
  if (plan.late.length || plan.open.length) await saveSeen(ctx, st);
}
