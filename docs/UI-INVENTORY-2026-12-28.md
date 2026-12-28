# 畫面盤點與改版對照（2026-12-28，方格紙版；報紙版留在分支 feat/redesign-news）

三種錢的標示：**紙上**＝虛線圓角標「紙上交易，不是真錢」；**測試網**＝實線圓角標「測試網，不是真錢」；**真錢**＝白底黑字；每頁只標一次（頁首右上角，或該區塊自己的標）。方格紙紋只用在紙上帳的總資金卡與資金曲線卡（目前沒有任何畫面用到，因為沒有真錢帳戶）。

## 一、畫面、網址、用途、資料、檔案、能按的操作

操作欄：🟢 只看　🟡 寫本機或雲端設定（不動資金）　🔴 會觸發伺服器工作／改交易狀態／動到測試網或總開關。本 App **沒有任何按鈕能下單、改資金上限、改全自動總開關**（總開關在 `config/guardrails.json`，只有人能改）。

| 分頁 | 網址 | 用途 | 資料來源 | 檔案 | 操作 |
|---|---|---|---|---|---|
| 總覽 | `/` | 今天賺虧標題、資金、曲線、持倉、為什麼沒有多單、今天平倉 | `/api/s3/portfolio`、`/api/s3/overview`、`/api/s3/ledgers`；現價用 PriceFeed（幣安公開價） | `src/app/page.tsx`、`components/paper/*`、`lib/portfolio/*` | 🟢 切 1週/1月/3月/全部、按住曲線、展開一單 |
| 交易 | `/trades` | 上方切「紙上／測試網」。紙上：六個帳本每一單＋進場理由；測試網：S3-A＋S3-B 的單 | 紙上 `/api/s3/portfolio`；測試網 `/api/s3/trades` | `src/app/trades/page.tsx` | 🟢 篩策略/多空/狀態；測試網「匯出 CSV」（只下載到本機） |
| 訊號 | `/signals` | S3／S1／BR／SQ／DS 每個訊號（含被擋掉的與原因） | `/api/s3/signals` | `src/app/signals/page.tsx` | 🟢 篩來源/結果、顯示更多 |
| 策略 | `/ledgers` | 策略狀態（原首頁）、紙上對回測的表、六個帳本、CTREND、研究端登記測試 | `/api/s3/ledgers`、`/api/s3/status` | `src/app/ledgers/page.tsx`、`components/s3/StatusCards.tsx` | 🟢 展開持倉與紀錄／回測基準 |
| 更多 | `/more`（新） | 測試網帳戶、系統健康、全自動上線、通知、新聞、診斷、辦公室、舊版頁面、帳號 | `/api/s3/overview`、`/api/s3/status`、`/api/news` | `src/app/more/page.tsx` | 🟡 登出（Supabase 登出） |
| 設定 | `/settings` | 測試網策略狀態、帳號、手機推播、帳戶資金（倉位計算用）、信號強度、分析間隔、預設週期、監控幣種、自動監控設定、舊策略診斷 | `/api/s3/overview`、Supabase（`profiles`、`watchlist`、`push_subscriptions`）、本機 localStorage | `src/app/settings/page.tsx` | 🟡 存 Webhook 密鑰、改風險比例、移除幣種（有確認）、推播開關/測試推播（寄出推播）；🔴「手動觸發分析」`POST /api/analyze`（跑帳本工作、寫 Redis、可能推播）、「解除回撤停機」`DELETE /api/analyze?scope=drawdown`（有確認） |
| 新聞 | `/news` | 四個中文加密媒體 | `/api/news` | `src/app/news/page.tsx` | 🟢 篩來源、看原文（外部連結） |
| 辦公室 | `/office` | 像素辦公室＋SQUAWK 跑馬燈（像素圖保留） | `/api/s3/{overview,signals,ledgers}`；`?demo=1` 僅開發環境 | `src/app/office/page.tsx`、`components/office/*` | 🟢 點座位開彈窗 |
| 績效體檢 | `/health-check` | 上傳交易紀錄做統計裁決（全部在瀏覽器算，不上傳） | 使用者上傳的檔 | `src/app/health-check/page.tsx` | 🟢 |
| 登入 | `/login` | Email＋密碼登入／註冊 | Supabase Auth | `src/app/login/page.tsx` | 🟡 登入、建立帳號 |
| 舊首頁 | `/legacy` | 舊策略：自選幣、掃描、新增監控幣種彈窗 | Supabase、幣安公開 API | `src/app/legacy/page.tsx` | 🟡 加/移幣；🔴「掃描」`POST /api/analyze` |
| 舊信號 | `/legacy/signals` | 舊策略信號歷史 | 本機 store | `src/app/legacy/signals/page.tsx` | 🟡 清除歷史（有確認） |
| 舊交易紀錄 | `/legacy/trades` | 舊策略的單：手動記錄平倉、備註、刪除、清除、同步、匯出 | Supabase `trades`、`/api/trade-status`、`/api/trade-export` | `src/app/legacy/trades/page.tsx` | 🟡 手動記錄平倉彈窗（有確認）、刪除（有確認）、清除已結束（有確認）；🔴「解鎖推播」`DELETE /api/analyze?symbol=` |
| 個幣分析 | `/analysis/[symbol]` | K 線圖、指標、OB／FVG／支撐阻力 | 幣安公開 API（本機算） | `src/app/analysis/[symbol]/page.tsx` | 🟢 切週期、重新整理 |
| 找不到／錯誤 | not-found、error | 空白與錯誤頁 | — | `src/app/not-found.tsx`、`error.tsx` | 🟢 |
| 載入中 | StoreHydration | 「讀取中…」 | — | `components/StoreHydration.tsx` | — |
| 版本提示 | VersionGate | 舊版 PWA 提示更新 | `/api/build` | `components/VersionGate.tsx` | 🟢 重新整理 |

