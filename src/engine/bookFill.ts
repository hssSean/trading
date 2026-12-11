// 用訂單簿深度估市價單的成交（2026-12-12）。試跑原本只用 tickerPrice（最後成交價），
// 看不到點差與吃單的衝擊，小幣的紙上結果會比實盤好。這裡用主網公開深度（/fapi/v1/depth，免金鑰）
// 走一遍：買單吃 asks、賣單吃 bids，算成交均價、相對 mid 的成本、點差、深度夠不夠。
// testnet 的訂單簿是假的（流動性薄、價位亂），不能拿來估——一律用主網。

export interface Book { bids: [number, number][]; asks: [number, number][] } // [價, 數量]，bids 由高到低、asks 由低到高
export interface FillEstimate {
  avgPx: number; mid: number;
  /** 成交均價相對 mid 的成本（bps，正 = 比 mid 差）＝ 半個點差 ＋ 衝擊 */
  costBps: number;
  spreadBps: number;
  /** 訂單簿深度（取到的檔數內）夠成交的比例；< 1 時不夠的部分用最後一檔價 ×（1 ± 額外懲罰）估 */
  filledFrac: number;
}

export function estimateFill(book: Book, side: 'BUY' | 'SELL', qty: number, shortfallPenaltyBps = 50): FillEstimate | null {
  const bid = book.bids[0]?.[0], ask = book.asks[0]?.[0];
  if (!(bid > 0) || !(ask > 0) || !(qty > 0)) return null;
  const mid = (bid + ask) / 2;
  const levels = side === 'BUY' ? book.asks : book.bids;
  let left = qty, cost = 0, last = levels[0][0];
  for (const [px, q] of levels) {
    const take = Math.min(left, q);
    cost += take * px; left -= take; last = px;
    if (left <= 1e-12) break;
  }
  const filled = qty - Math.max(0, left);
  if (left > 1e-12) {
    const pen = last * (1 + (side === 'BUY' ? 1 : -1) * shortfallPenaltyBps / 1e4);
    cost += left * pen;
  }
  const avgPx = cost / qty;
  const sgn = side === 'BUY' ? 1 : -1;
  return { avgPx, mid, costBps: sgn * (avgPx - mid) / mid * 1e4, spreadBps: (ask - bid) / mid * 1e4, filledFrac: filled / qty };
}

export function parseDepth(j: { bids: [string, string][]; asks: [string, string][] }): Book {
  const f = (a: [string, string][]) => a.map(([p, q]) => [Number(p), Number(q)] as [number, number]).filter(([p, q]) => p > 0 && q > 0);
  return { bids: f(j.bids ?? []), asks: f(j.asks ?? []) };
}
