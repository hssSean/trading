# CLAUDE.md — 專案指引

## 語言規定
**所有回覆一律使用繁體中文。**

---

## 編碼規定
**所有檔案皆使用 UTF-8 編碼，Claude 讀寫檔案時也一律使用 UTF-8。**
檔案寫入（如 `event_record.txt`、逐字稿、快取 JSON）必須明確指定 `encoding='utf-8'`，避免 Windows 預設編碼（CP950）導致閃退或亂碼。

---

## 專案概觀

加密貨幣永續合約自動交易系統（Crypto Trader）：Next.js 14 App Router PWA，部署於 Vercel（sin1）。跑研究端交付的 S3／S1 策略：EC2 上的 live-runner 在幣安 testnet 真下單（S3-A＋S3-B），Vercel 的 `/api/analyze`（外部 cron）跑三個模擬帳本與告警，App 顯示真倉、訊號與帳本。

- **資料庫**：Supabase PostgreSQL（`profiles`、`push_subscriptions`；`trades` 只剩舊策略的歷史紀錄，`/legacy` 唯讀顯示）
- **快取/狀態**：Upstash Redis（S3 真倉 `s3a-live:*`、模擬帳本與快照 `s3s1:*`、心跳、kill switch）
- **行情來源**：Binance Futures 公開 REST API（免金鑰）

### ⚠️ 2026-10-07 起交易策略已換成 S3／S1（舊的評分策略只剩出場管理）

研究端《策略部署總整理》（`docs/strategy-deploy-2026-10-06.md`，驗收用參考交易 `docs/s3-reference-trades.csv`、`docs/s1-reference-trades.csv`）：

| | 做什麼 | 跑在哪 | 紀錄 |
|---|---|---|---|
| **S3-A＋S3-B 真倉** | 日線唐奇安突破＋分數 = 2。A 每筆 4%；B 每筆 3%＋1R 加碼；各自風險加總 ≤ 20%。**同一個 testnet 帳戶、同幣合併成一個部位、內部分帳**（2026-10-07 使用者決定，設計 `docs/superpowers/specs/2026-10-07-s3b-live-shared-account-design.md`） | live-runner（testnet 真下單），UTC 00:00:30～02:00 進場 | Redis `s3a-live:*`（pos／done／meta／signals；meta 裡 A 無前綴、B 前綴 `b.`） |
| S3-A／S3-B／S1 模擬帳本 | 三個 100 USDT 的帳本，S3-B 有 1R 加碼、S1 是 12H Keltner | Vercel `/api/analyze`（prep 00:05、S3 01:05、S1 每個 12H 收盤 +1h05） | Redis `s3s1:*`（meta／<帳戶>:open／done／signals／prep:<日>） |

