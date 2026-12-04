// Claude 雲端排程送回的判讀結果驗證。逐筆收或拒，不合格的不影響同批其他筆。
import { BATCH_MAX, type Direction, type Impact, type NewsLabel } from './types';

const DIRS: Direction[] = ['bull', 'bear', 'neutral'];
const IMPACTS: Impact[] = ['high', 'medium', 'low'];
const len = (s: string) => Array.from(s).length;

export interface ValidateResult {
  error?: string;
  accepted: { id: string; label: NewsLabel }[];
  rejected: { id: string; reason: string }[];
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && len(s) <= max ? s : null;
}

export function validateLabels(body: unknown, pendingIds: Set<string>, now: number): ValidateResult {
  const out: ValidateResult = { accepted: [], rejected: [] };
  const labels = (body as { labels?: unknown } | null)?.labels;
  if (!Array.isArray(labels)) return { ...out, error: 'body 要是 { labels: [...] }' };
  if (labels.length > BATCH_MAX) return { ...out, error: `一次最多 ${BATCH_MAX} 筆` };

  const seen = new Set<string>();
  for (const raw of labels) {
    const x = (raw ?? {}) as Record<string, unknown>;
    const id = typeof x.id === 'string' ? x.id : '';
    const reject = (reason: string) => out.rejected.push({ id, reason });
    if (!pendingIds.has(id)) { reject('id 不存在或已判讀'); continue; }
    if (seen.has(id)) { reject('重複'); continue; }
    if (!DIRS.includes(x.direction as Direction)) { reject('direction 不合法'); continue; }
    if (!IMPACTS.includes(x.impact as Impact)) { reject('impact 不合法'); continue; }
    const titleZh = str(x.titleZh, 80);
    if (!titleZh) { reject('titleZh 空白或超過 80 字'); continue; }
    const summaryZh = str(x.summaryZh, 120);
    if (!summaryZh) { reject('summaryZh 空白或超過 120 字'); continue; }
    const coins = Array.isArray(x.coins) ? x.coins.map((c) => str(c, 10)) : [];
    if (coins.length < 1 || coins.length > 5 || coins.some((c) => c === null)) { reject('coins 要 1～5 個、每個 ≤ 10 字'); continue; }
    seen.add(id);
    out.accepted.push({
      id,
      label: { direction: x.direction as Direction, impact: x.impact as Impact, coins: coins as string[], titleZh, summaryZh, labeledAt: now },
    });
  }
  return out;
}
