// 首頁「策略總覽」（2026-12-13）：把研究端每週檢查（pipeline:state.review）、淘汰標記（s3s1:retired）、
// 前向影子追蹤（shadow:xs）、健康檢查（health:last）、全自動總開關（autopilot:alloc）合成一張表。純函數，測試 tests/statusView.test.ts。

export type StratStatus = 'keep' | 'observe' | 'retired' | 'shadow' | 'error' | 'unknown';
export interface StratRow {
  key: string; name: string; where: string;
  status: StratStatus; label: string; reason: string;
  progress?: { have: number; need: number } | null;
}
export interface HealthDoc { at: number; findings: { key: string; level: 'ok' | 'warn' | 'bad'; msg: string }[] }
export interface ReviewEntry { conclusion: string; reason: string; at?: number; fwdDays?: number | null; needDays?: number | null }
export interface StatusResp {
  ok: boolean; reason?: string; now: number;
  retired: Record<string, { at?: number; reason?: string }>;
  review: Record<string, ReviewEntry>;
  pipelineAt: number | null;
  health: HealthDoc | null;
  autopilot: { enabled: boolean; halted: string | null; allocCount: number; at: number | null } | null;
  shadow: { start: string; at: number; results: Record<string, Record<'all' | 'crypto', { days: number; cum?: number; tradfi_contrib?: number; crypto_contrib?: number }>>; names: Record<string, string> } | null;
}

/** App 裡跑過或在跑的策略（研究端 review 的 key → App 的帳本） */
export const STRATEGIES: { key: string; reviewKey: string; retiredKey: string; name: string; where: string }[] = [
  { key: 'ds', reviewKey: 'ds@ledger', retiredKey: 'ds', name: 'DS 急跌反轉 24h', where: '模擬帳本' },
  { key: 's3a', reviewKey: 's3a@ledger', retiredKey: 's3a', name: 'S3 唐奇安趨勢（A／B）', where: '模擬帳本＋testnet 真倉' },
  { key: 's1', reviewKey: 's1@ledger', retiredKey: 's1', name: 'S1 12H Keltner', where: '模擬帳本＋testnet 試跑' },
  { key: 'br', reviewKey: 'br@ledger', retiredKey: 'br', name: 'BR 空頭反彈做空', where: '模擬帳本＋testnet 試跑' },
  { key: 'sq', reviewKey: 'sq@ledger', retiredKey: 'sq', name: 'SQ 12H 壓縮突破', where: '模擬帳本' },
  { key: 'ctrend', reviewKey: 'ctrend', retiredKey: 'ctrend', name: 'CTREND 週帳本', where: 'EC2 週帳本' },
];

const LABEL: Record<StratStatus, string> = { keep: '保留', observe: '待觀察', retired: '已淘汰', shadow: '前向追蹤', error: '待修', unknown: '未檢查' };

export function strategyBoard(s: StatusResp): StratRow[] {
  const bad = new Set((s.health?.findings ?? []).filter(f => f.level === 'bad').map(f => f.key.split('.')[0]));
  const rows: StratRow[] = STRATEGIES.map(st => {
    const rv = s.review[st.reviewKey];
    const ret = s.retired[st.retiredKey];
    let status: StratStatus = 'unknown';
    let reason = '每週檢查還沒跑過';
    let progress: StratRow['progress'] = null;
    if (bad.has(st.key)) { status = 'error'; reason = (s.health?.findings ?? []).find(f => f.level === 'bad' && f.key.startsWith(`${st.key}.`))?.msg ?? '健康檢查有問題'; }
    else if (ret) { status = 'retired'; reason = ret.reason ?? rv?.reason ?? ''; }
    else if (rv) {
      status = rv.conclusion === 'keep' ? 'keep' : rv.conclusion === 'eliminate' ? 'retired' : rv.conclusion === 'error' ? 'error' : 'observe';
      reason = rv.reason;
      if (status === 'observe' && rv.fwdDays != null && rv.needDays) progress = { have: rv.fwdDays, need: rv.needDays };
    }
    return { key: st.key, name: st.name, where: st.where, status, label: LABEL[status], reason, progress };
  });
  for (const [id, r] of Object.entries(s.shadow?.results ?? {})) {
    rows.push({ key: `shadow:${id}`, name: s.shadow!.names[id] ?? id, where: '前向影子追蹤（不上線）', status: 'shadow', label: LABEL.shadow,
      reason: `起點 ${s.shadow!.start}・${r.all?.days ?? 0} 天・門檻未過，只追蹤`, progress: null });
  }
  const order: StratStatus[] = ['error', 'keep', 'observe', 'shadow', 'unknown', 'retired'];
  return rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}

export function healthSummary(h: HealthDoc | null, now: number): { level: 'ok' | 'warn' | 'bad' | 'none'; text: string; items: string[] } {
  if (!h) return { level: 'none', text: '健康檢查還沒跑過', items: [] };
  const bad = h.findings.filter(f => f.level === 'bad'), warn = h.findings.filter(f => f.level === 'warn');
  const age = Math.round((now - h.at) / 3_600_000);
  if (bad.length) return { level: 'bad', text: `${bad.length} 項異常（${age} 小時前檢查）`, items: bad.map(f => f.msg) };
  if (warn.length) return { level: 'warn', text: `${warn.length} 項提醒（${age} 小時前檢查）`, items: warn.map(f => f.msg) };
  return { level: 'ok', text: `帳本進度、候選、幣池、研究端排程都正常（${age} 小時前檢查）`, items: [] };
}
