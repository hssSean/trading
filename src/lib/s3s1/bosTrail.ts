// BOS 移動止損影子（2026-11-29）。研究端 trading_stratage/bos_trail2.py、試驗登記表 2026-11-29。
//
// 回測：S1 換「4H BOS 移損」、BR 換「1H BOS 移損」（不設止盈、不分批、取消原本的 EMA20 出場）逐筆比原規則好，
// 但優勢集中在 2020–21、勝率掉到 20–40%、連虧很長，所以只做影子：不影響帳本、不下單。
// 每個「通過所有濾網、算出進場價」的 S1／BR 候選（不受持倉上限）同時模擬兩種出場：
//   base＝原規則（simulateTrade／simulateShort），bos＝BOS 移損。比的是「同一批單換出場有沒有比較好」。
//
// BOS 移損規則（同 bos_trail._sim，擺動 10、smc_core._smc_hist 的擺動與突破定義）：
//   在 tf 週期 K 上：擺動高＝左右各 10 根都嚴格較低；收盤突破「尚未被突破的最近擺動高」＝向上 BOS。
//   向上 BOS 那根收盤後，做多止損移到「當下最近確認的擺動低 − 0.1×ATR14(tf)」，只往上移，tf K 收盤時間起生效。
//   1H 逐根：開盤已越過止損 → 開盤價出；碰到止損 → 止損價出；最長 60 天以收盤出。
//   成本每邊 0.07%（COST）＋資金費（結算時間 > 進場、< 出場那根開盤 + 5 分鐘，與研究端相同）。
//
// 存在 Redis hash `s3s1:bosx`（field = acct:symbol:signalT）。S1／BR 帳本工作跑完後更新。

import { COST, H, type Bar, type FundingPoint } from './rules';

export const BOS_SW = 10;
export const BOS_BUF = 0.1;
export const BOS_MAX_HOLD = 60 * 24 * H;
export const BOS_TF: Record<'s1' | 'br', number> = { s1: 4 * H, br: H };

/** 1H → tf K（與 vol_break_study.agg 相同：以 floor(t/tf) 分組，少於一半根數就丟）。 */
export function aggBars(hourly: Bar[], tf: number): Bar[] {
  if (tf === H) return hourly;
  const need = Math.max(1, Math.floor(tf / H / 2));
  const out: Bar[] = [];
  let cur: Bar | null = null, cnt = 0;
  const flush = () => { if (cur && cnt >= need) out.push(cur); };
  for (const b of hourly) {
    const g = Math.floor(b.t / tf) * tf;
    if (!cur || cur.t !== g) { flush(); cur = { ...b, t: g }; cnt = 1; continue; }
    cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cnt++;
  }
  flush();
  return out;
}

/** smc_core.atr_pine：第 n 根起，前 n 根 TR 平均起算的 Wilder ATR。 */
function atrPine(bars: Bar[], n = 14): number[] {
  const out = new Array<number>(bars.length).fill(NaN);
  const tr = bars.map((b, i) => i === 0 ? b.h - b.l
    : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)));
  if (bars.length < n) return out;
  out[n - 1] = tr.slice(0, n).reduce((a, x) => a + x, 0) / n;
  for (let i = n; i < bars.length; i++) out[i] = (out[i - 1] * (n - 1) + tr[i]) / n;
  return out;
}

export interface BosUpdate { t: number; lvl: number }

/** 回傳做多／做空的止損更新（t＝tf K 收盤時間，已排序）。bars 是「已收盤」的 tf K。 */
export function bosUpdates(bars: Bar[], tf: number, sw = BOS_SW, buf = BOS_BUF): { long: BosUpdate[]; short: BosUpdate[] } {
  const a = atrPine(bars);
  const long: BosUpdate[] = [], short: BosUpdate[] = [];
  let shp = NaN, slp = NaN, shx = true, slx = true;
  for (let b = 0; b < bars.length; b++) {
    if (b >= 2 * sw) {
      const ci = b - sw;
      let okH = true, okL = true;
      for (let q = ci - sw; q <= b; q++) {
        if (q === ci) continue;
        if (bars[q].h >= bars[ci].h) okH = false;
        if (bars[q].l <= bars[ci].l) okL = false;
      }
      if (okH) { shp = bars[ci].h; shx = false; }
      if (okL) { slp = bars[ci].l; slx = false; }
    }
    const c = bars[b].c;
    const up = !shx && c > shp;
    const dn = !slx && c < slp;
    if (up) shx = true;
    if (dn) slx = true;
    // sl_at／sh_at 是這根處理完之後的擺動點（突破不會改擺動價）
    if (up && Number.isFinite(slp) && Number.isFinite(a[b])) long.push({ t: bars[b].t + tf, lvl: slp - buf * a[b] });
    if (dn && Number.isFinite(shp) && Number.isFinite(a[b])) short.push({ t: bars[b].t + tf, lvl: shp + buf * a[b] });
  }
  return { long, short };
}

