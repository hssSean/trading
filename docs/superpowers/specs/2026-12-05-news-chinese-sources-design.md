# 新聞改抓中文媒體、拿掉判讀（2026-12-05）

取代 `2026-12-04-news-feed-design.md` 的「判讀」部分；抓取、儲存、安全檢查沿用。

## 為什麼改

使用者要的是「看得懂的中文新聞，自己判斷漲跌」，不需要 AI 標利多／利空。英文來源要翻譯就得跑 Claude 雲端排程（有延遲、要密鑰、要維護）或接外部翻譯 API（要帳號、品質不穩）。直接抓中文加密媒體：免費、即時、不用翻譯、架構最簡單。

## 使用者決定

| 項目 | 決定 |
|---|---|
| 判讀（利多／利空／影響程度） | 拿掉 |
| 來源 | 只抓中文媒體，繁簡都收，簡體照原樣顯示（不轉繁體） |
| 推播 | 不推播 |
| 英文來源（含 Fed） | 全部拿掉 |

## 來源（2026-12-05 本機實測，皆為 RSS 2.0、RFC 822 日期）

| 名稱（`source` 欄位） | 網址 | 每次則數 |
|---|---|---|
| 動區動趨 | `https://www.blocktempo.com/feed/` | 10 |
| ~~鏈新聞~~ | `https://abmedia.io/feed` | 2026-12-05 上線後從 Vercel 抓失敗（本機正常，多半是 Cloudflare 擋雲端 IP），已拿掉 |
| 區塊客 | `https://blockcast.it/feed/` | 10 |
| Odaily | `https://rss.odaily.news/rss/newsflash` | 10 |
| 深潮 | `https://www.techflowpost.com/rss.aspx` | 50 |

測過但不能用：PANews（404）、律動 BlockBeats（403）。Vercel sin1 抓不抓得到要上線後看 `npm run status`；單一來源失敗照舊只記 `news:meta`、不影響其他來源。

## 保留不動

- `src/lib/news/parse.ts`：RSS／Atom 解析、`cleanText`、`normalizeLink`、`newsId`、**只收 http(s) 連結**。
- `src/lib/news/fetch.ts` 的抓取流程：每 30 分鐘（`/api/analyze` 帳本工作之後、10 分鐘窗口＋時間預算＋`claimPeriodicSlot`）、8 秒 timeout、`Promise.allSettled`、48 小時內才收、保留 72 小時／最多 150 則、每輪 Redis 指令 ≤ 4 個。
- `GET /api/news`（Supabase 登入）、首頁卡片位置、`/news` 頁面、BottomNav。

## 修改

**抓取（`fetch.ts`）**
- `NEWS_SOURCES` 換成上表五個。
- 合併時只保留 `source` 在目前 `NEWS_SOURCES` 名稱裡的舊項目：已存在 Redis 的英文新聞下一輪自動清掉，不需手動刪鍵。
- 拿掉修剪時 `HDEL news:labels` 那一步（不再有標籤）。每輪 Redis 指令變成 GET、SET、HSET meta 共 3 個。
- 每個來源最多保留 30 則（MAX_PER_SOURCE），總數上限仍 150：中文快訊來源每小時十幾則，全體一起截斷會把慢來源擠掉（2026-12-05 最終審查）。

**型別與儲存（`types.ts`、`store.ts`）**
- 刪 `NewsLabel`、`Direction`、`Impact`、`NEWS_KEYS.labels`、`NEWS_KEYS.push`、`BATCH_MAX`。
- `NewsMeta` 刪 `labeledAt`、`labelError`。
- `NewsEntry` 就是 `NewsItem`（不再合併標籤）；`NewsResp` = `{ items: NewsItem[]; meta: NewsMeta }`。
- `loadNews` 只讀 items 與 meta（每次請求 2 個指令）。

**畫面計算（`view.ts`）**
- 刪 `mergeNews`、`labelStale`、判讀相關文字。
- `homePicks`：24 小時內最新 3 則。
- `filterNews(items, source)`：`'all'` 或來源名稱。
- `newsHeaderText`：「抓取 X 分鐘前」，超過 2 小時加 ⚠。
- `newsStatusLine`：`新聞  抓取 X 分鐘前，N 則`；超過 2 小時標 ⚠；`fetchError` 有值時印出。
- `DISCLAIMER` 改成：「新聞僅供參考。研究端測過，消息面不能用來過濾 S3／S1 進場。」

**畫面（`NewsCards.tsx`、`/news`）**
- 刪 `DirTag`、高影響小點、「判讀中」。
- 每則：標題、來源、多久以前；點開顯示摘要與「看原文 ›」（只在 http(s) 時顯示連結）。
- `/news` 篩選改成：全部＋每個來源一個選項，選項文字就是 `source` 名稱（動區動趨／區塊客／Odaily／深潮），用 `Seg` 元件。
- 首頁卡片沒有新聞時不顯示（不變）。

## 刪除

- `src/app/api/news/pending/route.ts`、`src/app/api/news/label/route.ts`
- `src/lib/news/validate.ts`、`label.ts`、`auth.ts`
- `tests/newsValidate.test.ts`、`tests/newsLabel.test.ts`
- `docs/news-labeler-prompt.md`
- `.env.local.example` 的 `NEWS_LABEL_SECRET` 段落
- `NewsRedis` 介面與 `tests/fixtures/newsFakeRedis.ts` 刪掉不再使用的方法（`hdel`、`incr`、`expire`、`hgetall` 若已無人用）

Redis 的 `news:labels`、`news:push:*` 從來沒有寫入過（判讀排程沒建），不用清。

## 文件

- `CLAUDE.md` 的新聞段改寫：中文來源五個、不判讀、不推播、只收 http(s) 連結、舊英文項目自動清掉。
- 舊規格 `2026-12-04-news-feed-design.md` 檔頭加一行「判讀部分已由 2026-12-05 規格取代」。

## 測試

- `newsFetch.test.ts`：換來源後照舊；新增「來源不在清單的舊項目被清掉」；指令數上限改為 3。
- `newsView.test.ts`：`homePicks`（24 小時、最新 3 則）、`filterNews`（全部／單一來源）、`newsStatusLine`、`newsHeaderText` 的 ⚠。
- `newsParse.test.ts`：加一個中文 RSS 樣本（中文標題、`<description>` 內含 HTML、`GMT` 日期），確認解析與截 300 字正常。

## 不做

- 簡轉繁。
- 跨來源去重（不同媒體標題不同，無法可靠合併；畫面標來源）。
- 推播、AI 判讀、翻譯。
