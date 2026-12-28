// 凍結 Node（Next 伺服端）的現在時間，讓前後截圖的時間字樣一致。
// 只在旗標檔存在時才凍結（先暖機編譯、再建旗標），因為一開始就凍結時 Next 開發伺服器的編譯會卡住。
// 用法：NODE_OPTIONS="--require <本檔>" FREEZE_AT=2026-12-28T14:00:00Z FREEZE_FLAG=<旗標檔路徑>
const fs = require('fs');
const Real = Date;
const FIX = Real.parse(process.env.FREEZE_AT || '2026-12-28T14:00:00Z');
const FLAG = process.env.FREEZE_FLAG || '';
let on = false, last = 0;
const realNow = Real.now.bind(Real);
function frozen() {
  const t = realNow();
  if (FLAG && t - last > 500) { last = t; try { on = fs.existsSync(FLAG); } catch { on = false; } }
  return on;
}
class FDate extends Real {
  constructor(...a) { if (a.length === 0) super(frozen() ? FIX : realNow()); else super(...a); }
  static now() { return frozen() ? FIX : realNow(); }
}
global.Date = FDate;
