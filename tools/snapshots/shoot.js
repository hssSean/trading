// 每個畫面在 390px 寬截圖，長頁以 1700px 高分段。全部走本機 mock（tools/snapshots/mock-server.js），不連線上、不登入真帳號。
// 用法（需要 playwright-core；用 NODE_PATH 指向有安裝的資料夾）：
//   node shoot.js <baseUrl> <輸出資料夾> [頁面id,頁面id...]
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:3102';
const OUT = process.argv[3] || 'shots';
const ONLY = (process.argv[4] || '').split(',').filter(Boolean);
const PAGES = JSON.parse(fs.readFileSync(path.join(__dirname, 'pages.json'), 'utf8'));
const FIXED = '2026-12-28T14:00:00Z';
const W = Number(process.argv[5] || 390);
const SEG = 1700;
const SCHEME = process.argv[6] || 'light';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const seedStore = {
  state: {
    coins: ['BTCUSDT', 'ETHUSDT'].map(s => ({ symbol: s, displayName: s.replace('USDT', ''), baseAsset: s.replace('USDT', ''), quoteAsset: 'USDT', timeframes: ['4h', '1h'], lastAnalyzed: 0, signals: [], isLoading: false })),
    settings: undefined, allSignals: [], webhookSecret: 'demo-secret-not-real', userId: 'u-demo', lastResetAt: 0,
    trades: [
      { id: 't1', signalId: 's1', symbol: 'BTCUSDT', direction: 'LONG', timeframe: '4h', strength: 'STRONG', score: 18, entry: 88000, stopLoss: 86000, tp1: 90000, tp2: 93000, reasons: ['示範資料'], openedAt: Date.parse(FIXED) - 86400000, filledAt: Date.parse(FIXED) - 80000000, status: 'active', statusConfirmed: true, executedOnExchange: false },
      { id: 't2', signalId: 's2', symbol: 'ETHUSDT', direction: 'SHORT', timeframe: '1h', strength: 'MEDIUM', score: 12, entry: 3000, stopLoss: 3100, tp1: 2900, tp2: 2800, reasons: ['示範資料'], openedAt: Date.parse(FIXED) - 5 * 86400000, closedAt: Date.parse(FIXED) - 4 * 86400000, result: 'WIN_TP1', exitPrice: 2900, pnlPercent: 3.3, statusConfirmed: true },
    ],
  }, version: 0,
};
delete seedStore.state.settings;