## 二、導覽與所有入口

- 底部固定選單（五格，圖示加字，選到的整格反白，留 iPhone 安全距離；頁首只有頁名與錢的標示）：**總覽 `/`・交易 `/trades`・訊號 `/signals`・策略 `/ledgers`・更多 `/more`**。「更多」底下的頁面（`/settings`、`/legacy*`、`/health-check`、`/news`、`/office`、`/analysis/*`）都讓「更多」亮起。
- 頁面之間的連結：更多→各頁；總覽的持倉→（展開）；`/legacy/signals` 與舊首頁幣卡→`/analysis/<幣>`；辦公室座位彈窗→該座位的原頁；新聞→外部原文；not-found→`/`。
- 舊網址：`/portfolio`→`/`（`next.config.mjs` 轉址）、`/strategies`→`/ledgers`。其餘網址都沒變，推播連結照常可用。

## 三、改前改後的位置

| 功能 | 改前 | 改後 |
|---|---|---|
| 策略狀態（各策略待修／紙上／追蹤） | 首頁上半 | 策略 `/ledgers` 最上面 |
| 系統健康、全自動上線總開關（只看） | 首頁 | 更多 `/more` |
| S3 測試網（心跳、今天決策、帳戶、持倉） | 首頁下半（展開） | 更多 `/more`「測試網帳戶」；單筆明細在交易→測試網 |
| 今日要聞 | 首頁 | 更多 `/more`（有新聞時），全部在 `/news` |
| 辦公室入口 | 首頁「今天」卡片 | 更多 `/more` |
| 總資金、曲線、持倉、交易列表、各策略成績 | 資金 `/portfolio`（我做的新頁） | 總覽 `/`（資金、曲線、持倉）、交易 `/trades`（紙上列表）、策略 `/ledgers`（各策略成績） |
| S3 測試網的單 | 紀錄 `/trades` | 交易 `/trades` → 「測試網」 |
| 設定、登出 | 設定 | 更多→設定；登出在更多與設定都有 |
| 底部選單（首頁/資金/訊號/帳本/紀錄/設定） | 底部固定 | 移除，改為頂端文字分頁 |

## 四、樣式問題（改版前）

1. **字太小**：全站 `text-[9px]`～`[11px]` 共約 270 處，最小 7px；次要資訊與數字註解常見 10–11px。
2. **對比不夠**：輔助字 `#565E6B`、`#3A424E` 在 `#0A0D11` 底上對比約 2.5–3:1，低於 4.5:1。
3. **只靠顏色分漲跌**：持倉 R、損益常只有紅綠色與數字，沒有「賺／虧」字樣（有些地方連正負號都靠顏色）。
4. **看不出紙上或真錢**：帳本與測試網長得一樣；「真倉」其實是測試網，名詞誤導。
5. **專有名詞沒解釋**：R、ATR、EMA、廣度、分數 2、RSI3 沒有白話；R 的定義只在新資金頁出現一次。
6. **重複的畫面**：資金頁與帳本頁各有一份帳本成績；首頁策略狀態與帳本頁分級各一份；測試網資料散在首頁、紀錄、設定三處。
7. **兩套色票**：CSS 變數 `--t1 #EAEDF2` 與 Tailwind `t1 #E8ECF1` 只差一點、卻同時存在；寫死色碼 538 處（50 種）。
8. **按鈕小**：多處按鈕與篩選高度 28–36px，低於 44px 觸控目標。
