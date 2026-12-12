// 靜默失效健康檢查（2026-12-12）。
//
// 這個專案三次「沒出錯但沒在做事」：S1 空幣池 5 天（2026-10-12）、DS 229 個訊號全被「缺進場那根 1H」
// 跳過 11 天（2026-12-12）、研究端月更新兩次失敗沒人發現。共同點：排程每次都「準時跑完」，
// 既有告警只看心跳，所以都沒響。這裡看的是產出：
//   1. 進度落後：每個帳本的決策時點（lastT）落後現在多久（排程沒跑或卡住）
//   2. 訊號乾旱：多久沒有任何候選紀錄（含被擋的）；門檻 = 回測候選率下「這麼久 0 筆」機率 < 0.1%
//   3. 技術性跳過：最近的候選被「資料／技術」原因擋掉的比例（設計上的原因如 BTC 條件、持倉上限不算）
//   4. 幣池：今天的 prep 快照幣池大小（S1 事故是空的）
//   5. 研究端資料與排程：新資料追蹤、pipeline、XS 影子追蹤多久沒跑、資料最新時間落後多久
// 純函數；route.ts 每 3 小時呼叫、推播新的 bad，status 全印。測試 tests/health.test.ts。

const H = 3_600_000;
const DAY = 24 * H;

export type Level = 'ok' | 'warn' | 'bad';
export interface HealthFinding { key: string; level: Level; msg: string }

/** 帳本的節奏與回測候選率（每天）。rate 來自研究端回測交易數 ÷ 天數，是「進場」數，候選（含被擋）只會更多 → 門檻偏寬 */
export const LEDGERS: Record<string, { name: string; period: number; graceMs: number; ratePerDay: number }> = {
  s3a: { name: 'S3', period: DAY, graceMs: 3 * H, ratePerDay: 0.22 },
  s1: { name: 'S1', period: 12 * H, graceMs: 3 * H, ratePerDay: 1.0 },
  br: { name: 'BR', period: 12 * H, graceMs: 3 * H, ratePerDay: 1.07 },
  sq: { name: 'SQ', period: 12 * H, graceMs: 3 * H, ratePerDay: 0.22 },
  ds: { name: 'DS', period: H, graceMs: 2 * H, ratePerDay: 2.2 },
};
/** 「這麼久 0 筆」的機率門檻（Poisson）：gap > ln(1/p)/λ */
export const DROUGHT_P = 0.001;
export const droughtDays = (ratePerDay: number) => Math.log(1 / DROUGHT_P) / ratePerDay;

/** 設計上的跳過原因（策略本來就會擋）；其他一律當成技術／資料問題 */
const DESIGN_REASONS = [/^BTC 條件不成立/, /^持倉中/, /^持倉上限/, /^風險加總上限/, /^帳戶已停用/, /^分數 /, /^市場過熱/,
  /^資金費擁擠/, /^該幣 D−1/, /^上一筆在訊號 K 線期間才出場/, /^止損距離/, /^低於最小下單量/];
export const isDesignReason = (r: string | undefined) => !r || DESIGN_REASONS.some(re => re.test(r));
export const TECH_SHARE_BAD = 0.3;
export const TECH_MIN_N = 10;

export interface SignalRow { acct: string; symbol?: string; signalT: number; decision: string; reason?: string; at: number }
export interface HealthInput {
  now: number;
  meta: Record<string, unknown>;
  signals: SignalRow[];
  /** 今天 prep 快照的幣池大小（null = 快照不存在） */
  uniToday: number | null;
  fresh: { at: number; ok?: boolean; dataEnd?: number } | null;
  pipeline: { at: number; weeklyAt?: number | null } | null;
  /** XS 前向影子追蹤（研究端每天 run_xcheck.cmd 寫 shadow:xs）；undefined = 呼叫端沒給（不檢查） */
  shadow?: { at: number } | null;
}

const num = (v: unknown) => (v == null || v === '' ? NaN : Number(v));
const ago = (ms: number) => (ms >= DAY ? `${(ms / DAY).toFixed(1)} 天` : `${(ms / H).toFixed(1)} 小時`);

