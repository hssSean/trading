# 新聞功能設計（2026-12-04）
> 2026-12-05：判讀（利多／利空、推播、雲端排程）已由 `2026-12-05-news-chinese-sources-design.md` 取代，改抓中文媒體。

## 目的

每天在 App 看到可能影響加密市場的最新消息，標題旁標「利多／利空／中性」。

**定位：看盤資訊，不是交易訊號。** 研究端 `event_study.py` 的 6 個消息面檢定只有「S3 × FOMC」勉強過線，BTC 衝擊日對 S3／S1／BR 都沒用。所以新聞**不接策略、不擋單、不影響帳本與真倉**。標籤是 AI 對新聞內容的判讀，不是價格預測，畫面上要寫明。

## 使用者決定

| 項目 | 決定 |
|---|---|
| 判讀方式 | Claude 判讀（方向、影響程度、幣種、中文標題與摘要） |
| 付費方式 | **用使用者的 Claude 方案額度**（雲端排程任務），不申請 API 金鑰。方案的 OAuth token 不能用在 Vercel 等第三方服務，所以判讀放在 Claude 雲端排程裡跑 |
| 位置 | 首頁「今日要聞」卡片（前 3 則）＋ `/news` 完整頁面；底部導覽不變 |
| 推播 | 只推「高影響」，每天（UTC）最多 3 則 |

## 架構

```
RSS 來源 ──(每 30 分鐘)──> Vercel /api/analyze 的 news 工作 ──> Redis news:items（未判讀）
                                                                    │
Claude 雲端排程（每 3 小時，方案額度）                               │
  GET  /api/news/pending  <─────────────────────────────────────────┘
  判讀
  POST /api/news/label  ──> Redis news:labels ──> 高影響推播（每日上限 3）
                                         │
App：GET /api/news（items + labels 合併）──> 首頁卡片、/news 頁面
```

拆成兩半的理由：
- 雲端環境只拿到一把窄權限密鑰 `NEWS_LABEL_SECRET`，只能讀未判讀新聞、寫標籤，碰不到 Redis 其他資料（帳本、真倉、kill switch）。
- 雲端環境網路預設是白名單，只需要放行 App 的 Vercel 網域。
- 去重、儲存、推播都在 Vercel 側，可單元測試；推播沿用 `sendWebPushToUser`。

## 1. 抓取（Vercel，`src/lib/news/fetch.ts`）

- 由 `src/app/api/analyze/route.ts` 呼叫，`claimPeriodicSlot('news-fetch', 1800)` 節流；整段包 try/catch，**失敗不能影響帳本工作**。
- RSS 來源（實作時逐一確認可抓、格式為 RSS 2.0 或 Atom；抓不到的拿掉並記在本文件）：
  - CoinDesk `https://www.coindesk.com/arc/outboundfeeds/rss/`
  - Cointelegraph `https://cointelegraph.com/rss`
  - The Block `https://www.theblock.co/rss.xml`
  - Decrypt `https://decrypt.co/feed`
  - Fed 新聞稿 `https://www.federalreserve.gov/feeds/press_all.xml`（總體面）
- 每個來源各自 timeout 8 秒、`Promise.allSettled`；單一來源失敗只記錄，不影響其他來源。
- 解析用 `fast-xml-parser`（新依賴）。每則取：`title`、摘要（去 HTML、截 300 字）、`link`、`publishedAt`、`source`。
- `id` = 正規化連結（去 query string 的 `utm_*`、去尾斜線）的 SHA-1 前 16 碼。
- 發布超過 48 小時的不收；已在 `news:items` 的 id 不重收（id 已存在就跳過，不需要另一個 seen 集合）。

## 2. 儲存（Redis）

