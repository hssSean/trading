// 一次性轉換：把 Tailwind 類別裡寫死的 #hex、px 字級、[10px] 圓角換成 tokens.json 裡同值的名稱。外觀不變。
// 用法：node tools/design/codemod-classes.js [--dry]
const fs = require('fs');
const path = require('path');
const t = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'src/styles/tokens.json'), 'utf8'));
const hexMap = Object.fromEntries(Object.entries(t.legacyHexToToken).map(([h, k]) => [h.toUpperCase(), k]));
const sizeMap = Object.fromEntries(Object.entries(t.fontSizes).map(([k, v]) => [v.replace('px', ''), k]));
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(f.name)) files.push(p);
  }
})(path.join(__dirname, '..', '..', 'src'));
let nHex = 0, nSize = 0, nRad = 0, nFiles = 0;
const left = {};
for (const f of files) {
  if (f.endsWith('tokens.css')) continue;
  let s = fs.readFileSync(f, 'utf8'), o = s;
  s = s.replace(/\b([a-z]+(?:-[a-z]+)*)-\[(#[0-9A-Fa-f]{6})\]/g, (m, pre, hex) => {
    const k = hexMap[hex.toUpperCase()];
    if (!k) { left[hex.toUpperCase()] = (left[hex.toUpperCase()] || 0) + 1; return m; }
    nHex++; return `${pre}-${k}`;
  });
  s = s.replace(/\btext-\[([0-9]+(?:\.[0-9]+)?)px\]/g, (m, n) => { const k = sizeMap[n]; if (!k) return m; nSize++; return `text-${k}`; });
  s = s.replace(/\brounded-\[10px\]/g, () => { nRad++; return 'rounded-ctl'; });
  if (s !== o) { nFiles++; if (!process.argv.includes('--dry')) fs.writeFileSync(f, s, 'utf8'); }
}
console.log({ files: nFiles, hex: nHex, size: nSize, radius: nRad, 沒對應的hex: left });
