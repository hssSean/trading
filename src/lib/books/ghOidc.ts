// 驗證「這個請求真的來自我們的私人 repo 的 GitHub Actions」。GitHub 每次執行會簽一張短效的身分證明（OIDC），
// 這裡用 GitHub 公開的公鑰驗，所以兩邊都不用放任何密鑰。
import { createPublicKey, verify, type JsonWebKey } from 'crypto';

export const ISSUER = 'https://token.actions.githubusercontent.com';
export const AUDIENCE = 'crypto-trader-books';
export const DATA_REPO = 'hssSean/trading-paper-data';
export type Jwk = JsonWebKey & { kid?: string };

const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Record<string, unknown>;

/** 通過回 null，不通過回原因（只寫進伺服器紀錄，不回給對方） */
export function checkGithubToken(token: string, keys: Jwk[], nowMs: number): string | null {
  try {
    const seg = token.split('.');
    if (seg.length !== 3) return '不是 JWT';
    const h = part(seg[0]), c = part(seg[1]);
    if (h.alg !== 'RS256') return '簽章方式不對';
    const jwk = keys.find(k => k.kid === h.kid && k.kty === 'RSA');
    if (!jwk) return '找不到對應的公鑰';
    if (!verify('RSA-SHA256', Buffer.from(`${seg[0]}.${seg[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(seg[2], 'base64url'))) return '簽章不符';
    const now = nowMs / 1000;
    if (typeof c.exp !== 'number' || c.exp < now) return '過期';
    if (typeof c.nbf === 'number' && c.nbf > now + 60) return '還沒生效';
    if (c.iss !== ISSUER || c.aud !== AUDIENCE) return '發行者或對象不對';
    if (c.repository !== DATA_REPO || c.ref !== 'refs/heads/main') return '不是指定的 repo 或分支';
    return null;
  } catch { return '讀不懂'; }
}
