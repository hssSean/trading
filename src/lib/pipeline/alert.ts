// 策略晉級流程（研究端 C:\trading_stratage\pipeline，每週一跟「研究端新資料追蹤」一起跑）的推播判斷。
//
// 研究端寫兩個 Redis key：
//   pipeline:state   JSON：{ at, weeklyAt, nTrials, versions: { "<家族>@<版本>": { stage, risk_factor, paperN, ... } } }
//   pipeline:notify  list（LPUSH，新的在前）：{ at, kind, id, msg }
// kind：validated／rejected／ready_for_approval／paper_failed／paused／risk_change。
// route.ts 每小時看一次，把 at > 上次推播時間的通知推出去；超過 9 天沒跑就提醒一次。
// 這裡只負責通知：上線永遠要使用者在研究端親手 `python -m pipeline.cli approve`，App 不下任何單。
//
// 2026-12-12 建立。

export const PIPELINE_STALE_MS = 9 * 86_400_000;

export interface PipelineNotice { at: number; kind: string; id: string; msg: string }
export interface PipelineVersion {
  stage: string; risk_factor: number | null; paperN: number | null; paperMeanR: number | null; paperNeed: number;
  liveN: number | null; liveMeanR: number | null; failed: string[] | null; note: string | null;
}
export interface PipelineState { at: number; weeklyAt: number | null; nTrials: number; versions: Record<string, PipelineVersion>;
  review?: Record<string, { conclusion: string; tier?: 'paper' | 'small' | 'scale' | null; reason: string; at?: number; fwdDays?: number | null; needDays?: number | null }> }

const parse = <T>(v: unknown): T | null => {
  try { return (typeof v === 'string' ? JSON.parse(v) : v) as T; } catch { return null; }
};

export function parsePipelineState(raw: unknown): PipelineState | null {
  const s = raw == null ? null : parse<PipelineState>(raw);
  return s && typeof s.at === 'number' && s.versions ? s : null;
}

const TITLE: Record<string, string> = {
  ready_for_approval: '✅ 策略達標，等你核准',
  paper_failed: '❌ 紙上帳本跌出回測區間',
  paused: '🔴 實盤跌出回測區間，已暫停',
  risk_change: '⚠ 策略風險倍數改變',
  validated: '🧪 新策略通過驗證，上紙上帳本',
  rejected: '🧪 新策略沒通過驗證',
  auto_live: '🤖 自動上線（第 1 級）', tier_up: '🤖 加碼一級', tier_down: '🤖 降一級', delist: '🤖 自動下架', replace: '🤖 自動換版',
  halt: '⛔ 全部停機', resume: '▶ 人工解除停機', guardrails_invalid: '⛔ 護欄設定有問題',
  would_auto_live: '（總開關關）會自動上線', would_tier_up: '（總開關關）會加碼', would_tier_down: '（總開關關）會降級',
  would_delist: '（總開關關）會下架', would_replace: '（總開關關）會換版',
  ideas_summary: '📚 外部想法週報', ideas_skipped: '📚 外部想法這週跳過',
  shadow_summary: '👁 前向影子追蹤週報（門檻未過，不上線）',
  review_keep: '🩺 每週檢查：紙上（繼續）', review_keep_small: '🩺 每週檢查：可小額實盤', review_keep_scale: '🩺 每週檢查：可加大資金',
  review_needs_proposals: '🩺 每週檢查：該停，待提出調整方案', review_optimizing: '🩺 每週檢查：試調整方案中', review_parallel: '🩺 每週檢查：新舊版本並行', review_observe: '🩺 每週檢查：待觀察', review_eliminate: '🩺 每週檢查：淘汰（停開新倉）',
  review_adjust: '🩺 每週檢查：開新版本重新驗證', review_error: '🩺 每週檢查：程式或資料錯誤，先修', review_restore: '🩺 人工還原策略',
};

/** 要推的通知（舊到新，最多 max 則）與新的「已推到」時間＝最後推出的那則（沒推到的留給下次） */
export function decidePipelinePush(list: unknown[], sentAt: number, max = Infinity): { push: { title: string; body: string; tag: string }[]; newSentAt: number; remaining: number } {
  const items = list.map(v => parse<PipelineNotice>(v)).filter((x): x is PipelineNotice => !!x && typeof x.at === 'number' && x.at > sentAt)
    .sort((a, b) => a.at - b.at);
  const take = items.slice(0, max);
  return {
    push: take.map(x => ({ title: `${TITLE[x.kind] ?? TITLE[x.kind.replace(/_(paper|small|scale)$/, '')] ?? '策略流程'}：${x.id}`, body: x.msg, tag: `pipeline-${x.id}` })),
    newSentAt: take.length ? take[take.length - 1].at : sentAt,
    remaining: items.length - take.length,
  };
}

