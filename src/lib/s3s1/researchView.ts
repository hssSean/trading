// 帳本頁「研究端登記測試」區塊（2026-12-12）：研究端 pipeline 每個登記過的版本（pipeline:state）＋ XS 前向影子追蹤（shadow:xs）。
// 合格（通過驗證、正在紙上／等核准／實盤，或前向追蹤中）排前面；沒通過的收合，附沒過的門檻。帳本本身（@ledger）不重複列。純函數。
import type { PipelineState, PipelineVersion } from '@/lib/pipeline/alert';
import type { StatusResp } from './statusView';

export interface ResearchItem {
  id: string; name: string; stage: string; stageLabel: string; group: 'qualified' | 'rejected';
  detail: string; progress: { have: number; need: number } | null; meanR: number | null;
}

const STAGE_LABEL: Record<string, string> = {
  candidate: '待驗證', validated: '通過驗證', paper: '紙上', awaiting_approval: '達標等核准', live: '實盤', paused: '暫停',
  rejected: '沒通過驗證', paper_failed: '紙上未達標', retired: '已停用',
};
const QUALIFIED = new Set(['validated', 'paper', 'awaiting_approval', 'live', 'paused', 'candidate']);

/** 研究端版本 id → 好讀的名字 */
export function prettyName(id: string, note?: string | null): string {
  const [fam, ver] = id.split('@');
  if (note && note.length <= 40) return note;
  const map: Record<string, string> = { xstrend: 'XSTREND', xsmom: 'XSMOM', s4: 'S4+' };
  if (fam.startsWith('pool-')) return `候選池 ${ver}`;
  if (fam.startsWith('idea-')) return `外部想法 ${ver}`;
  return `${map[fam] ?? fam} ${ver}`;
}

export function researchList(p: PipelineState | null, shadow: StatusResp['shadow'] | null): { qualified: ResearchItem[]; rejected: ResearchItem[] } {
  const items: ResearchItem[] = [];
  for (const [id, v] of Object.entries(p?.versions ?? {}) as [string, PipelineVersion][]) {
    if (id.endsWith('@ledger')) continue;                         // 帳本自己有卡片
    const group = QUALIFIED.has(v.stage) ? 'qualified' : 'rejected';
    const progress = v.stage === 'paper' && v.paperN != null ? { have: v.paperN, need: v.paperNeed } : null;
    const detail = group === 'rejected'
      ? (v.failed?.length ? `沒過：${v.failed.join('、')}` : STAGE_LABEL[v.stage] ?? v.stage)
      : v.stage === 'paper' ? `紙上 ${v.paperN ?? 0}／${v.paperNeed} 筆${v.paperMeanR != null ? `・平均 ${v.paperMeanR >= 0 ? '+' : ''}${v.paperMeanR.toFixed(2)}R` : ''}`
      : v.stage === 'live' ? `實盤 ${v.liveN ?? 0} 筆${v.liveMeanR != null ? `・平均 ${v.liveMeanR >= 0 ? '+' : ''}${v.liveMeanR.toFixed(2)}R` : ''}`
      : STAGE_LABEL[v.stage] ?? v.stage;
    items.push({ id, name: prettyName(id), stage: v.stage, stageLabel: STAGE_LABEL[v.stage] ?? v.stage, group, detail, progress,
      meanR: v.paperMeanR ?? v.liveMeanR ?? null });
  }
  for (const [sid, r] of Object.entries(shadow?.results ?? {})) {
    const pct = (x?: number) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`);
    items.push({ id: `shadow:${sid}`, name: shadow!.names[sid] ?? sid, stage: 'shadow', stageLabel: '前向追蹤', group: 'qualified',
      detail: `${r.all?.days ?? 0} 天・含傳統金融 ${pct(r.all?.cum)}・只含加密 ${pct(r.crypto?.cum)}（門檻未過，只追蹤不上線）`, progress: null, meanR: null });
  }
  const order = ['live', 'awaiting_approval', 'paper', 'validated', 'candidate', 'paused', 'shadow'];
  const qualified = items.filter(i => i.group === 'qualified').sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage) || a.id.localeCompare(b.id));
  const rejected = items.filter(i => i.group === 'rejected').sort((a, b) => a.id.localeCompare(b.id));
  return { qualified, rejected };
}

/** 帳本卡片用：帳本 key → 每週檢查（review）的分級標籤與理由。S3-B 跟著 S3-A */
export function ledgerReview(review: StatusResp['review'] | undefined, key: string): { label: string; reason: string; tier: string | null; weaker: boolean } | null {
  const r = review?.[`${key === 's3b' ? 's3a' : key}@ledger`];
  if (!r) return null;
  const tierLabel: Record<string, string> = { paper: '紙上', small: '可小額實盤', scale: '可加大資金' };
  const concl: Record<string, string> = { keep: '紙上', eliminate: '已停用', error: '待修', optimizing: '優化中', needs_proposals: '待提出方案', parallel: '新舊並行' };
  const label = r.conclusion === 'keep' ? (tierLabel[r.tier ?? 'paper'] ?? '紙上') : (concl[r.conclusion] ?? r.conclusion);
  return { label, reason: r.reason, tier: r.tier ?? null, weaker: /比回測弱/.test(r.reason) };
}
