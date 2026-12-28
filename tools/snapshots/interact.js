// 用假資料點過互動：儲存、刪除確認、篩選、推播、登出、舊網址。需要本機 mock（mock-server.js）與 dev server。
const { chromium } = require('playwright-core');
const BASE = process.argv[2] || 'http://localhost:3102';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FIXED = '2026-12-28T14:00:00Z';
const res = [];
const ok = (name, cond, extra = '') => { res.push([cond ? 'PASS' : 'FAIL', name, extra]); };
(async () => {
  const b = await chromium.launch({ executablePath: CHROME });
  const ctx = await b.newContext({ viewport: { width: 390, height: 1700 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei', serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    const exp = Math.floor(Date.parse('2026-12-28T14:00:00Z') / 1000) + 36000;
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'demo.token.value', refresh_token: 'demo', token_type: 'bearer', expires_in: 36000, expires_at: exp, user: { id: 'u-demo', aud: 'authenticated', email: 'demo@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } }));
    if (!localStorage.getItem('crypto-trader-v2')) localStorage.setItem('crypto-trader-v2', JSON.stringify({ state: { coins: ['BTCUSDT', 'ETHUSDT'].map(s => ({ symbol: s, displayName: s.replace('USDT', ''), baseAsset: s.replace('USDT', ''), quoteAsset: 'USDT', timeframes: ['4h', '1h'], lastAnalyzed: 0, signals: [], isLoading: false })), allSignals: [], trades: [], webhookSecret: 'demo-secret-not-real', userId: 'u-demo', lastResetAt: 0 }, version: 0 }));
  });
  await ctx.route('**/fapi.binance.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' }));
  await ctx.route('**/api/analyze**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
  const p = await ctx.newPage();
  const dialogs = [];
  let dialogAnswer = true;
  p.on('dialog', async d => { dialogs.push(d.message().slice(0, 40)); if (dialogAnswer) await d.accept(); else await d.dismiss(); });
  const store = () => p.evaluate(() => JSON.parse(localStorage.getItem('crypto-trader-v2') || '{}').state || {});

  // 1. 舊網址轉到總覽
  await p.goto(BASE + '/portfolio', { waitUntil: 'load' }); await p.waitForTimeout(4000);
  ok('舊網址 /portfolio 轉到 /', new URL(p.url()).pathname === '/', p.url());
  ok('總覽第一句是數字寫成的白話標題', /今天(賺|虧|沒有損益)/.test(await p.locator('h1').first().innerText()), await p.locator('h1').first().innerText());
  ok('頁首有「交易日報」與紙上虛線標', (await p.locator('body').innerText()).includes('交易日報') && (await p.locator('body').innerText()).includes('紙上交易，不是真錢'));
  ok('沒有底部選單（只有頂端 5 個分頁）', (await p.locator('nav').count()) === 1 && (await p.locator('nav a').count()) === 5);

  // 2. 展開一筆持倉
  await p.getByText('做空 TAO，12/26 進場，還沒平倉。').first().click(); await p.waitForTimeout(400);
  const body1 = await p.locator('body').innerText();
  ok('展開持倉：看得到進場理由、價位線、數值', body1.includes('為什麼進場') && body1.includes('止損') && body1.includes('進場價'));

  // 3. 交易分頁：紙上篩選
  await p.getByRole('link', { name: '交易' }).click(); await p.waitForTimeout(3000);
  const before = (await p.locator('body').innerText()).match(/紙上單\s*(\d+) 筆/)?.[1];
  await p.getByRole('tab', { name: 'BR' }).click(); await p.getByRole('tab', { name: '做空' }).click(); await p.getByRole('tab', { name: '已平倉' }).click(); await p.waitForTimeout(500);
  const after = (await p.locator('body').innerText()).match(/紙上單\s*(\d+) 筆/)?.[1];
  ok('篩選策略／多空／狀態後筆數改變', before && after && Number(after) < Number(before), `${before} → ${after}`);
  await p.getByRole('tab', { name: '測試網' }).click(); await p.waitForTimeout(2500);
  ok('切到測試網顯示「測試網，不是真錢」', (await p.locator('body').innerText()).includes('測試網，不是真錢'));

  // 4. 設定：儲存、風險比例、刪除確認
  await p.goto(BASE + '/settings', { waitUntil: 'load' }); await p.waitForTimeout(4000);
  await p.getByText('展開', { exact: true }).first().click(); await p.waitForTimeout(500);
  const input = p.locator('input').first();
  await input.fill('new-secret-for-test');
  await p.getByRole('button', { name: '存', exact: true }).click(); await p.waitForTimeout(500);
  ok('設定：Webhook 密鑰按「存」後寫進本機', (await store()).webhookSecret === 'new-secret-for-test', String((await store()).webhookSecret));
  await p.getByRole('button', { name: '2%', exact: true }).click(); await p.waitForTimeout(300);
  ok('設定：每筆風險比例改 2%', (await store()).settings?.riskPctPerTrade === 2, JSON.stringify((await store()).settings?.riskPctPerTrade));
  const n0 = (await store()).coins.length;
  dialogAnswer = false;
  await p.getByRole('button', { name: '移除' }).first().click(); await p.waitForTimeout(400);
  ok('刪除確認：按取消 → 幣種還在', (await store()).coins.length === n0 && dialogs.some(d => d.includes('確定移除')), `${n0} → ${(await store()).coins.length}`);
  dialogAnswer = true;
  await p.getByRole('button', { name: '移除' }).first().click(); await p.waitForTimeout(600);
  ok('刪除確認：按確定 → 幣種被移除', (await store()).coins.length === n0 - 1, `${n0} → ${(await store()).coins.length}`);

  // 5. 推播按鈕
  const pushBtn = p.getByRole('button', { name: '啟用手機推播' });
  const pushVisible = await pushBtn.count();
  if (pushVisible) { await pushBtn.first().click(); await p.waitForTimeout(1200); }
  const pushText = (await p.locator('#push').innerText()).replace(/\s+/g, ' ').slice(0, 120);
  ok('推播：按「啟用手機推播」不會壞掉，並顯示狀態', pushVisible === 1 && pushText.length > 0, pushText);

  // 6. 更多 → 各入口都找得到；登出
  await p.goto(BASE + '/more', { waitUntil: 'load' }); await p.waitForTimeout(3500);
  const more = await p.locator('body').innerText();
  for (const k of ['測試網帳戶', '系統健康', '全自動上線', '績效體檢', '市場新聞', '辦公室', '舊首頁', '舊策略信號', '舊策略交易紀錄', '設定']) ok(`更多裡找得到「${k}」`, more.includes(k));
  await p.getByRole('button', { name: '登出' }).click(); await p.waitForTimeout(3000);
  ok('登出後回到登入頁', new URL(p.url()).pathname === '/login', p.url());

  console.log(res.map(r => `${r[0]}  ${r[1]}${r[2] ? '  ← ' + r[2] : ''}`).join('\n'));
  console.log(`\n共 ${res.length} 項，失敗 ${res.filter(r => r[0] === 'FAIL').length} 項；跳出的確認視窗：${JSON.stringify(dialogs)}`);
  await b.close();
})();
