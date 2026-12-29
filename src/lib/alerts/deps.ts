// 推薦單用的公開行情（幣安永續；BingX 只問有哪些合約）。不用金鑰。
import type { Deps } from './scan';
import type { Bars } from './types';

const F = 'https://fapi.binance.com/fapi/v1';
async function get<T>(url: string, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
      if (r.status === 429 || r.status === 418) throw Object.assign(new Error('行情被限流'), { stop: true });
      if (!r.ok) throw new Error(`行情 ${r.status}`);
      return await r.json() as T;
    } catch (e) { last = e; if ((e as { stop?: boolean }).stop) break; await new Promise(ok => setTimeout(ok, 400 * (i + 1))); }
  }
  throw last;
}
interface Info { symbols: { symbol: string; status: string; contractType: string; quoteAsset: string; underlyingType?: string }[] }

export const liveDeps: Deps = {
  // 只收加密貨幣合約（股票、商品、指數合約不算），跟 src/api/binance.ts 的 isCryptoPerp 同一個條件
  symbols: async () => (await get<Info>(`${F}/exchangeInfo`)).symbols
    .filter(s => s.status === 'TRADING' && s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && (s.underlyingType === 'COIN' || s.underlyingType === 'PREMARKET')).map(s => s.symbol),
  tickers: async () => new Map((await get<{ symbol: string; lastPrice: string; quoteVolume: string }[]>(`${F}/ticker/24hr`)).map(t => [t.symbol, { last: +t.lastPrice, q24: +t.quoteVolume }])),
  bars: async (sym, tf, limit, from) => {
    const rows: unknown[][] = [];
    let need = limit, end = '';
    while (need > 0) {                                                  // 一次最多 1500 根，不夠就往前翻
      const n = Math.min(need, 1500);
      const x = await get<unknown[][]>(`${F}/klines?symbol=${encodeURIComponent(sym)}&interval=${tf}&limit=${n}${from != null ? `&startTime=${from}` : ''}${end}`);
      rows.unshift(...x); need -= n;
      if (x.length < n || from != null) break;
      end = `&endTime=${(x[0][0] as number) - 1}`;
    }
    const now = Date.now(), ok = rows.filter(k => (k[6] as number) < now), c = (i: number) => ok.map(k => +(k[i] as string));
    return { t: c(0), o: c(1), h: c(2), l: c(3), c: c(4), qv: c(7) } satisfies Bars;
  },
  funding: async (sym, limit) => {
    const x = (await get<{ fundingTime: number; fundingRate: string }[]>(`${F}/fundingRate?symbol=${encodeURIComponent(sym)}&limit=${limit}`)).sort((a, b) => a.fundingTime - b.fundingTime);
    return { t: x.map(q => q.fundingTime), r: x.map(q => +q.fundingRate) };
  },
  bingx: async () => {
    const j = await get<{ data?: { symbol: string; status: number }[] }>('https://open-api.bingx.com/openApi/swap/v2/quote/contracts');
    const s = (j.data ?? []).filter(x => x.status === 1).map(x => x.symbol.replace('-', ''));
    return s.length > 50 ? s : null;
  },
};
