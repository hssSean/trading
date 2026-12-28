// 白話的「為什麼進場」「怎麼出場」。只用那筆單當時真的存下來的訊號數值；沒存的就寫沒有記錄，不補編。
import type { PfTrade } from './build';

const NO_RECORD = '當時沒有記錄進場訊號的數值（訊號紀錄只保留最近 300 筆）。';

const n = (x: unknown, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d).replace('-', '−') : null);
const px = (p: number | null | undefined) => (p == null || !Number.isFinite(p) || p === 0 ? '—' : p >= 1000 ? p.toFixed(1) : p >= 1 ? p.toFixed(4) : p.toPrecision(4));
const pct = (x: unknown, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)}%` : null);

export interface EntryReason { lines: string[]; recorded: boolean }

export function entryReason(t: PfTrade, dsHi: number): EntryReason {
  const s = t.signal;
  if (!s) return { lines: [NO_RECORD], recorded: false };
  const ind = s.ind;
  const out: string[] = [];
  switch (t.kind) {
    case 'S1':
      if (n(ind.upper) && n(ind.ema20)) out.push(`12H 收盤價 ${px(s.close)}，突破通道上軌 ${px(ind.upper)}（前一根收 ${px(ind.prevClose)}，還在當時上軌 ${px(ind.prevUpper)} 以下），所以順勢追多。`);
      else out.push(`12H 收盤價 ${px(s.close)} 突破通道上軌，順勢追多。`);
      if (n(ind.ema20)) out.push(`20 根均線在 ${px(ind.ema20)}，停損放在收盤價下方（${px(t.stop)}）。`);
      break;
    case 'BR':
      out.push(`空頭裡的反彈：12H 均線 EMA20 ${px(ind.ema20)} 低於 EMA50 ${px(ind.ema50)}，收盤 ${px(s.close)} 還在 EMA200 ${px(ind.ema200)} 之下。`);
      if (n(ind.rsi3, 1)) out.push(`RSI3 = ${n(ind.rsi3, 1)}（超過 80 算短線過熱），這是這一段反彈的第一根，下一根開盤做空。`);
      if (n(ind.btcExt, 2)) out.push(`BTC 離日線 EMA50 ${n(ind.btcExt, 2)} 個 ATR（負值 = 在均線下方，市場偏空）。`);
      out.push(`停損 = 收盤價 + 2 倍 ATR14（ATR14 = ${px(ind.atr14)}），資金費率 ${pct(s.funding ?? t.funding, 4) ?? '—'}。`);
      break;
    case 'DS':
      out.push(`急跌反轉分數 ${n(ind.score ?? s.score)}，超過進場門檻 ${n(dsHi)}，所以收盤後抄底做多、固定持有 24 小時。`);
      out.push(`當時：前 50 大幣 1／4／24 小時平均漲跌 ${pct(ind.mkt1) ?? '—'}／${pct(ind.mkt4) ?? '—'}／${pct(ind.mkt24) ?? '—'}，BTC 1／4 小時 ${pct(ind.btc1) ?? '—'}／${pct(ind.btc4) ?? '—'}。`);
      out.push(`這個幣：近 4 小時成交量 z 值 ${n(ind.vz4) ?? '—'}、前一小時振幅 ${n(ind.rng) ?? '—'} 倍 ATR、離 EMA200 ${n(ind.dema200, 1) ?? '—'} 個 ATR、離 24 小時高點 ${n(ind.dhh, 1) ?? '—'} 個 ATR、資金費率 ${n(ind.fund, 1) ?? '—'} bp。`);
      break;
    case 'SQ':
      out.push(`波動先縮到很小（ATR 比值 ${n(ind.ratio, 3)}），12H 收盤 ${px(s.close)} 突破前 20 根最高點 ${px(ind.hh20)}，所以追多。`);
      break;
    case 'S3':
      out.push(`日線收盤 ${px(s.close)} 突破前 20 日最高 ${px(ind.hh20)}，且市場條件成立${n(t.score ?? s.score, 0) ? `（分數 ${n(t.score ?? s.score, 0)}）` : ''}。`);
      if (n(ind.ret7)) out.push(`近 7 天漲幅 ${pct(ind.ret7, 1) ?? '—'}，BTC 離日線 EMA50 ${n(ind.btcExt) ?? '—'} 個 ATR。`);
      break;
  }
  out.push(`當時全市場廣度（站上 EMA50 的比例）${n(s.breadth * 100, 0)}%，BTC 條件${s.btcOk ? '成立' : '不成立'}。`);
  return { lines: out, recorded: true };
}

const EXIT_TEXT: Record<string, string> = {
  stop: '價格碰到停損價，照規則出場。',
  breakeven: '先賣掉 1/3 並把停損拉到進場價，之後價格回到進場價被保本出場。',
  trail: '價格跌破跟著上移的停損線，照規則出場。',
  ema: '12H 收盤跌回 20 根均線（EMA20）的另一側，下一根開盤出場。',
  time: '持有滿 24 小時，照規則開盤平倉。',
};

export function exitReason(t: PfTrade): string {
  if (t.status === 'open') return '還沒出場。';
  const base = t.exitReason ? EXIT_TEXT[t.exitReason] ?? `出場原因：${t.exitReason}。` : '當時沒有記錄出場原因。';
  const short = t.kind === 'BR' && t.exitReason === 'ema' ? '空單：12H 收盤回到 EMA20 之下，反彈結束，下一根開盤平倉。' : null;
  return `${short ?? base}${t.partial ? '（中途已先賣出 1/3 停利。）' : ''}`;
}

/** 持倉中的出場條件（一行一個要點，給卡片用） */
export function exitPlan(t: PfTrade): { stopText: string; tpText: string; rule: string } {
  const risk = Math.abs(t.entry - t.stop);
  switch (t.kind) {
    case 'S1': return { stopText: px(t.stop), tpText: `${px(t.entry + risk * 0.75)}（+0.75R 先賣 1/3）`, rule: '賣 1/3 後停損移到進場價；12H 收盤跌回 EMA20 就出場。' };
    case 'BR': return { stopText: px(t.stop), tpText: '沒有固定停利價', rule: '12H 收盤回到 EMA20 之下就平空單。' };
    case 'DS': return { stopText: '沒有停損', tpText: `到期 ${new Date(t.entryT + 24 * 3_600_000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} 平倉`, rule: '固定持有 24 小時，期間不設停損（R 以名目 10% 停損換算）。' };
    case 'SQ': return { stopText: px(t.stop), tpText: `${px(t.entry + risk)}（+1R 先賣 1/3）`, rule: '賣 1/3 後保本；之後停損跟著 12H 最近 10 根最低點上移。' };
    default: return { stopText: px(t.stop), tpText: `${px(t.entry + risk)}（+1R 先賣 1/3）`, rule: '賣 1/3 後保本；之後停損跟著日線 10 日最低點上移。' };
  }
}