| 鍵 | 型別 | 內容 | 寫入者 |
|---|---|---|---|
| `news:items` | string（JSON 陣列） | `NewsItem[]`，依 `publishedAt` 新到舊，保留 72 小時、最多 150 則 | 只有抓取工作 |
| `news:labels` | hash | field = id，value = `NewsLabel` JSON | 只有 `/api/news/label` |
| `news:meta` | hash | `fetchedAt`、`fetchError`、`labeledAt`、`labelError`、各來源最後成功時間 | 兩邊各寫自己的欄位 |
| `news:push:<YYYY-MM-DD>` | string（計數） | 當天（UTC）已推播則數，TTL 2 天 | `/api/news/label` |

- items 與 labels 分開存，避免抓取工作與判讀回寫同時改同一個鍵、互相蓋掉。
- 抓取工作修剪 items 時，順便 `HDEL news:labels` 被修剪掉的 id（一次 HDEL 多個欄位）。
- 每輪抓取的 Redis 指令數約 4～5 個（GET items、SET items、HDEL、HSET meta）。

型別（`src/lib/news/types.ts`）：

```ts
interface NewsItem { id: string; title: string; summary: string; link: string; source: string; publishedAt: number; fetchedAt: number }
interface NewsLabel {
  direction: 'bull' | 'bear' | 'neutral';
  impact: 'high' | 'medium' | 'low';
  coins: string[];          // 例如 ["BTC","ETH"]；整體市場用 ["市場"]；最多 5 個
  titleZh: string;          // ≤ 80 字
  summaryZh: string;        // 一句，≤ 120 字
  labeledAt: number;
}
```

## 3. 判讀 API（Vercel）

兩支都要 `Authorization: Bearer <NEWS_LABEL_SECRET>`，以固定時間比較驗證；Vercel 未設定這個變數時一律回 503。

**`GET /api/news/pending`**
- 回 `news:items` 中還沒有 label 的，新到舊、最多 40 則：`{ items: [{ id, title, summary, source, publishedAt }] }`。

**`POST /api/news/label`**
- body：`{ labels: [{ id, direction, impact, coins, titleZh, summaryZh }] }`，最多 40 筆。
- 逐筆驗證（`src/lib/news/validate.ts`，純函數）：id 必須在目前 `news:items` 且尚未有 label（不接受重寫，避免重複推播）；列舉值合法；字串長度上限；coins 每個 ≤ 10 字元。不合格的逐筆略過、回傳在 `rejected` 裡，合格的照收。
- 合格的一次 `HSET news:labels` 寫入；`news:meta.labeledAt` 更新。
- 推播：本批合格且 `impact = 'high'` 的，依 `publishedAt` 新到舊，`INCR news:push:<UTC 日>`，計數 ≤ 3 才推。推播給 `SUPABASE_PROFILE_ID`（與 route.ts 其他告警同一人），title `📰 利多`／`📰 利空`／`📰 重大消息`（中性），body = `titleZh`，tag `news-<id>`（每則不同，避免手機上互相覆蓋），點擊開 `/news`。
- 回 `{ ok, accepted, rejected: [{ id, reason }], pushed }`。

## 4. Claude 雲端排程（判讀者）

- 每 3 小時一次的 Claude 雲端排程任務，執行時用使用者的方案額度。
- 雲端環境需要：環境變數 `NEWS_LABEL_SECRET`、`NEWS_API_BASE`（App 的 Vercel 網址）；網路放行該網域。
- 任務提示詞（全文放在 repo `docs/news-labeler-prompt.md`，排程任務照抄）要點：
  1. `curl` GET pending；沒有就結束。
  2. 對每則判斷：這則消息**本身**對相關幣種或整體加密市場偏利多、利空或中性；影響程度「高」只給可能造成大盤明顯波動的（交易所被駭或倒閉、ETF 核准或否決、Fed 利率意外、重大監管行動、大型穩定幣脫鉤）；標題與摘要翻成繁體中文。
  3. 不確定就標中性；不要因為標題聳動就標高影響。
  4. 一次 POST 全部結果；回應有 `rejected` 就在任務輸出裡列出，不重試。
- 建立排程任務的時機：程式部署上線、Vercel 設好 `NEWS_LABEL_SECRET` 之後。

