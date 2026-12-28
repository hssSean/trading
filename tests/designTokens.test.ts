import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import tokens from '../src/styles/tokens.json';

const root = path.join(__dirname, '..');

describe('設計變數', () => {
  it('tokens.css 與 tokens.json 同步（沒人手改產生檔）', () => {
    expect(() => execFileSync('node', ['tools/design/gen-tokens.js', '--check'], { cwd: root, stdio: 'pipe' })).not.toThrow();
  });
  it('每個顏色都是 6 位 hex，且別名都指向存在的顏色', () => {
    for (const [k, v] of Object.entries(tokens.colors)) expect(v, k).toMatch(/^#[0-9A-Fa-f]{6}$/);
    for (const [a, c] of Object.entries(tokens.aliases)) expect(Object.keys(tokens.colors), a).toContain(c);
  });
  it('程式碼的 Tailwind 類別裡沒有可以換成變數的寫死 hex', () => {
    const known = new Set(Object.keys(tokens.legacyHexToToken).map(h => h.toUpperCase()));
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx|ts|css)$/.test(e.name) && !e.name.endsWith('tokens.css')) {
          const s = fs.readFileSync(p, 'utf8');
          const re = /\b[a-z]+(?:-[a-z]+)*-\[(#[0-9A-Fa-f]{6})\]/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(s))) if (known.has(m[1].toUpperCase())) bad.push(`${path.relative(root, p)} ${m[0]}`);
        }
      }
    };
    walk(path.join(root, 'src'));
    expect(bad).toEqual([]);
  });
});
