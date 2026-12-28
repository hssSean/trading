// 圖表（canvas／SVG）用的顏色：從 tokens.css 的 CSS 變數讀目前的淺色或深色，換系統模式時重畫。
const rgbHex = (v: string): string => {
  const n = v.trim().split(/\s+/).map(Number);
  return n.length === 3 && n.every(Number.isFinite) ? '#' + n.map(x => x.toString(16).padStart(2, '0')).join('') : '#888888';
};
const get = (name: string): string => rgbHex(getComputedStyle(document.documentElement).getPropertyValue(`--rgb-${name}`));
export const isDarkMode = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

export interface ChartColors {
  bg: string; text: string; textS: string; line: string; grid: string; up: string; down: string;
  ema20: string; ema50: string; ema200: string; long: string; short: string;
}
export function chartColors(): ChartColors {
  const dark = isDarkMode();
  return {
    bg: get('card'), text: get('t1'), textS: get('text-s'), line: get('hair'), grid: get('grid'), up: get('up'), down: get('down'),
    // 均線：兩種模式都要看得清楚
    ema20: dark ? '#5EEAD4' : '#0E7C7B', ema50: dark ? '#7DB2FF' : '#1D4ED8', ema200: dark ? '#C084FC' : '#7E22CE',
    long: dark ? '#7DB2FF' : '#1D4ED8', short: dark ? '#C084FC' : '#7E22CE',
  };
}
