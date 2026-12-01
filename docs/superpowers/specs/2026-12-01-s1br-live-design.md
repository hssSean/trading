# S1＋BR testnet 真倉（跟帳本下單）設計

日期：2026-12-01　狀態：使用者已同意方向，待審規格

## 目的

讓 S1（12H Keltner 做多）與 BR（空頭反彈做空）在 **testnet 真下單**，量「實際成交 vs 帳本」的差距（滑價、延遲、條件單被拒絕）。**不是**驗證能不能賺錢——那仍看帳本與研究端；BR「≥ 100 筆前不接主網」不變，本設計只碰 testnet。

## 範圍

- 做：**與 S3 共用同一個 testnet 帳戶**（2026-12-01 使用者決定）、live-runner 新模組 `src/engine/s1brLive.ts`、`npm run status` 一行。
- 不做：主網、自己算訊號、App 新頁面（之後另議）、改 `rules.ts`。

## 架構：帳本是唯一的決策來源

```
Vercel /api/analyze（12H 收盤 +1h05）── runS1 / runBR ──> Redis s3s1:s1:open、s3s1:br:open（帳本持倉）
                                                                │ 每輪讀（live-runner 15 秒一輪，讀取節流 60 秒）
EC2 live-runner ── s1brLive.ts ──> 同一個 testnet 帳戶下單 ──> Redis s1br-live:*（真倉狀態、紀錄）
```

- **進場**：帳本出現新的 open 持倉（id = `symbol:signalT`），且真倉還沒處理過這個 id → 市價進場、立刻掛 STOP_MARKET 止損（closePosition 不用，用 reduceOnly＋數量）。
  - 只接「帳本 entryT 之後 3 小時內」的新倉；更晚的記 `skip: 太晚`（live-runner 停機恢復後不追單）。
  - 止損價＝帳本 `stop`。真倉實際成交價 E′ 與帳本 E 不同，數量以 E′ 重算：`qty = floorStep(權益 × 1% ÷ |E′ − stop|)`；`|E′ − stop| / E′ ≤ 0.2%` 或已越過止損 → 不做。
  - 最小下單量規則照帳本（最小量風險 ≤ 1.5 倍預算才用最小量）；`S3_MAX_NOTIONAL_USDT` 同樣適用。
- **S1 部分止盈**：進場後掛 TAKE_PROFIT_MARKET reduceOnly、數量 1/3、觸發價 E′ + 0.75R。成交（依 `checkPosition` 原則：部位數量變了且只有這張單不見能解釋）→ 先掛新止損於 E′（保本）、再撤舊止損。
- **出場**：帳本把該 id 移到 done（12H 收盤 < EMA20／BR 對應條件、或帳本模擬的止損）→ 真倉市價平掉剩餘、撤掉該幣所有條件單。交易所止損先觸發的，以成交紀錄結算，帳本之後出場時不再動作。
- **衝突**：同一幣已有部位或掛單（S3、另一策略、或手動）→ 不進場，記 `skip: 該幣已有部位`。帳戶為單向持倉模式。反過來，S3 遇到 S1／BR 持有的幣會照現有規則不進場（`s3aLive.ts` 已把「交易所上已有該幣持倉或掛單」當成跳過）。
- **上限**：各策略最多 20 筆、風險加總 20%（同帳本 `ACCTS`），以帳戶錢包權益為基準；kill switch 一起生效。

## 共用帳戶的影響（使用者已接受）

- 錢包權益（目前 5000）同時是 S3 分帳與 S1／BR 的基準；S3-A／B 的分帳權益不變，S1／BR 每筆 1% × 錢包。首頁「不屬於 S3 的部分」會包含 S1／BR 的損益。
- `S3_MAX_DAILY_LOSS_USDT` 看全帳戶 24 小時淨損益，S1／BR 虧損也會擋 S3 開新倉（testnet 目前沒設，不影響；主網另議）。
- S1／BR 先持有某幣時，S3 該幣的訊號會被擋，記為「交易所上已有持倉」。S3 目前 0 筆，代價小。
- 緊急全平（`npm run flatten`）會一起平掉 S1／BR。
- 條件單用 `clientAlgoId` 前綴 `s1-`／`br-` 區分；全帳戶殘留條件單清理照舊（有部位的不清）。

## 狀態（Redis，批次讀寫）

- `s1br-live:pos`（hash，id → JSON）：acct、symbol、side、ledgerEntry、entry（實際）、stop、qty、tpQty、stopOrderId、tpOrderId、partial、openedAt。
- `s1br-live:done`（list，最多 500）：上述＋exitPx、R（以實際 1R）、ledgerR、slipBps、exitReason。
- `s1br-live:meta`（hash）：wallet、walletAt、mode（live／dry）、lastLedgerRead、seen（已處理的帳本 id，保留 30 天）。

## 結算

R 用真倉自己的 1R（|E′ − stop| × qty）＝成交紀錄 realizedPnl＋手續費＋資金費 ÷ 1R。另記 `ledgerR`（帳本同一筆的 netR）與兩者差，這是本專案要量的主要數字。

## 錯誤處理與隔離

- `runS1BrLive` 在 live-runner 主迴圈中獨立 try/catch；例外只記 log、不影響 S3。
- 沿用 S3 的 testnet key；`S1BR_ENABLED=1` 才跑（預設關），沒設就啟動時印一行「S1/BR 真倉未啟用」。
- `S1BR_DRY_RUN=1`：只印不下單、不寫 `pos`／`done`。
- 條件單「不見」照專案慣例：部位沒變要連兩輪才當成被拒絕，被拒絕的止損立即補掛；補掛失敗 → 市價平倉並推播。
- 有部位沒有止損（每輪檢查）→ 補掛；推播一次。

## 推播

進場、部分止盈、出場（附真倉 R 與帳本 R）、止損補掛失敗。沿用 `sendWebPushToUser`。

## 測試

- 純函數（vitest）：帳本差異 → 動作（新倉／出場／太晚／衝突／上限）、數量重算、部分止盈判定（沿用 `checkPosition` 的測試模式）、結算 R。
- 對 testnet 的手動演練：`S1BR_DRY_RUN=1` 跑一天看 log；再開真單，確認第一筆進場、止損、出場與帳本一致。
- `npx tsc --noEmit`、`npx vitest run`、`npx next build`。

## 部署

使用者：`~/live-runner.env` 加 `S1BR_ENABLED=1`（先配 `S1BR_DRY_RUN=1` 跑一天），`git pull`、重啟（避開台灣 08:00～10:00）。

## 已知限制

- 進場比帳本晚約 1 小時（帳本在 12H 收盤 +1h05 才算出），帳本記的是收盤後第一根 1H 開盤價。這個延遲是真倉與帳本差異的一部分，要在結果裡分開看。
- testnet 流動性薄，滑價數字只能當上限參考，不能直接套主網。
