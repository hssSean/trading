// 每頁在 390 與 1280 寬檢查：橫向溢出、文字小於 13px、按鈕矮於 44px。用本機 mock，不連線上。
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
const BASE = process.argv[2] || 'http://localhost:3102';
const SCHEME = process.argv[3] || 'light';
const PAGES = JSON.parse(fs.readFileSync(path.join(__dirname, 'pages.json'), 'utf8')).filter(p => !p.actions);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
(async () => {
  const b = await chromium.launch({ executablePath: CHROME });
  const out = [];
  for (const W of [390, 1280]) {
    for (const pg of PAGES) {
      if (pg.id === 'not-found' || pg.id === 'error-page') continue;
      const ctx = await b.newContext({ viewport: { width: W, height: 1700 }, colorScheme: SCHEME, locale: 'zh-TW', timezoneId: 'Asia/Taipei', serviceWorkers: 'block' });
      await ctx.addInitScript(({ auth, seed }) => {
        if (auth) { const exp = Math.floor(Date.now() / 1000) + 36000; localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'demo.token.value', refresh_token: 'demo', token_type: 'bearer', expires_in: 36000, expires_at: exp, user: { id: 'u-demo', aud: 'authenticated', email: 'demo@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } })); }
        if (seed) localStorage.setItem('crypto-trader-v2', JSON.stringify({ state: { coins: ['BTCUSDT', 'ETHUSDT'].map(s => ({ symbol: s, displayName: s.replace('USDT', ''), baseAsset: s.replace('USDT', ''), quoteAsset: 'USDT', timeframes: ['4h', '1h'], lastAnalyzed: 0, signals: [], isLoading: false })), allSignals: [], trades: [], webhookSecret: 'demo-secret-not-real', userId: 'u-demo', lastResetAt: 0 }, version: 0 }));
      }, { auth: pg.auth, seed: !!pg.seed });
      await ctx.route('**/fapi.binance.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' }));
      await ctx.route('**/api/analyze**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
      const p = await ctx.newPage();
      try {
        await p.goto(BASE + pg.url, { waitUntil: 'load', timeout: 60000 });
        await p.waitForTimeout(5000);
        const r = await p.evaluate(() => {
          const vw = window.innerWidth;
          const over = [], small = new Map(), short = [];
          for (const el of Array.from(document.querySelectorAll('body *'))) {
            const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const rc = el.getBoundingClientRect();
            if (rc.width === 0 || rc.height === 0) continue;
            // 在可橫向捲動的容器裡的不算溢出
            if (rc.right > vw + 1 && !el.closest('.overflow-x-auto') && !el.closest('svg')) over.push((el.tagName + '.' + (el.className?.toString?.().slice(0, 40) || '')) + ' right=' + Math.round(rc.right));
            const own = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
            if (own && parseFloat(cs.fontSize) < 12.99 && !el.closest('canvas') && !el.closest('[data-pixel]')) { const k = Math.round(parseFloat(cs.fontSize) * 10) / 10 + 'px ' + (el.textContent || '').trim().slice(0, 18); small.set(k, (small.get(k) || 0) + 1); }
            if ((el.tagName === 'BUTTON' || (el.tagName === 'A' && el.getAttribute('role') === 'tab')) && rc.height < 43.5 && rc.height > 0) short.push((el.textContent || '').trim().slice(0, 14) + ' h=' + Math.round(rc.height));
          }
          // 對比：文字色對最近一個不透明的背景色（大字／粗字 3:1，其餘 4.5:1）
          const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
          const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
          const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0.95) return c; } return [255, 255, 255, 1]; };
          const low = [];
          for (const el of Array.from(document.querySelectorAll('body *'))) {
            const own = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()); if (!own) continue;
            const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
            const rc = el.getBoundingClientRect(); if (rc.width === 0 || el.closest('[data-pixel]')) continue;
            const fg = parse(cs.color); if (!fg) continue; const bg = bgOf(el);
            const a = fg[3]; const mix = [0, 1, 2].map(i => fg[i] * a + bg[i] * (1 - a));
            const L1 = lum(mix), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            const big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && parseInt(cs.fontWeight) >= 700);
            if (ratio < (big ? 3 : 4.5)) low.push(`${(el.textContent || '').trim().slice(0, 12)} ${ratio.toFixed(1)}`);
          }
          return { low: low.slice(0, 6), nlow: low.length, sw: document.documentElement.scrollWidth, vw, over: over.slice(0, 4), small: Array.from(small.entries()).slice(0, 6), short: short.slice(0, 6) };
        });
        out.push({ W, id: pg.id, sw: r.sw, vw: r.vw, over: r.over, small: r.small, short: r.short, low: r.low, nlow: r.nlow });
      } catch (e) { out.push({ W, id: pg.id, error: String(e).slice(0, 80) }); }
      await ctx.close();
    }
  }
  for (const o of out) {
    if (o.error) { console.log(`${o.W} ${o.id}: ERROR ${o.error}`); continue; }
    const bad = o.sw > o.vw + 1 || o.over.length || o.small.length || o.short.length || o.nlow;
    console.log(`${bad ? '✗' : '✓'} ${o.W} ${o.id}: scrollWidth ${o.sw}/${o.vw}${o.over.length ? ' 溢出:' + o.over.join(' | ') : ''}${o.small.length ? ' 小字:' + o.small.map(s => s.join('=')).join(' | ') : ''}${o.short.length ? ' 矮按鈕:' + o.short.join(' | ') : ''}${o.nlow ? ` 對比不足(${o.nlow}):` + o.low.join(' | ') : ''}`);
  }
  await b.close();
})();
