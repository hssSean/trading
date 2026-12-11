#!/usr/bin/env npx tsx
/**
 * 一個指令全部停機（2026-12-12）：
 *   ENV_FILE=env.txt npm run autopilot-halt -- "原因"
 * 1. 啟動 kill switch（live-runner 所有策略停開新倉、不改單；既有部位的交易所止損仍在）
 * 2. 寫 Redis autopilot:halt（研究端 autopilot 下次執行起不做任何自動上線／加碼／換版；執行端 guard 一律拒絕）
 * 不平倉——要平倉另外跑 npm run flatten。解除：研究端 `python -m pipeline.autopilot resume --confirm RESUME`
 * ＋ App 端解除 kill switch（npm run flatten -- --resume），兩邊都要人做。
 */
import { Redis } from '@upstash/redis';
import { loadEnvFile, reportEnvLoad } from './loadEnvFile';
import { activateKillSwitch } from '../src/engine/killSwitch';

async function main() {
  reportEnvLoad(loadEnvFile());
  const reason = process.argv.slice(2).join(' ').trim() || '手動全部停機';
  const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
  await activateKillSwitch(r, `autopilot-halt：${reason}`);
  await r.set('autopilot:halt', reason);
  await r.lpush('pipeline:notify', JSON.stringify({ at: Date.now(), kind: 'halt', id: '全部', msg: reason }));
  console.log(`已停機：kill switch 啟動、autopilot:halt = ${reason}。部位沒有平倉（要平倉：npm run flatten）。`);
}

main().catch(e => { console.error(e); process.exit(1); });