function klines(interval, limit) {
  const step = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 }[interval] || 36e5;
  const end = Math.floor(Date.parse(FIXED) / step) * step; const out = [];
  for (let i = limit - 1; i >= 0; i--) {
    const t = end - i * step, k = limit - i; const c = 88000 + 1500 * Math.sin(k / 9) + 40 * k % 300; const o = c - 120 * Math.cos(k / 3);
    out.push([t, String(o), String(Math.max(o, c) + 150), String(Math.min(o, c) - 150), String(c), '1200', t + step - 1, '105000000', 900, '600', '52000000', '0']);
  }
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: CHROME });
  const log = [];
  for (const pg of PAGES) {
    if (ONLY.length && !ONLY.includes(pg.id)) continue;
    const ctx = await b.newContext({ viewport: { width: W, height: SEG }, deviceScaleFactor: 1, colorScheme: SCHEME, locale: 'zh-TW', timezoneId: 'Asia/Taipei', serviceWorkers: 'block' });
    await ctx.addInitScript(({ auth, seed, store }) => {
      try {
        if (auth) {
          const exp = Math.floor(Date.parse('2026-12-28T14:00:00Z') / 1000) + 36000;
          localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'demo.token.value', refresh_token: 'demo', token_type: 'bearer', expires_in: 36000, expires_at: exp, user: { id: 'u-demo', aud: 'authenticated', email: 'demo@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } }));
        }
        if (seed) localStorage.setItem('crypto-trader-v2', JSON.stringify(store));
      } catch (e) { /* ignore */ }
    }, { auth: pg.auth, seed: !!pg.seed, store: seedStore });
    await ctx.route('**/fapi.binance.com/**', r => {
      const u = new URL(r.request().url()); const p = u.pathname;
      const json = b => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      if (p.endsWith('/ticker/price')) return json([{ symbol: 'TAOUSDT', price: '177.43' }, { symbol: 'XMRUSDT', price: '387.33' }, { symbol: 'ZECUSDT', price: '796.76' }, { symbol: 'BTCUSDT', price: '88500.0' }, { symbol: 'ETHUSDT', price: '2950.0' }]);
      if (p.endsWith('/ticker/24hr')) return json(u.searchParams.get('symbol') ? { symbol: u.searchParams.get('symbol'), lastPrice: '88500', priceChange: '500', priceChangePercent: '0.57', quoteVolume: '1e9' } : []);
      if (p.endsWith('/klines')) return json(klines(u.searchParams.get('interval') || '1h', Math.min(1500, Number(u.searchParams.get('limit') || 500))));
      return json({});
    });
    await ctx.route('**/api/analyze**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await ctx.route('**/api/trade-status**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    const p = await ctx.newPage();
    await p.clock.install({ time: new Date(FIXED) });
    await p.clock.resume();
    const errs = [];
    p.on('pageerror', e => errs.push(String(e.message).slice(0, 120)));
    try {
      await p.goto(BASE + pg.url, { waitUntil: 'load', timeout: 90000 });
      await p.waitForTimeout(6000);
      for (const a of pg.actions || []) {
        try {
          const loc = a.partial ? p.getByText(a.click).nth(a.nth || 0) : p.getByText(a.click, { exact: true }).nth(a.nth || 0);
          await loc.scrollIntoViewIfNeeded({ timeout: 8000 });
          await loc.click({ timeout: 8000 });
          await p.waitForTimeout(500);
        } catch (e) { errs.push('action失敗:' + a.click); }
      }
      await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
      await p.waitForTimeout(400);
      // 有些頁面（設定、舊策略）用內部捲動容器：找出可捲範圍最大的元素，改捲它
      const info = await p.evaluate(() => {
        let best = null, bestRange = 0;
        for (const el of Array.from(document.querySelectorAll('*'))) {
          const cs = getComputedStyle(el);
          if (!/(auto|scroll)/.test(cs.overflowY)) continue;
          const range = el.scrollHeight - el.clientHeight;
          if (range > bestRange) { best = el; bestRange = range; }
        }
        if (best && bestRange > 100) { best.setAttribute('data-snap-scroll', '1'); return { mode: 'el', h: best.scrollHeight, step: best.clientHeight }; }
        const h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
        return { mode: 'window', h, step: window.innerHeight };
      });
      const h = info.h;
      const n = info.mode === 'el' ? Math.ceil(h / info.step) : (h <= SEG + 100 ? 1 : Math.ceil(h / SEG));
      const files = [];
      for (let i = 0; i < n; i++) {
        if (info.mode === 'el') await p.evaluate(y => { document.querySelector('[data-snap-scroll]').scrollTo(0, y); }, Math.min(i * info.step, Math.max(0, h - info.step)));
        else await p.evaluate(y => window.scrollTo(0, y), Math.min(i * SEG, Math.max(0, h - SEG)));
        await p.waitForTimeout(250);
        const f = path.join(OUT, `${pg.id}-${W}-${SCHEME}-${i + 1}of${n}.png`);
        await p.screenshot({ path: f });
        files.push(path.basename(f));
      }
      log.push({ id: pg.id, url: pg.url, finalUrl: new URL(p.url()).pathname, height: h, files, errs });
    } catch (e) {
      log.push({ id: pg.id, url: pg.url, error: String(e.message).slice(0, 160) });
    }
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, '_log.json'), JSON.stringify(log, null, 1));
  console.log(log.map(l => `${l.id}: ${l.error ? 'ERR ' + l.error : `${l.height}px → ${l.finalUrl} ${l.files.length}張 ${l.errs.length ? 'pageerror:' + l.errs[0] : ''}`}`).join('\n'));
  await b.close();
})();
