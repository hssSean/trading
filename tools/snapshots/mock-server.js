// 本機假服務：同時假裝 Upstash Redis REST 與 Supabase，資料來自唯讀傾印（預設 C:\paper_export_1228\raw）。
// 只在本機 localhost 聽；不連任何線上服務、不含金鑰。寫入類指令一律回 OK 但不存（不改傾印）。
// 用法：node mock-server.js [傾印資料夾] [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const DUMP = process.argv[2] || 'C:/paper_export_1228';
const PORT = Number(process.argv[3] || 3999);
const keysIdx = JSON.parse(fs.readFileSync(path.join(DUMP, 'keys.json'), 'utf8'));
const fileOf = k => path.join(DUMP, 'raw', k.replace(/[:\/]/g, '__') + '.json');
const load = k => (keysIdx[k] && fs.existsSync(fileOf(k)) ? JSON.parse(fs.readFileSync(fileOf(k), 'utf8')) : undefined);
const ser = v => (typeof v === 'string' ? v : JSON.stringify(v));
const glob = (pat) => {
  const esc = pat.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, c => '\\' + c)).join('.*');
  const re = new RegExp('^' + esc + '$');
  return Object.keys(keysIdx).filter(k => re.test(k));
};

function cmd(a) {
  const c = String(a[0]).toLowerCase();
  const key = a[1];
  if (c === 'get') { const v = load(key); return v === undefined ? null : ser(v); }
  if (c === 'hgetall') { const v = load(key); if (!v || typeof v !== 'object') return []; return Object.entries(v).flatMap(([f, x]) => [f, ser(x)]); }
  if (c === 'hget') { const v = load(key); const x = v && v[a[2]]; return x === undefined ? null : ser(x); }
  if (c === 'lrange') { const v = load(key); if (!Array.isArray(v)) return []; const s = Number(a[2]), e = Number(a[3]); return v.slice(s, e < 0 ? undefined : e + 1).map(ser); }
  if (c === 'llen') { const v = load(key); return Array.isArray(v) ? v.length : 0; }
  if (c === 'keys') return glob(key);
  if (c === 'type') return keysIdx[key] || 'none';
  if (c === 'exists') return load(key) === undefined ? 0 : 1;
  if (c === 'ping') return 'PONG';
  return c === 'set' || c === 'hset' || c === 'lpush' || c === 'ltrim' || c === 'hdel' || c === 'del' || c === 'expire' ? 'OK' : null;   // 寫入：吞掉
}
const readBody = req => new Promise(r => { let b = ''; req.on('data', d => (b += d)); req.on('end', () => r(b)); });
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }); res.end(JSON.stringify(obj)); };
const USER = { id: 'u-demo', aud: 'authenticated', role: 'authenticated', email: 'demo@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  const url = req.url || '';
  if (url.startsWith('/auth/v1/user')) return json(res, 200, USER);
  if (url.startsWith('/auth/v1/')) return json(res, 200, { ...USER });
  if (url.startsWith('/rest/v1/')) {
    const accept = String(req.headers['accept'] || '');
    if (url.startsWith('/rest/v1/profiles')) return json(res, 200, accept.includes('vnd.pgrst.object') ? { id: USER.id, settings: {} } : [{ id: USER.id }]);
    return json(res, 200, accept.includes('vnd.pgrst.object') ? {} : []);
  }
  // Upstash REST：POST / 或 /pipeline 或 /multi-exec
  const body = await readBody(req);
  let parsed; try { parsed = JSON.parse(body); } catch { return json(res, 400, { error: 'bad json' }); }
  if (url.startsWith('/pipeline') || url.startsWith('/multi-exec')) return json(res, 200, parsed.map(a => ({ result: cmd(a) })));
  return json(res, 200, { result: cmd(parsed) });
}).listen(PORT, '127.0.0.1', () => console.log('mock listening', PORT, 'dump', DUMP));