- **規則只有一份：`src/lib/s3s1/rules.ts`**（帳本 `engine.ts`、真倉 `src/engine/s3aLive.ts` 都用它）。改規則前先跑 `npm run s3s1-acceptance`（S3 35 筆、S1 15 筆、廣度 50 天，誤差 1e-6，必須全過）。
- **舊 v2.1 評分策略 2026-10-12 已整個移除**（掃描、DB 模擬監控、live-runner 逐筆管理、回測與稽核腳本、`/funnel`／`/attribution` 診斷頁；移除前確認持倉、掛單、未平倉紀錄全為 0）。最後的完整程式在 git tag **`legacy-v2.1-final`**，找回單一檔案：`git checkout legacy-v2.1-final -- <路徑>`。`/legacy` 三頁與 `/analysis` 保留唯讀。S3-A 遇到交易所上已有該幣持倉或掛單（例如手動單）就不進場。
- 真倉開關：live-runner 的 shell 設 `S3A_DRY_RUN=1` = 只印不下單（A、B 一起）；kill switch 也會擋新倉。試跑：`ENV_FILE=env.txt npm run s3a-dryrun [-- --at-open | --day=YYYY-MM-DD]`（讀線上狀態、不下單、不寫 Redis；`--day` 用 7 天內某天的訊號快照走一次進場）。
- 真倉分帳的要點（`src/engine/s3aLive.ts`）：交易所上一個部位、一張止損（數量變了就先掛新再撤舊）、一張止盈（A、B 各 1/3）、一張 B 加碼 STOP_MARKET BUY（非 reduceOnly）。部位數量變了**只有「不見的條件單」能解釋時才當成成交**（`checkPosition`）；條件單不見但部位沒變要連續兩輪才當成被拒絕（避免觸發後市價單還在路上就重複下單）。出場依成交紀錄分帳（`splitResult`）。
- **紙上登記（策略 A、影片 A/B/C）與 F1 前向追蹤已於 2026-10-07 停用並刪除程式碼**；Redis 的 `paper:*`、`f1p:*` 舊資料保留未刪。
- **App 2026-10-07 起以 S3 為主**（設計 `docs/superpowers/specs/2026-10-07-s3-app-redesign-design.md`）：首頁＝S3-A 真倉總覽、`/signals`＝S3／S1 訊號（含被擋掉的）、`/ledgers`＝三個帳本、`/trades`＝S3-A 真倉紀錄。資料走唯讀 API `/api/s3/{overview,signals,ledgers,trades}`（回應型別 `src/lib/s3s1/apiTypes.ts`，畫面計算 `src/lib/s3s1/view.ts`，統計 `src/lib/s3s1/stats.ts`）。舊策略的首頁／信號／紀錄搬到 `/legacy`、`/legacy/signals`、`/legacy/trades`，設定也收進設定頁最下方「舊策略（已停用）」；`/strategies` 轉址到 `/ledgers`。live-runner 每小時把 testnet 錢包權益與模式寫進 `s3a-live:meta`（`wallet`／`walletAt`／`mode`）。月報（文件 §7）：`ENV_FILE=env.txt npm run s3s1-report [-- YYYY-MM]` 寫到 `reports/`（不進版控）。手動補跑帳本：`npm run s3s1-run`。
- **每日前向對帳**（2026-10-12）：研究端 `C:\trading_stratage\s3_xcheck.py` 用研究端自己的函數重算最近 7 天的 S3（廣度、BTC 條件、D 與 X 兩天的幣池前 100、突破候選、分數、資金費）與 S1 候選（12H Keltner 突破、止損），跟 `s3s1:prep:<X>`／`s3s1:signals` 比對，結果寫 Redis `s3s1:xcheck`。使用者電腦的工作排程器「S3 每日對帳」每天 09:30 跑（錯過會在開機後補）。route.ts 每天約 UTC 02:00 讀結果，有不一致或超過 3 天沒跑就推播（`src/lib/s3s1/xcheckAlert.ts`）。改 `rules.ts` 後若這支開始報不一致，先確認研究端是否同步改了。
- **2026-10-12 S1 空幣池事故**：prep 在 UTC 00:05 只有已收盤日線，`universeOn(raw, X)` 卻要求 X 那根存在 → 快照 `uni[X]` 永遠空的，S1 上線 5 天 10 個決策點 0 候選、完全無聲。驗收測試用完整歷史資料所以抓不到。已修（`6c5106b`），快照重建、S1 從追蹤起點重播（`scripts/s1-replay-2026-10-12.ts`，舊快照備份在 `reports/`）。**教訓：「線上當下」與「歷史回放」的資料可得性不同，驗收全過不代表線上對；每日對帳要比線上實際讀的那一份。**
- **2026-12-12 DS 帳本 0 筆事故**（同一型）：DS 每小時 03～15 分跑，進場價取決策時點那根 1H 的開盤，但 `deps.klines` 只回已收盤 K 線 → 12-01～12-11 共 229 個訊號 100% 被「缺進場那根 1H」跳過、`ds.lastT` 照樣前進。已改成只處理進場那根已收盤的時點（晚 1 小時入帳，`tests/dsTiming.test.ts`）。**新帳本上線後第一週要看 skip 原因分布，不是只看有沒有跑。**
- **策略晉級流程 pipeline**（2026-12-12，研究端 `C:\trading_stratage\pipeline\README.md`）：每週一跟「研究端新資料追蹤」一起跑：候選回測＋試驗登記 → 固定門檻（`gates.json`）→ 紙上 30 筆（BR 100）比回測 → 等使用者親手 approve → 監控降風險／暫停。S3-A／S1／BR／DS／SQ 帳本已納管（paper）。結果寫 Redis `pipeline:state`／`pipeline:notify`；`route.ts` 每小時推新通知、超過 9 天沒跑提醒（`src/lib/pipeline/alert.ts`），`npm run status` 印一行。**App 不下任何單。** S4+（BTC/ETH 4H Donchian）兩版 2026-12-12 被固定門檻淘汰（試驗次數校正沒過），所以沒有上帳本。
- **S1/BR 試跑的紙上成交**（2026-12-12）：`S1BR_DRY_RUN=1` 時不下單，但把會下的單記到 `s1br-dry:{pos,done,log}`（tickerPrice，不含點差），`npm run status` 印進出場價差與延遲。要 EC2 `git pull` 並重啟 live-runner 才生效。
- **靜默失效健康檢查**（2026-12-12，`src/lib/health/health.ts`）：看產出不看心跳——各帳本決策進度落後、訊號乾旱（回測候選率下 0 筆機率 < 0.1%）、技術原因跳過 > 30%、今天幣池大小、研究端排程。route.ts 每 3 小時算、新的 bad 推播；status 印。**新帳本要把節奏與候選率加進 `LEDGERS`**。`tests/onlineAvailability.test.ts` 模擬「只回已收盤 K 線」逐小時照排程跑全部帳本，再一次回放比對；**新策略的 job 要加進那支測試的 JOBS**（DS 與 S1 空幣池兩個舊 bug 放回去都會失敗）。
- **帳戶層級風控**（2026-12-12，`src/engine/portfolioGuard.ts`／`portfolioLive.ts`）：所有真倉開倉前看全帳戶總風險、同方向、相關性調整後風險、帳戶回撤。live-runner 的 `PORTFOLIO_MAX_RISK／_SIDE_RISK／_CORR_RISK／_DD／_RHO` 都沒設 = 影子模式（只記錄會擋、推播一次，不擋）；**主網必設**。
- **全自動流程護欄**（2026-12-12）：`config/guardrails.json` 只有人能改（測試檢查沒有程式寫它），總開關 `autopilot_enabled` 與 `auto_replace_enabled` 預設 false、資金 0。研究端 `pipeline/autopilot.py` 決定級別與資金寫 Redis `autopilot:alloc`；執行端每筆下單前必須過 `src/lib/autopilot/guard.ts`（自動上線策略的通用執行器**還沒寫**）。一個指令全停：`ENV_FILE=env.txt npm run autopilot-halt -- "原因"`（kill switch＋autopilot:halt，不平倉）。
- 轉實盤（主網）條件已預先登記：`C:\trading_stratage\docs\轉實盤條件_預先登記.md`（主網 500 USDT、只跑 S3-A；監控基準 +0.70R/筆，是套 20% 總風險上限後的數字，不是全部訊號的 +0.96R）。
- **BR 空頭反彈做空帳本**（2026-11-12，第四個模擬帳本 `s3s1:br:*`，工作 `br` 排在 S1 之後、同樣每 12H）：研究端 `bear_rally.py`「12H 前 50、BTC D−1 收盤 ≤ EMA50」那組（試驗登記表 2026-10-27，8 組裡唯一弱通過）。規則：12H 收盤 EMA20 < EMA50、收盤 < EMA200、RSI3 > 80 的第一根 → 下一根開盤做空，止損 收盤＋2×ATR14，12H 收盤 < EMA20 出場；資金費 > −0.05%；每筆 1%、上限 20 筆。規則在 `rules.ts`（`brSignalAt`／`simulateShort`），驗收 `docs/br-reference-trades.csv` 25 筆（`npm run s3s1-acceptance`）。**只記帳、不下單、沒有停用條件**：回測每筆只有 +0.02～+0.06R（勝率 72%），每邊多 0.05% 滑價就剩 +0.01R；2021／2023／2024 年是負的。起點 2026-10-30（回補 13 天，假說定案後的資料）。**少於 100 筆前不要下結論，也不要因為前幾筆好看就接真倉**。研究端的每日對帳 2026-11-12 起也比 BR 的訊號與止損。
- **2026-11-12 查過「五週 0 筆」**：不是故障。BTC 在日線 EMA50 下 1～2.3 ATR、廣度 8～15%，只做多的 S3 設計上就不開倉。同日試了 S3 分數 2 擴大幣池（前 30／50／100）：沒通過（新增交易訊號日 t < 1.5、2025–26 為負，每月只多 0.2～0.6 筆），不要再試。
- **2026-11-12 研究端一輪盤點**（細節在 `C:\trading_stratage\docs\試驗登記表.md`）：資金費套利（紙上過、但獲利來自沒有現貨可對沖的小幣，大幣近兩年年化 0～1%）、BTC 對沖突破、BR 加分數——都不採用。ICT／SMC／SNR 早已測過 1,800 多組（5 分鐘線，兩期皆正 1 組且等於 0；SNR 故事線修正前視錯誤後只剩 +0.01～+0.07R），**不要再重試**。研究端資料可用 `data_update.py` 延伸到 `data/ext/`（原凍結資料不動），`fresh_oos.py` 看新資料的樣本外結果：2026-09～10 S3 分數 2 有 11 筆、平均 −0.32R（9/22 一天 5 筆全止損）；S1 144 筆 +0.06R——樣本小，但記著。
- **消息面檢驗**（`event_study.py`）：6 個檢定只有「S3 × FOMC 事件窗」過線（事件內 −0.13／−0.20R vs 其餘 +0.50／+0.34R，但只有 30 筆、t=−2.15）；BTC 衝擊日（市場反應型斷路器）對 S3／S1／BR 都沒用。所以**只標記不擋單**：`rules.ts` 的 `FOMC_DAYS`／`nearFomc`，帳本 S3 訊號記 `ind.fomc`，首頁「今天」卡片會提示。**`FOMC_DAYS` 的 2027 日期是暫定日程，2027 年初要核對更新**。CPI／非農沒測（手上沒有可靠的歷史日曆）。
- **幣池只收加密貨幣合約**（2026-11-12）：幣安 2026 年上了 237 個股票／商品／外匯合約（`contractType = TRADIFI_PERPETUAL`）與數個指數合約。`src/api/binance.ts` `isCryptoPerp`：`PERPETUAL`＋USDT 計價＋`underlyingType` 是 `COIN`／`PREMARKET` 才算；研究端 `s3_xcheck.perp_symbols` 是同一個條件，**要改兩邊一起改**，否則廣度分母不同、對帳會報不一致。研究端延伸資料集用 `data/ext/skip_extra.json`（`data_update.py` 從 exchangeInfo 產生）。
- **絕對金額的硬閘**（2026-11-12，`s3aLive.ts` `S3aCtx.limits`）：live-runner 的環境變數 `S3_MAX_DAILY_LOSS_USDT`（近 24 小時帳戶淨損益 ≤ −這個數就不開新倉；讀不到流水就不開、下一輪再試）、`S3_MAX_NOTIONAL_USDT`（單一部位名目超過就不做）。testnet 沒設 = 不檢查；**主網必設**。
- **緊急全平**：`ENV_FILE=env.txt npm run flatten`（預覽）→ `-- --yes`（啟動 kill switch → 市價平掉整個帳戶的部位 → 撤所有掛單與條件單）→ 確認後 `-- --resume` 解除 kill switch。範圍是整個帳戶（含手動單）。順序刻意是先平倉再撤單（理由在 `src/engine/flatten.ts`）。還沒在有持倉時演練過。
- **研究端新資料追蹤**（2026-11-12）：`C:\trading_stratage\run_monthly.cmd`（`monthly_update.py`）把資料補到上個月底、三個策略規則原樣重跑、S3 分數 2 跟回測分布比（`s3_fresh_check.py`），摘要寫 Redis `s3s1:fresh`，`npm run status` 會印一行「研究端新資料」。已涵蓋的月份會跳過，多跑無害。**工作排程器還沒註冊**（Claude 的權限不允許建立排程，指令在 `docs/TODO.md`）。目前（到 2026-10）：S3 分數 2 有 11 筆 −0.36R、5 個進場日；若回測為真，這麼差的機率約 4～5%，若沒有優勢約 45%——**警訊但非定論，主網的決定要等新資料累積**。
- **CTREND 前向週帳本**（2026-11-13，第五個模擬帳本，**跑在 EC2 不是 Vercel**）：論文 CTREND（Fieberg 等 JFQA 2025，28 個技術指標的橫截面趨勢分數）研究端回測扣成本 +0.81%/週（t 1.83）沒達標但兩半都正，是唯一還活著的候選，改做前向驗證、不再調參。EC2 systemd timer 每週一 01:30 UTC 跑 `research/ctrend/ctrend_forward.py`（Python venv；`deploy/ctrend.{service,timer}`、`deploy/install-ctrend.sh`、`docs/EC2-ctrend.md`），寫 Redis `ctrend:meta`／`ctrend:weeks`／`ctrend:open`。**算法只有一份：`research/ctrend/ctrend_core.py`**（研究端 `ctrend.py` import 它；`C:\trading_stratage\ctrend_equiv.py` 驗收逐週誤差 0）。改核心後跑 `research/ctrend` 的 pytest 與 `ctrend_equiv.py`。App：帳本頁最下方卡片、`npm run status` 一行（> 8 天 ⚠）、route.ts 超過 9 天推播（`src/lib/ctrend/view.ts`）。更新只要 EC2 `git pull`（timer 下次自動用新程式），**不用重啟 live-runner**。起點 2026-10-26；**前 26 週不看結果**；52 週平均 > 0 且 t > 1.5 才考慮小額試行，≤ 0 結案，中間累積到 104 週。
- **BOS 移損影子**（2026-11-29，研究端 `bos_trail2.py`、試驗登記表 2026-11-29）：S1／BR 每個通過濾網、算出進場價的候選（不受持倉上限），同時用原規則與 BOS 移損（S1 4H、BR 1H；擺動 10、不設止盈、最長 60 天）模擬，寫 Redis `s3s1:bosx`，`/api/s3/ledgers` 回 `bosShadow` 摘要。只比較、不影響帳本、不下單。每輪最多更新 20 筆。算法 `src/lib/s3s1/bosTrail.ts`，對研究端 16 筆參考交易驗收（`tests/bosTrail.test.ts`，1e-6）。事先訂：S1、BR 各累積 ≥ 50 筆兩種都出場後，BOS 平均 R − 原規則 > 0 且配對 t > 1.5 才考慮換出場；≤ 0 就結案
- **S1＋BR testnet 真倉**（2026-12-01，`src/engine/s1brLive.ts`，設計 `docs/superpowers/specs/2026-12-01-s1br-live-design.md`）：live-runner **跟著模擬帳本下單**，不自己算訊號——帳本 `s3s1:{s1,br}:open` 出現新倉（3 小時內）就市價進場、掛止損（S1 另掛 1/3 止盈 E′＋0.75R，成交後保本），帳本出場就市價平倉。**與 S3 共用同一個 testnet 帳戶**（使用者決定）：該幣已有任何部位或掛單就不進場，S3 也會跳過 S1／BR 持有的幣；每筆風險 = 錢包 × 1%，各 20 筆／20%。`S1BR_ENABLED=1` 才跑、`S1BR_DRY_RUN=1` 只印。每 60 秒一次、帳本 5 分鐘讀一次。Redis `s1br-live:{pos,done,meta,log}`；`done` 有真倉 R 與進場價差 `slipBps`，`npm run status` 並排真倉 vs 帳本 R。目的是量執行落差，**不是**證明賺錢；BR「≥ 100 筆前不接主網」不變。
- **新聞**（2026-12-04 上線、2026-12-05 改版，設計 `docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md`）：看盤資訊，**不接策略、不擋單、不判讀、不推播**。Vercel `/api/analyze` 每 30 分鐘（帳本工作之後）抓 4 個中文加密媒體 RSS（動區動趨、區塊客、Odaily、深潮；後兩個是簡體，照原樣顯示；清單在 `src/lib/news/sources.ts`）寫 Redis `news:items`（保留 72 小時、每個來源最多 30 則；合併時丟掉來源已不在清單的舊項目）。RSS 連結只收 http(s)（`parse.ts` 丟掉 `javascript:`／`data:`）。App：首頁「今日要聞」（24 小時內最新 3 則）、`/news`（依來源篩選）。`npm run status` 有一行（抓取 > 2 小時 ⚠）。2026-12-04 版的 AI 判讀（雲端排程＋`/api/news/label`、`NEWS_LABEL_SECRET`）已移除；要找回在 commit `4d220e3`。
- **本機跑 vitest 要用 PowerShell（`C:	radding_app`）**：Git Bash 傳小寫 `c:/` 時 vitest 會載入兩份模組，所有測試報 `Cannot read properties of undefined (reading 'config')`（2026-12-01 實測）。
- **EC2 的 live-runner 更新／重啟／自動重啟**：`docs/EC2-live-runner.md`，systemd 設定在 `deploy/`（寫的時候沒登入過那台機器，使用者名稱與路徑要照實際改）。
- 首頁「今天」卡片有一行白話的市場狀態（`view.ts` `regimeNote`）：BTC 在 EMA50 之下時直接寫「空頭期不開新倉，這是設計不是故障」。
- **分數影子追蹤**（2026-10-12，`src/lib/s3s1/shadow.ts`）：S3 帳本工作每天把「通過所有濾網、算到分數」的候選（2 分的也收，當對照組）記進 Redis `s3s1:s3x`，用同一套 S3 規則（不加碼、不受持倉上限）模擬到出場。這是驗證分數門檻唯一的方法；`npm run status` 印「2 分 vs 被擋」的平均 R。每月約 2～4 筆，**少於 30 筆前不要拿它下結論**。
- 停用條件（文件 §8）程式會自己判、自己停開新倉（真倉 A、B 各自判）：S3-A 回撤 > 35% 或連虧 7；S3-B > 40% 或連虧 15；S1 > 60% 或近 50 筆勝率 < 45%。
- 誠實提醒：S3 的分數門檻是看過歷史資料後挑的（研究端自己也說新資料才驗得了），S1 標為實驗性。

