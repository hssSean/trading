import type { Config } from 'tailwindcss';
import tokens from './src/styles/tokens.json';

// 設計變數的唯一來源是 src/styles/tokens.json（產生 src/styles/tokens.css）。這裡只負責把名稱接到 Tailwind，不寫數值。
// 顏色用 rgb(var(--rgb-名稱) / <alpha-value>)，所以 bg-up/35 這種透明度寫法照常可用。
const c = (k: string) => `rgb(var(--rgb-${k}) / <alpha-value>)`;
const flat = Object.keys(tokens.colors).filter(k => !/^(green|red)-\d+$/.test(k));
const scale = (p: string) => Object.fromEntries(Object.keys(tokens.colors).filter(k => k.startsWith(`${p}-`)).map(k => [k.slice(p.length + 1), c(k)]));

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(flat.map(k => [k, c(k)])),
        // 全站盈虧的綠紅（深度合併在 Tailwind 預設色階上，text-green-400 這類舊寫法也會用到同一組）
        green: scale('green'),
        red: scale('red'),
      },
      fontSize: Object.fromEntries(Object.keys(tokens.fontSizes).map(k => [k, `var(--${k})`])),
      borderRadius: Object.fromEntries(Object.keys(tokens.radius).map(k => [k, `var(--radius-${k === 'DEFAULT' ? 'base' : k})`])),
      fontFamily: {
        mono: ['ui-monospace', 'SF Mono', 'JetBrains Mono', 'Menlo', 'monospace'],
      },
      screens: { xs: '360px' },
    },
  },
  plugins: [],
};

export default config;