export function healthFindings(i: HealthInput): HealthFinding[] {
  const out: HealthFinding[] = [];
  const add = (key: string, level: Level, msg: string) => out.push({ key, level, msg });
  const X = Math.floor(i.now / DAY) * DAY;

  // 4. 幣池（prep 在 UTC 00:05 之後才有今天的）
  if (i.now - X > 2 * H) {
    if (i.uniToday == null) add('prep.missing', 'bad', '今天的 prep 快照不存在（UTC 00:05 應該已建立）——S3／S1／BR／SQ／DS 今天都沒有幣池');
    else if (i.uniToday < 50) add('prep.uni', 'bad', `今天的幣池只有 ${i.uniToday} 個幣（應 ≥ 50）——S1 空幣池事故同型`);
  }

  for (const [k, L] of Object.entries(LEDGERS)) {
    const metaKey = k === 's3a' ? 's3.lastDay' : `${k}.lastT`;
    const startKey = k === 's3a' ? 'trackStart.s3a' : `trackStart.${k}`;
    const lastT = num(i.meta[metaKey]);
    const start = num(i.meta[startKey]);
    // 1. 進度落後：最新可處理的決策時點 ≈ now − (period 對齊) ；落後超過一個週期＋寬限就是卡住
    if (Number.isFinite(lastT)) {
      const lag = i.now - lastT;
      if (lag > L.period + L.period + L.graceMs) add(`${k}.lag`, 'bad', `${L.name} 帳本的決策時點停在 ${ago(lag)}前（每 ${ago(L.period)}一次）——排程沒跑或卡住`);
    } else if (k !== 's3a') add(`${k}.lag`, 'warn', `${L.name} 帳本還沒初始化（沒有 ${metaKey}）`);

    // 2. 訊號乾旱（追蹤起點之後才算）
    // 同一個候選（幣＋訊號時間）可能被記過多次（例如重播），只看最新那次的決定
    const latest = new Map<string, SignalRow>();
    for (const s of i.signals) {
      if (s.acct !== k) continue;
      const id = `${s.symbol ?? ''}:${s.signalT}`;
      const o = latest.get(id);
      if (!o || s.at > o.at) latest.set(id, s);
    }
    const rows = Array.from(latest.values());
    const lastSig = rows.length ? Math.max(...rows.map(s => s.at)) : NaN;
    const since = Number.isFinite(lastSig) ? lastSig : start;
    const limit = droughtDays(L.ratePerDay) * DAY;
    if (Number.isFinite(since) && i.now - since > limit) {
      add(`${k}.drought`, 'bad', `${L.name} 已 ${ago(i.now - since)}沒有任何候選（含被擋的）；回測的候選率下這麼久 0 筆的機率 < 0.1%`);
    }

    // 3. 技術性跳過：最近 7 天的候選
    const recent = rows.filter(s => i.now - s.at <= 7 * DAY);
    const tech = recent.filter(s => s.decision !== 'open' && !isDesignReason(s.reason));
    if (recent.length >= TECH_MIN_N && tech.length / recent.length > TECH_SHARE_BAD) {
      const top = Object.entries(tech.reduce<Record<string, number>>((a, s) => { const r = (s.reason ?? '').replace(/[（(].*$/, ''); a[r] = (a[r] ?? 0) + 1; return a; }, {}))
        .sort((a, b) => b[1] - a[1])[0];
      add(`${k}.tech`, 'bad', `${L.name} 最近 7 天 ${recent.length} 個候選有 ${tech.length} 個被技術原因擋掉（最多：「${top[0]}」${top[1]} 個）——DS「缺進場那根 1H」事故同型`);
    }
    // 有候選、全部沒進場、而且不是全被設計原因擋：也算異常（技術原因比例低但沒有一筆開）
    const opens = recent.filter(s => s.decision === 'open').length;
    if (recent.length >= 3 * TECH_MIN_N && opens === 0 && tech.length > 0 && !out.some(f => f.key === `${k}.tech`)) {
      add(`${k}.noopen`, 'warn', `${L.name} 最近 7 天 ${recent.length} 個候選、0 筆進場，其中 ${tech.length} 個是技術原因`);
    }
  }

  // 5. 研究端
  if (!i.fresh) add('fresh.never', 'warn', '研究端新資料追蹤從沒寫過結果（s3s1:fresh）');
  else {
    if (i.now - i.fresh.at > 9 * DAY) add('fresh.stale', 'bad', `研究端新資料追蹤 ${ago(i.now - i.fresh.at)}沒跑（每週一）——筆電沒開或排程壞了`);
    else if (i.fresh.ok === false) add('fresh.failed', 'bad', '研究端新資料追蹤上次執行失敗（看 trading_stratage/reports/monthly/run.log）');
    if (i.fresh.dataEnd && i.now - i.fresh.dataEnd > 40 * DAY) add('fresh.data', 'warn', `研究端資料只到 ${ago(i.now - i.fresh.dataEnd)}前（應補到上個月底）`);
  }
  if (i.pipeline) {
    const t = i.pipeline.weeklyAt ?? i.pipeline.at;
    if (i.now - t > 9 * DAY) add('pipeline.stale', 'bad', `策略流程 pipeline ${ago(i.now - t)}沒跑`);
  }
  if (i.shadow !== undefined) {
    if (!i.shadow) add('shadow.never', 'warn', 'XS 前向影子追蹤還沒寫過結果（研究端 run_xcheck.cmd 每天跑）');
    else if (i.now - i.shadow.at > 3 * DAY) add('shadow.stale', 'bad', `XS 前向影子追蹤 ${ago(i.now - i.shadow.at)}沒更新（每天跟 S3 對帳一起跑）——筆電沒開或排程被中斷`);
  }
  return out;
}

/** 要推播的：bad 且（沒推過或推過超過 cooldown） */
export function healthToPush(f: HealthFinding[], notified: Record<string, unknown>, now: number, cooldownMs = DAY): HealthFinding[] {
  return f.filter(x => x.level === 'bad' && !(now - num(notified[x.key]) < cooldownMs));
}