- **新九本模擬帳**（2026-12-29，跟舊六本完全分開）：**內容不公開**——策略名稱、規則說明、每一單和成績都只在資料裡，**不要寫進這個 repo**（這個 repo 是公開的，前端 JS 也是誰都能下載）。每晚資料進私人 repo `hssSean/trading-paper-data` → 它的 GitHub Actions 打 `/api/books/ingest`（`src/lib/books/ghOidc.ts` 驗 GitHub 簽的短效證明，沒有任何密鑰）→ Redis `books:nine`（gzip）→ `/api/books` → `/ledgers`「新九本」與 `/ledgers/nine/<帳本>`。`/api/books` 只給本人看（見下一條）。格式 `src/lib/books/types.ts`、測試 `tests/books.test.ts`（用編的資料）。
- **App 只給本人用**（2026-12-29）：登入頁沒有註冊；所有 API 都要過 `src/lib/apiAuth.ts` 的 `requireOwner`／`checkOwner`（`src/lib/owner.ts` 認本人：`TRADING_USER_ID` → `SUPABASE_PROFILE_ID` → Redis `books:owner` → live-runner 心跳）。例外只有 `/api/build`（版本號）、`/api/books/ingest`（GitHub 證明）與排程的 `GET /api/analyze`（密鑰；回應不帶內容）。**新增 API 一定要擋**，`tests/ownerOnly.test.ts` 會掃全部 route。前端打自己的 API 用 `src/lib/appFetch.ts` 或 `useS3Api`。
- **登入檢查要 no-store**（2026-12-29）：Next 14 會快取 route 裡的 GET fetch，`force-dynamic` 也擋不住；`checkUserSession` 原本問 Supabase 的結果被照 token 快取，過期或登出的 token 會一直有效。已在 `apiAuth.ts` 修掉。

