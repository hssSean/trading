// 盤點寫死的樣式：顏色（Tailwind 類別內 vs 其他）、字級、圓角。用法：node tools/snapshots/audit-styles.js
const fs = require('fs');
const path = require('path');
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(f.name)) files.push(p);
  }
})('src');
const cls = {}, pref = {}, other = {}, sizes = {};
let ncls = 0, noth = 0;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/([a-z-]+)-\[(#[0-9A-Fa-f]{6})\]/g)) {
    const k = m[2].toUpperCase();
    cls[k] = (cls[k] || 0) + 1;
    pref[m[1]] = (pref[m[1]] || 0) + 1;
    ncls++;
  }
  const tot = [...s.matchAll(/#[0-9A-Fa-f]{6}\b/g)].length;
  const c = [...s.matchAll(/[a-z-]+-\[#[0-9A-Fa-f]{6}\]/g)].length;
  if (tot - c > 0) { other[f.split(path.sep).join('/')] = tot - c; noth += tot - c; }
  for (const m of s.matchAll(/text-\[([0-9.]+)px\]/g)) sizes[m[1]] = (sizes[m[1]] || 0) + 1;
}
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(' ');
console.log('類別內 hex 用法', ncls, '種類', Object.keys(cls).length);
console.log('前綴', top(pref));
console.log(top(cls));
console.log('非類別（JS／CSS／內嵌）hex 用法', noth);
console.log(JSON.stringify(other, null, 0));
console.log('字級(px)', top(sizes));