/** 摘要裡每一行用的短結論（標題去掉表情與「每週檢查：」前綴） */
export function shortLabel(kind: string): string {
  const t = TITLE[kind] ?? TITLE[kind.replace(/_(paper|small|scale)$/, '')] ?? kind;
  // 去掉開頭的表情與符號（逐字判斷：中日文、英數字、括號才算內容開始；不用 \p{…}，專案的 TS target 不支援 u 旗標）
  const chars = Array.from(t);
  const isText = (c: string) => /[A-Za-z0-9（(]/.test(c) || (c.charCodeAt(0) >= 0x3000 && c.charCodeAt(0) <= 0x9FFF) || (c.charCodeAt(0) >= 0xFF00 && c.charCodeAt(0) <= 0xFFEF);
  let i = 0;
  while (i < chars.length && !isText(chars[i])) i++;
  return chars.slice(i).join('').replace(/^每週檢查：/, '').trim();
}

export const DIGEST_MAX_ITEMS = 20;
export const DIGEST_MAX_LINES = 12;

/**
 * 同一批待推通知合併成一則推播（2026-12-12）：標題寫幾則、哪些類型，內文一行一個「策略：結論」，完整內容在 App 策略總覽。
 * 分批不跳過：一則最多收最舊的 maxItems 則，已推到＝最後收進來的那則，剩下的下次再合併推。
 */
export function pipelineDigest(list: unknown[], sentAt: number, maxItems = DIGEST_MAX_ITEMS, maxLines = DIGEST_MAX_LINES):
  { push: { title: string; body: string; tag: string } | null; newSentAt: number; count: number; remaining: number } {
  const items = list.map(v => parse<PipelineNotice>(v)).filter((x): x is PipelineNotice => !!x && typeof x.at === 'number' && x.at > sentAt)
    .sort((a, b) => a.at - b.at);
  const take = items.slice(0, maxItems);
  if (!take.length) return { push: null, newSentAt: sentAt, count: 0, remaining: 0 };
  const byType = new Map<string, number>();
  for (const x of take) byType.set(shortLabel(x.kind), (byType.get(shortLabel(x.kind)) ?? 0) + 1);
  const types = Array.from(byType.entries()).sort((a, b) => b[1] - a[1]);
  const typeText = types.slice(0, 3).map(([k, n]) => `${k} ${n}`).join('、') + (types.length > 3 ? ` 等 ${types.length} 類` : '');
  const urgent = take.some(x => ['halt', 'paused', 'guardrails_invalid', 'review_error'].includes(x.kind));
  const lines = take.map(x => `・${x.id}：${shortLabel(x.kind)}`);
  const more = items.length - take.length;
  const body = [
    ...lines.slice(0, maxLines),
    ...(lines.length > maxLines ? [`…另 ${lines.length - maxLines} 則`] : []),
    more > 0 ? `還有 ${more} 則下次推。完整內容在 App 策略總覽` : '完整內容在 App 策略總覽',
  ].join('\n');
  return {
    push: { title: `${urgent ? '⛔ ' : ''}策略流程 ${take.length} 則：${typeText}`, body, tag: 'pipeline-digest' },
    newSentAt: take[take.length - 1].at, count: take.length, remaining: more,
  };
}

export function pipelineStale(s: PipelineState | null, now: number): boolean {
  return !!s && now - (s.weeklyAt ?? s.at) > PIPELINE_STALE_MS;
}

const STAGE: Record<string, string> = {
  candidate: '待驗證', validated: '已驗證', rejected: '淘汰', paper: '紙上', paper_failed: '紙上未達標',
  awaiting_approval: '等你核准', live: '實盤', paused: '暫停', retired: '退休',
};

/** npm run status 的一行 */
export function pipelineStatusLine(s: PipelineState | null, now: number): string {
  if (!s) return '策略流程（pipeline）  還沒跑過';
  const age = (now - (s.weeklyAt ?? s.at)) / 86_400_000;
  const vs = Object.entries(s.versions).sort(([a], [b]) => a.localeCompare(b)).map(([id, v]) => {
    const p = v.paperN != null && ['paper', 'paper_failed', 'awaiting_approval'].includes(v.stage)
      ? ` ${v.paperN}/${v.paperNeed}${v.paperMeanR != null ? ` ${v.paperMeanR >= 0 ? '+' : ''}${v.paperMeanR.toFixed(2)}R` : ''}` : '';
    return `${id} ${STAGE[v.stage] ?? v.stage}${p}`;
  });
  const flag = Object.values(s.versions).some(v => v.stage === 'awaiting_approval') ? ' ⚠ 有策略等你核准' : '';
  return `策略流程（pipeline，N=${s.nTrials}，${age.toFixed(1)} 天前${age > 9 ? ' ⚠' : ''}）${flag}\n  ${vs.join('｜')}`;
}

/** XS 前向影子追蹤（研究端 pipeline/shadow.py 每天寫 Redis shadow:xs）。只是追蹤，不計入任何上線判定 */
export interface ShadowSummary {
  at: number; start: string; note: string; names: Record<string, string>;
  results: Record<string, Record<'all' | 'crypto', { days: number; cum?: number; crypto_contrib?: number; tradfi_contrib?: number; last7?: number }>>;
}
export function shadowStatusLine(s: ShadowSummary | null, now: number): string {
  if (!s) return 'XS 前向影子追蹤  還沒跑過（研究端 run_xcheck.cmd 每天跑）';
  const pct = (x?: number) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);
  const age = (now - s.at) / 86_400_000;
  const parts = Object.entries(s.results).map(([id, r]) =>
    `${s.names[id] ?? id} ${r.all?.days ?? 0} 天：含傳統金融 ${pct(r.all?.cum)}（加密 ${pct(r.all?.crypto_contrib)}／傳統金融 ${pct(r.all?.tradfi_contrib)}）、只含加密 ${pct(r.crypto?.cum)}`);
  return `XS 前向影子追蹤（起點 ${s.start}，${age.toFixed(1)} 天前${age > 3 ? ' ⚠' : ''}；門檻未過，只追蹤）\n  ${parts.join('｜')}`;
}