## 5. 讀取 API 與畫面

**`GET /api/news`**（Supabase 登入驗證，同 `/api/s3/*` 的 `checkUserSession`）
- GET items + HGETALL labels + HGETALL meta，合併後回傳（`src/lib/news/view.ts` 純函數合併、排序）。
- 排序：`/news` 頁面依發布時間新到舊；首頁卡片取 24 小時內、已判讀的，高影響優先、其次依時間，取 3 則；不足 3 則用未判讀的補。

**首頁「今日要聞」卡片**（放在「今天」卡片下方）
- 每則一行：方向標籤 `利多`（綠）／`利空`（紅）／`中性`（灰）／`判讀中`（灰框）、標題（有中文用中文，否則原文）、幣種、多久以前。高影響在標籤旁加一個小點。
- 右上「全部 ›」連到 `/news`。沒有任何新聞時不顯示卡片。

**`/news` 頁面**
- 篩選：全部／高影響／利多／利空。
- 每則點擊展開：中文摘要、原文標題、來源、原文連結（新分頁開）。
- 頁首一行狀態：「抓取 X 分鐘前・判讀 Y 小時前」。判讀超過 12 小時顯示 ⚠「判讀排程可能停了」。
- 頁尾固定小字：「標籤是 AI 對新聞內容的判讀，不是價格預測。研究端測過，消息面不能用來過濾 S3／S1 進場。」
- `/news` 在 BottomNav 歸到「首頁」分頁（`isActive` 讓首頁在 `/news` 時也亮）。

## 6. 監控

- `npm run status` 加一行：`新聞：抓取 X 分鐘前，N 則（未判讀 M）；判讀 Y 小時前`。抓取超過 2 小時或判讀超過 12 小時標 ⚠。不推播（避免吵）。
- `news:meta.fetchError`／`labelError` 有值時一併印出。

## 7. 環境變數

| 變數 | 設在哪 | 用途 |
|---|---|---|
| `NEWS_LABEL_SECRET` | Vercel、Claude 雲端環境 | 判讀 API 的密鑰（隨機 32 字元以上） |
| `NEWS_API_BASE` | Claude 雲端環境 | App 網址 |

同步更新 `.env.local.example`。不需要 `ANTHROPIC_API_KEY`。

## 8. 錯誤處理

| 情況 | 行為 |
|---|---|
| 單一 RSS 來源失敗 | 跳過，記在 `news:meta`，其他照常 |
| 全部來源失敗 | `fetchError` 記錄，items 不動 |
| 抓取工作拋錯 | try/catch 吞掉並 log，帳本工作照跑 |
| 雲端排程沒跑 | 新聞仍會顯示（判讀中）；12 小時後頁面與 status 標 ⚠ |
| 判讀回傳格式錯 | 逐筆略過並回 `rejected`，該則下一輪仍在 pending |
| 推播失敗 | log，不影響標籤寫入；計數已加不回滾（寧可少推不重推） |
| 密鑰未設定 | 判讀 API 回 503 |

## 9. 測試（vitest，PowerShell 跑）

- `fetch.ts`：RSS 2.0 與 Atom 解析、HTML 去除、連結正規化與 id、48 小時過濾、修剪到 72 小時／150 則、單一來源失敗不影響其他（fetch 用 mock）。
- `validate.ts`：合法、列舉錯、超長、未知 id、已有 label 的 id。
- `view.ts`：合併、首頁選 3 則的排序與補位、狀態字串。
- 推播上限：同一天第 4 則不推；跨 UTC 日重算。
- label route：密鑰錯 401、未設 503、正常寫入（Redis 用 mock）。

## 不做

- 不接策略、不擋單、不寫帳本。
- 不存 Supabase、不存超過 72 小時的歷史。
- 不做中文新聞來源、不做多語言切換。
- 不做「新聞後價格實際漲跌」的回測或統計（沒有樣本量前不要拿標籤下結論）。