### ⚠️ 兩條執行路徑（搞錯這個會誤診很多問題）

| | Vercel `/api/analyze` | `scripts/live-runner.ts`（AWS EC2 常駐） |
|---|---|---|
| 跑在哪 | Vercel cron，5 分鐘一輪 | AWS EC2 上 `npm run live-runner`，15 秒一輪 |
| 做什麼 | S3／S1 模擬帳本、分數影子、live-runner 停止告警、對帳告警（2026-10-12 起舊策略掃描與 DB 模擬已移除） | **S3-A＋S3-B 真倉在幣安 testnet 下單**、管理、出場；心跳、kill switch、全帳戶殘留條件單清理（2026-10-12 起舊策略逐筆管理已移除） |
| 對誰生效 | `live_trading_enabled=false` 的使用者 | `live_trading_enabled=true` 的那一位 |
| 發哪些推播 | live-runner 停止／恢復、S3 對帳不一致 | S3 進場／止盈／加碼／移動止損／出場 |

2026-10-12 起 route.ts 不再監控任何持倉（舊策略的 DB 模擬已移除），所有真倉事件的推播都來自 live-runner。所以：

- **進出場推播收不到 = live-runner 那側的推播掛了**，不是推播機制壞掉。第一個要查的是 live-runner 的 shell 有沒有 VAPID 金鑰（2026-08-12 實測就是這個原因，已加啟動警告）。
- 🔴 **`env.txt` 不是 shell 腳本，絕對不要 `source`／`. ./env.txt`**。裡面混了筆記與指令（含 `npm run live-runner`），2026-10-12 被 source 時真的在本機啟動了 live-runner（因缺變數立刻退出，沒下單），還把金鑰印到終端。要載入一律用 `ENV_FILE=env.txt` ＋ `scripts/loadEnvFile.ts`。
- live-runner **不會載入 `.env`**（專案沒裝 dotenv），所有環境變數都得在啟動它的 shell 裡設好，清單見 `.env.local.example`。
- live-runner 是常駐腳本，**改完 code 要使用者到 EC2 `git pull` 並重啟才生效**（Vercel 那側 push 完自動部署）。
- live-runner 停止超過 10 分鐘，route.ts 會推播「⚠ live-runner 停止了」（`src/lib/liveRunnerAlert.ts`，2026-10-12）。沒有任何東西能接手：**S3 真倉的移動止損／加碼／進場在 runner 停止期間沒人做**（交易所上的硬止損仍在）。重啟要避開台灣 08:00～10:00（S3 進場窗口）。

