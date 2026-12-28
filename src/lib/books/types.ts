// 新九本模擬帳的資料格式。內容（策略、規則說明、每一單、成績）全部在資料裡，這個公開的 repo 只有怎麼畫。
// 資料放在 Redis books:nine，由私人 repo 送進來（/api/books/ingest），只有帳號本人看得到（/api/books）。
// 舊的六本（S3-A、S3-B、S1、BR、SQ、DS）是另一套，在 Redis s3s1:*。
export interface StratInfo { name: string; short: string; rule: string; exit: string; exitNew?: string }
export interface BookStrat { s: string; n: number; avgR: number | null; sumR: number; open: number; u: number }
export interface Book {
  key: string; name: string; blurb: string; note: string; showMult: boolean;
  capital: number; retPct: number; maxDdPct: number; ddPct: number; until: number;
  /** 已出場的單數、平均 R、加總 R */
  n: number; avgR: number | null; sumR: number; open: number;
  byStrat: BookStrat[];
  /** 這本用到的策略怎麼做 */
  rules: { name: string; text: string }[];
  /** 這本有沒有「一次買賣一組幣」的部分 */
  basket: boolean;
  /** [時間毫秒, 資金]，含持有中的單 */
  curve: [number, number][];
}
export interface BookTrade {
  id: string; s: string; c: string; d: 1 | -1; ti: number; to: number | null;
  /** 進場價、停損價（沒有停損 = null）、出場均價（持有中 = 資料最後的價格） */
  pi: number; st: number | null; px: number;
  R: number; open: boolean; new: boolean; tag: string; why: string[]; exit: string;
  /** 這單在哪幾本帳：[損益 U, 風險倍數] */
  b: Record<string, [number, number]>;
}
export interface Basket { ti: number; to: number | null; open: boolean; pct: number; u: number; long: string[]; short: string[] }
export interface NineData {
  v: 1; test: boolean; generatedAt: number; start: number; startCapital: number; until: number;
  groups: { title: string; keys: string[] }[]; howto: string[]; basketInfo: { title: string; text: string; note: string };
  strategies: Record<string, StratInfo>; warnings: string[]; books: Book[]; trades: BookTrade[]; baskets: Basket[];
}
export interface NineResp { ok: boolean; reason?: string; now: number; data: NineData | null }
