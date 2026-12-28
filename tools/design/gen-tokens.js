// 由 src/styles/tokens.json 產生 src/styles/tokens.css。用法：node tools/design/gen-tokens.js [--check]
// --check：只比對，不一致就以非 0 結束（測試用，確保 CSS 沒有被手改）。
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const t = JSON.parse(fs.readFileSync(path.join(root, 'src/styles/tokens.json'), 'utf8'));
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');
function build() {
  const L = [];
  L.push('/* 由 tools/design/gen-tokens.js 從 src/styles/tokens.json 產生，不要手改。 */');
  L.push(':root {');
  L.push('  color-scheme: dark;   /* 捲軸、表單控制項跟著深色 */');
  L.push('  /* 顏色：RGB 三個通道，Tailwind 用 rgb(var(--rgb-名稱) / alpha)，所以 bg-up/35 這類透明度寫法都能用 */');
  for (const [k, v] of Object.entries(t.colors)) L.push(`  --rgb-${k}: ${rgb(v)};   /* ${v} */`);
  L.push('  /* 舊名稱（相容 globals.css 與內嵌樣式的 var(--up) 寫法） */');
  for (const [k, v] of Object.entries(t.aliases)) L.push(`  ${k}: rgb(var(--rgb-${v}));`);
  L.push('  /* 字級 */');
  for (const [k, v] of Object.entries(t.fontSizes)) L.push(`  --${k}: ${v};`);
  L.push('  /* 圓角 */');
  for (const [k, v] of Object.entries(t.radius)) L.push(`  --radius-${k === 'DEFAULT' ? 'base' : k}: ${v};`);
  L.push('}');
  L.push('');
  L.push('/* 亮色模式：位置先留著，新風格定案後在這裡覆寫上面的 --rgb-* 與 --radius-*。');
  L.push('   用法：<html data-theme="light">。目前沒有任何元素設這個屬性，所以不影響現有畫面。 */');
  L.push(":root[data-theme='light'] {");
  L.push('  color-scheme: light;');
  L.push('  /* --rgb-page: 255 255 255; */');
  L.push('}');
  return L.join('\n') + '\n';
}
const out = path.join(root, 'src/styles/tokens.css');
const next = build();
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== next) { console.error('tokens.css 與 tokens.json 不一致，請跑 node tools/design/gen-tokens.js'); process.exit(1); }
  console.log('tokens.css 一致');
} else {
  fs.writeFileSync(out, next, 'utf8');
  console.log('已產生', out);
}