## 常用指令

```bash
npm run dev          # 本機開發（localhost:3000）
npx tsc --noEmit     # 型別檢查（改完程式必跑）
npm test             # vitest 全套（= npx vitest run）
npx next build       # production build（push 前的最後檢查）
npm run live-runner  # 真倉常駐腳本（testnet，會真的下單）——只在 EC2 跑，本機不要開（會跟 EC2 搶同一個帳戶）
npm run s3s1-acceptance   # 改 rules.ts 前後必跑：S3 35 筆、S1 15 筆、廣度 50 天，誤差 1e-6
ENV_FILE=env.txt npm run s3a-dryrun [-- --at-open | --day=YYYY-MM-DD]   # S3 真倉試跑（讀線上狀態、不下單、不寫 Redis）
ENV_FILE=env.txt npm run s3s1-report [-- YYYY-MM]   # 月報（文件 §7），寫到 reports/
npm run s3s1-run     # 手動補跑帳本工作（prep → s3 → s1 → br）
ENV_FILE=env.txt npm run flatten [-- --yes | --resume]   # 緊急全平（不加參數只預覽）
```

### 診斷

**回答「現在到底怎麼了」之前先跑這個，不要靠猜或開一堆網頁。** 這個專案發生過多次
「靜默停擺好幾天才發現」（live-runner 整週沒監控持倉、S1 五天 0 候選），成因都是狀態
分散在 Vercel／Supabase／Upstash／幣安四個地方。

