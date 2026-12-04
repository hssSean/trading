// 新聞來源（docs/superpowers/specs/2026-12-05-news-chinese-sources-design.md）。
// 2026-12-05 本機實測：都是 RSS 2.0、RFC 822 日期。PANews（404）、律動 BlockBeats（403）不能用。
// 鏈新聞（abmedia.io）本機抓得到，但從 Vercel 抓失敗（多半是 Cloudflare 擋雲端 IP），2026-12-05 拿掉。
// name 就是畫面上的來源名稱與 /news 的篩選選項；Odaily、深潮是簡體，照原樣顯示。
// 前端也會 import 這支（篩選選項），所以不要在這裡 import 解析器或其他伺服器端模組。
export const NEWS_SOURCES: { name: string; url: string }[] = [
  { name: '動區動趨', url: 'https://www.blocktempo.com/feed/' },
  { name: '區塊客', url: 'https://blockcast.it/feed/' },
  { name: 'Odaily', url: 'https://rss.odaily.news/rss/newsflash' },
  { name: '深潮', url: 'https://www.techflowpost.com/rss.aspx' },
];
