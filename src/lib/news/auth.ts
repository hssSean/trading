// 判讀 API 的密鑰檢查（NEWS_LABEL_SECRET）。這把密鑰只能讀未判讀新聞、寫標籤。
import { timingSafeEqual } from 'crypto';

export function checkNewsSecret(header: string | null, secret: string | undefined): 'ok' | 'missing' | 'bad' {
  if (!secret) return 'missing';
  if (header !== null && !header.startsWith('Bearer ')) return 'bad';
  const got = (header ?? '').replace(/^Bearer\s+/, '').trim();
  const a = Buffer.from(got), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'bad';
}