```bash
ENV_FILE=env.txt npm run status   # S3 真倉（模式、權益、今天的決策、持倉與交易所止損止盈單）、
                                  # 模擬帳本、分數影子、每日對帳、心跳、孤兒部位
```

它最後會印判語（✅／⚠／🔴，邏輯在 `src/lib/s3s1/statusCheck.ts`）。Redis 讀不到時照樣印
Supabase 心跳與交易所部位。舊策略只在還有未平倉時展開（`-- --legacy` 強制展開）。

另一道防線是研究端的**每日前向對帳**（`C:\trading_stratage\s3_xcheck.py`，見上方），
它回答 status 回答不了的問題：「線上算出來的東西跟研究端一不一樣」。

金鑰放 `.env.local`，或用 `ENV_FILE=env.txt` 指定別的檔案。載入器只印變數名不印值
（`scripts/loadEnvFile.ts`）。**`env.txt` 絕對不要 source**（見上方）。

## 部署流程

`git push origin main` → Vercel 自動部署（1-2 分鐘）。live-runner 要使用者到 EC2 `git pull` 並重啟。使用者已授權直接 push main；破壞性操作（force push、改歷史）仍須先確認。

## 關鍵檔案

| 檔案 | 職責 |
|---|---|
| `src/lib/s3s1/rules.ts` | S3／S1 規則（訊號、分數、幣池、廣度、出場模擬）——**唯一一份**，帳本與真倉都用它 |
| `src/lib/s3s1/engine.ts` | 三個模擬帳本（prep／s3／s1 工作）＋分數影子 `runS3Shadow` |
| `src/engine/s3aLive.ts` | S3-A＋S3-B 真倉：進場、分帳、止損／止盈／加碼條件單、出場結算 |
| `scripts/live-runner.ts` | EC2 常駐迴圈：心跳、kill switch、全帳戶殘留條件單清理、S3 真倉。檔頭註解是這支「現在實際做什麼」最準的來源 |
| `src/app/api/analyze/route.ts` | cron 入口（約 300 行）：live-runner 停止告警、S3／S1 帳本工作、對帳告警 |
| `src/app/api/s3/*` | App 用的唯讀 API（overview／signals／ledgers／trades） |
| `scripts/status.ts` | 診斷第一步（見上） |
| `src/engine/binanceClient.ts`、`precision.ts` | 幣安 API 與數量／價格取整 |
| `docs/strategy-deploy-2026-10-06.md` | 研究端交付的 S3／S1 部署規格 |
| `docs/LEGACY-v2.1-教訓.md` | 舊策略測過、沒用的東西與量測陷阱 |
| `docs/TODO.md` | 待辦與優先級（2026-11-12 重寫，只留 S3／S1／BR）。舊策略時期的在 `docs/TODO-legacy-v2.1.md`、`docs/TODO-archive.md` |

## 專案慣例