export interface BosSim { entry: number; risk: number; exitT: number; exitPx: number; moves: number; done: boolean; grossR: number; netR: number }

/**
 * hourly：從進場前（給擺動點暖身，建議 ≥ 30 天）到現在的已收盤 1H K。entry＝進場那根 1H 開盤。
 * 沒碰到止損且未滿 60 天 → done=false（還在持倉；netR 是以最後收盤估的浮動值）。
 */
export function simulateBos(opts: {
  side: 1 | -1; entryT: number; stop: number; hourly: Bar[]; tf: number; fund: FundingPoint[]; now: number;
}): BosSim | null {
  const { side: s, entryT, hourly, tf, fund } = opts;
  const k0 = hourly.findIndex(b => b.t >= entryT);
  if (k0 < 0 || hourly[k0].t !== entryT) return null;
  const entry = hourly[k0].o;
  const risk = Math.abs(entry - opts.stop);
  if (!(risk > 0)) return null;
  // 只用 now 之前已收盤的 tf K
  const tfBars = aggBars(hourly, tf).filter(b => b.t + tf <= opts.now);
  const ups = (s === 1 ? bosUpdates(tfBars, tf).long : bosUpdates(tfBars, tf).short);
  let j = ups.findIndex(u => u.t > entryT);
  if (j < 0) j = ups.length;
  let stop = opts.stop, moves = 0, px = NaN, k = k0;
  const tEnd = entryT + BOS_MAX_HOLD;
  for (; k < hourly.length && hourly[k].t < tEnd; k++) {
    const b = hourly[k];
    while (j < ups.length && ups[j].t <= b.t) {
      if ((ups[j].lvl - stop) * s > 0) { stop = ups[j].lvl; moves++; }
      j++;
    }
    if ((b.o - stop) * s <= 0) { px = b.o; break; }
    if ((s === 1 && b.l <= stop) || (s === -1 && b.h >= stop)) { px = stop; break; }
  }
  let done = Number.isFinite(px);
  if (!done) {
    k = Math.min(k, hourly.length) - 1;
    px = hourly[k].c;
    done = hourly[k].t + H >= tEnd;          // 滿 60 天才算結束
  }
  const exitT = hourly[k].t;
  let fr = 0;
  for (const x of fund) if (x.t > entryT && x.t < exitT + 300_000) fr += x.rate;
  const grossR = (px - entry) * s / risk;
  const netR = grossR - COST * (entry + px) / risk - fr * s * entry / risk;
  return { entry, risk, exitT, exitPx: px, moves, done, grossR, netR };
}

export interface BosShadow {
  id: string; acct: 's1' | 'br'; symbol: string; signalT: number; entryT: number; stop: number; side: 1 | -1;
  opened: boolean;                   // 帳本實際有開（false＝因持倉上限等被擋，影子照算）
  status: 'open' | 'done';
  checkedAt?: number;
  baseDone?: boolean; baseR?: number; baseExitT?: number;
  bosDone?: boolean; bosR?: number; bosExitT?: number; bosMoves?: number;
}

export interface BosGroup { n: number; base: number | null; bos: number | null; diff: number | null; bosWin: number | null }

/** 兩種出場都已結束的單才比。 */
export function summarizeBos(xs: BosShadow[]): Record<'s1' | 'br', BosGroup & { open: number }> {
  const g = (acct: 's1' | 'br') => {
    const all = xs.filter(x => x.acct === acct);
    const d = all.filter(x => x.status === 'done' && Number.isFinite(x.baseR) && Number.isFinite(x.bosR));
    const m = (f: (x: BosShadow) => number) => d.length ? d.reduce((a, x) => a + f(x), 0) / d.length : null;
    return { n: d.length, base: m(x => x.baseR!), bos: m(x => x.bosR!), diff: m(x => x.bosR! - x.baseR!),
      bosWin: d.length ? d.filter(x => x.bosR! > 0).length / d.length : null, open: all.length - d.length };
  };
  return { s1: g('s1'), br: g('br') };
}