- **舊 v2.1 評分策略的調參史與實作教訓搬到 `docs/LEGACY-v2.1-教訓.md`**（2026-10-12）。要對 S3／S1 加濾網、調止損、看拒絕統計之前先讀——很多「看起來該改」的已驗證無效，量測陷阱（假的悲觀值、被灌水的 n、目標變近冒充發現）同樣適用。**不要再試「另一組技術指標」**（`docs/ANALYSIS-2026-09-27-修改還是換策略.md`）；新策略研究一律在研究端 `C:\trading_stratage` 做，並先登記到它的 `docs/試驗登記表.md`。
- **損益一律用 R 倍數**（損益 ÷ 1R 風險）與帳戶實際損益衡量，不用原始價格 %——ATR 止損的原始 % 會嚴重誤導（舊策略熔斷曾因此誤鎖整天）。
- **倉位的絕對金額要另外把關**：名目 = 風險金額 ÷ 止損距離，止損距離趨近 0 時名目會爆炸，而每一道 R／百分比上限都不會有反應。
- **數量取整不能留灰塵**：`Math.floor(qty / step)` 會被浮點誤差削掉一整格（`16.24 / 0.01 = 1623.9999…`），少平一格 = 部位永遠不歸零、下游全錯（2026-09-08 舊策略實測）。一律走 `precision.ts`／`engine.ts` 的 `floorStep`（帶 1e-9 容差），**任何新的「算數量」路徑都要記得**。
- **條件單「觸發」不等於「成交」**：幣安條件單觸發後可能被拒絕（`algoStatus=REJECTED`，例：`Reduce only reject`、testnet 流動性薄的 PERCENT_PRICE），被拒絕的單會從 openAlgoOrders 消失。**「不見了」要當成「可能被拒絕」**，不能當成「已成交」——S3 的 `checkPosition` 就是照這條設計的（部位數量變了才算成交，條件單不見但部位沒變連兩輪才算被拒絕）。
- **「部位變小」不等於「止盈發生」**：手動平倉（這個帳戶會用手機 App 直接下單）、ADL、部分強平、取整灰塵都會讓部位變小。
- **「線上當下」與「歷史回放」的資料可得性不同**（2026-10-12 S1 空幣池事故）：驗收用完整歷史資料全過，不代表線上 00:05 那一刻拿得到同樣的東西。新規則要用「線上實際讀的那一份」驗。
- **Supabase 缺欄位**：insert 對 `42703`/`PGRST204` 有兩段式 fallback；新增欄位時要同步更新 fallback 剝除清單並提醒使用者跑 `ALTER TABLE`。
- **Redis 指令數要省**：批次讀寫（hash/hgetall、單次 lpush 多值），避免迴圈內逐鍵操作；Upstash 免費額度有限（2026-08-23 真的燒完過）。
- **CPU 要省**：外部 cron 每 60 秒打一次（`scan-run-lock` TTL 240 秒節流），只能砍每次呼叫的計算量。
- 改完程式：`npx tsc --noEmit` → `npx vitest run` → 有 UI 變更盡量預覽驗證 → `npx next build` → commit（訊息附 Co-Authored-By）→ push。
- 本機預覽的登入需真實 Supabase session，placeholder 環境會卡在載入 spinner；純函數改用 node 單元測試驗證。

## 工具規定

### 🔴 本專案的強制觸發（不是建議，是規定）

下面每一條都對應**這個專案真的踩過的坑**。純目錄式的工具清單（見文末）不會讓
工具被用到，只有綁定具體情境才會。

| 情境 | 必用 | 為什麼 |
|---|---|---|
| 使用者說「壞了／怪怪的／沒反應」 | `npm run status` **先跑**，再談修法 | 這個專案發生過多次「靜默停擺一週」。2026-09-04 那次 `status` 一跑就看到孤兒部位，省掉整輪猜測 |
| 任何 bug／非預期行為 | `superpowers:systematic-debugging` | 2026-08 有兩次「憑猜測改兩輪都沒中」，第三輪才實測。先量測再修是硬規定 |
| 要說「修好了」之前 | `npx tsc --noEmit` → `npx vitest run` → `npx next build` 三個都跑 | 這輪修 UNI 孤兒時，第一版修正**引入了更糟的 bug**（撤掉真倉的保護單），是測試擋下來的 |
| 要新增功能／重構／「要不要重做」 | `superpowers:brainstorming` | 2026-09-03「策略要不要重建」那次我直接跳到數據分析，跳過了發散階段 |
| 動任何策略參數之前 | 讀 `docs/ANALYSIS-*` 最新那份 | 四個層面都測過了，很多「看起來該改」的已驗證無效 |
| 宣稱某個統計結論 | 先看**樣本量、顯著性、涵蓋率**三個 | 這一個月抓到七個量測錯誤，每個在被抓到前都長得像結論 |
| 要理解跨檔呼叫關係 | `/graphify .` 或 `claude-mem:smart-explore` | `s3aLive.ts`、`engine.ts` 各數百行、跨檔呼叫多，整檔讀既慢又容易漏 |
| 查「這個之前做過嗎」 | `claude-mem:mem-search` | 避免重跑已經做過的分析 |
| 抓外部網頁／API 文件 | `WebFetch`／`WebSearch` | firecrawl MCP 已於 2026-09-05 從 `.mcp.json` 移除（無 key，呼叫一律回 `Unauthorized: Invalid token`）。要復用：`.mcp.json` 加回 `firecrawl` server + 設 user 環境變數 `FIRECRAWL_API_KEY` |

### ⚠ 外掛設定的坑（2026-09-05 全數修復，記錄供日後參考）

- **RTK 一度被誤判成「完全沒生效」，其實一直在運作。** 當時 `rtk init --show`
  回報 `[--] Hook: not found`，每次 Bash 呼叫也都印 `/!\ No hook installed`，
  看起來像 hook 沒裝。實測 `rtk gain` 才發現：2512 筆指令、省下 10.1M token
  （96%），hook 從頭到尾都在跑。
  真正壞掉的是 **rtk 的自我偵測**——它拿 `rtk hook claude` 做字面字串比對，而
  `settings.json` 當時寫的是絕對路徑 `"C:\...\rtk.exe" hook claude`，比對不中。
  代價不是零：那行警告**被塞進每一次 Bash 輸出**，本身就在燒 token。
  修法是把 hook 指令改成裸 `rtk hook claude`（三份 rtk 二進位檔 hash 相同，
  PATH 解析到哪一份都一樣）。
  ⚠️ **不要直接跑 `rtk init -g --auto-patch`**：rtk 認不得那筆絕對路徑 hook，
  auto-patch 可能是「再追加一筆」而非取代，變成每次 Bash 跑兩次 rewrite。
- **caveman statusline**：已設定。`settings.json` 的 `statusLine` 指向
  `~/.claude/plugins/cache/caveman/caveman/<版本雜湊>/src/hooks/caveman-statusline.ps1`。
  那段**版本雜湊會隨外掛更新改變**，狀態列變空白時先去該目錄看新的雜湊。
- **教訓**：「工具沒生效」這種判斷要拿工具自己的用量統計去證實，不要只信它的
  自我檢查——這次自我檢查說沒裝，用量統計說省了 10.1M。

---

## 已安裝的外掛與指令總覽

> 2026-08-12 盤點。三個外掛：**superpowers**（流程紀律）、**claude-mem**（跨 session 記憶）、**caveman**（回覆壓縮）。
> 這些是**工作方式**的工具，跟本專案的交易邏輯無關，但用對了能省下大量重複探索。

### superpowers（v6.1.1）— 流程紀律，全是 skill 沒有斜線指令

最常用的四個，遇到對應情境**應該主動用**：

| Skill | 什麼時候用 |
|---|---|
| `superpowers:brainstorming` | 要做新功能／新元件前。**先腦力激盪再進 plan mode** |
| `superpowers:systematic-debugging` | 遇到任何 bug／測試失敗／非預期行為，**在提出修法之前** |
| `superpowers:test-driven-development` | 實作功能或修 bug，寫實作碼之前 |
| `superpowers:verification-before-completion` | 要宣稱「做完了／修好了」之前，強制實跑驗證 |

其餘：`writing-plans`（有規格要寫多步驟計畫）、`executing-plans`（照既有計畫在新 session 執行）、`subagent-driven-development`（同 session 用子代理跑獨立任務）、`dispatching-parallel-agents`（2+ 個無相依任務）、`requesting-code-review` / `receiving-code-review`、`using-git-worktrees`（要跟現有工作區隔離）、`finishing-a-development-branch`（實作完成要決定怎麼整合）、`writing-skills`（建立/修改 skill）、`using-superpowers`（skill 使用總則）。

### claude-mem（v13.12.4）— 跨 session 記憶 + 程式碼探索

| Skill | 用途 |
|---|---|
| `claude-mem:mem-search` | 查跨 session 記憶：「這個之前做過嗎？」 |
| `claude-mem:smart-explore` | tree-sitter AST 結構搜尋，**取代整檔讀取**，省 token |
| `claude-mem:learn-codebase` | 一次讀完整個 repo 建立記憶（約 5 分鐘，選用） |
| `claude-mem:make-plan` | 產出分階段實作計畫（含文件探索） |
| `claude-mem:do` | 用子代理執行分階段計畫 |
| `claude-mem:pathfinder` | 把 codebase 畫成依功能分組的流程圖，找重複關注點 |
| `claude-mem:what-the` | 把技術細節翻成白話 |
| `claude-mem:timeline-report` / `weekly-digests` | 專案開發歷程敘事報告 |
| `claude-mem:standup` | 跨 worktree／branch／PR 的唯讀進度比對 |
| `claude-mem:babysit` | 盯著 PR／review 循環直到可合併 |
| `claude-mem:knowledge-agent` | 從觀察記錄建 AI 知識庫並查詢 |
| `claude-mem:oh-my-issues` | 依根因把 GitHub issue backlog 分群 |
| `claude-mem:how-it-works` | 解釋 claude-mem 自己怎麼運作 |
| `claude-mem:version-bump` / `cloud-sync` / `design-is` / `wowerpoint` | 版號發布／雲端同步／Rams 設計審查／簡報產生 |

也提供 MCP 搜尋工具（`mcp__plugin_claude-mem_mcp-search__*`）：`smart_search`、`smart_outline`、`smart_unfold`、`timeline`、`query_corpus` 等。

### caveman — 回覆壓縮（目前為本專案預設啟用）

斜線指令：

```
/caveman lite|full|ultra   # 切換壓縮強度（預設 full）
/caveman-commit            # 產生精簡 commit message
/caveman-review            # 一行式 code review
/caveman-stats             # token 用量與節省統計（--share 產可推文字串）
/caveman-init              # 把 always-on 規則寫進當前 repo
```

關閉：說「stop caveman」或「normal mode」。
**注意**：commit message／PR／安全警告一律寫正常中文，不套壓縮風格。

附三個子代理（用 Agent 工具，`subagent_type` 指定）：

| 子代理 | 用途 |
|---|---|
| `caveman:cavecrew-investigator` | 唯讀定位：「X 在哪定義」「誰呼叫 Y」，回 file:line 表 |
| `caveman:cavecrew-builder` | 外科式 1-2 檔編輯，3 檔以上會拒絕 |
| `caveman:cavecrew-reviewer` | diff／branch／檔案審查，一行一個問題附嚴重度 |

### 其他非外掛但常用

- `/code-review`（含 `ultra` 多代理雲端審查，使用者觸發、計費，我不能自己叫）
- `/verify`、`/run`、`/simplify`、`/security-review`
- **RTK**（`~/.claude/RTK.md`）：token 優化 CLI proxy，hook 會自動改寫指令；`rtk gain` 看節省統計。
