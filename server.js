'use strict';
/* Doza Coffee - QR table ordering server. No dependencies: needs Node 18+ only. */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const TABLES = Math.min(Math.max(Number(process.env.TABLES) || 12, 1), 99);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUB = path.join(__dirname, 'public');
const TZ_MIN = Number(process.env.SHOP_TZ_OFFSET_MINUTES ?? 60); // Algeria is UTC+1
const dayKey = t => Math.floor((t + TZ_MIN * 60000) / 86400000);
const MENU = JSON.parse(fs.readFileSync(path.join(__dirname, 'menu.json'), 'utf8'));
const MENU_BY_ID = Object.fromEntries(MENU.items.map(i => [i.id, i]));

/* ---------- storage (one JSON file, written atomically) ---------- */
let db = { tables: {}, orders: [], soldOut: [], pw: null, requests: [], paused: false };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }; } catch (e) { /* first run */ }
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  }, 150);
}
const newToken = () => crypto.randomBytes(8).toString('base64url').replace(/[-_]/g, 'x').slice(0, 10);
/* With TOKEN_SECRET set, a table's first code is derived from it, so the printed codes
   still work after a redeploy that wipes the data file (hosts without a persistent disk). */
const seedToken = n => process.env.TOKEN_SECRET
  ? crypto.createHmac('sha256', process.env.TOKEN_SECRET).update('table:' + n).digest('base64url').replace(/[-_]/g, 'x').slice(0, 10)
  : newToken();
for (let n = 1; n <= TABLES; n++) if (!db.tables[n]) db.tables[n] = seedToken(n);
for (const n of Object.keys(db.tables)) if (Number(n) > TABLES) delete db.tables[n];
const tableByToken = t => Object.keys(db.tables).find(n => db.tables[n] === t);

/* ---------- owner password ---------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
let ownerCheck;
if (process.env.OWNER_PASSWORD) {
  const salt = crypto.randomBytes(8).toString('hex'), h = hashPw(process.env.OWNER_PASSWORD, salt);
  ownerCheck = pw => safeEq(hashPw(pw, salt), h);
} else {
  if (!db.pw) {
    const pw = crypto.randomBytes(6).toString('base64url');
    const salt = crypto.randomBytes(8).toString('hex');
    db.pw = { salt, hash: hashPw(pw, salt) };
    console.log('\n  Owner password (shown once, write it down): ' + pw + '\n  Set your own with OWNER_PASSWORD=... or delete data.json to reset.\n');
  }
  ownerCheck = pw => safeEq(hashPw(pw, db.pw.salt), db.pw.hash);
}
function safeEq(a, b) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); }
save();

/* ---------- sessions, rate limits, live stream ---------- */
const sessions = new Map(); // sid -> expiry
const fails = new Map();    // ip -> {n, until}
const tableHits = new Map(); // table -> [timestamps]
const streams = new Set();
const SESSION_MS = 12 * 3600 * 1000;
const broadcast = type => { for (const r of streams) r.write('data: ' + type + '\n\n'); };
setInterval(() => { for (const r of streams) r.write(': hb\n\n'); }, 25000).unref();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v < now) sessions.delete(k);
  const before = db.orders.length;
  db.orders = db.orders.filter(o => (o.status !== 'closed' && o.status !== 'cancelled') || now - o.updatedAt < 3 * 86400000);
  db.requests = db.requests.filter(r => !r.done || now - r.at < 6 * 3600000);
  if (db.orders.length !== before) save();
}, 3600000).unref();

/* ---------- helpers ---------- */
class HttpErr extends Error { constructor(code, msg) { super(msg || ''); this.code = code; } }
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
};
function json(res, code, obj, extra) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...extra });
  res.end(JSON.stringify(obj));
}
const STATIC = { '/logo.png': ['logo.png', 'image/png'], '/favicon.ico': ['logo.png', 'image/png'] };
function asset(res, file, type) {
  fs.readFile(path.join(PUB, file), (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', ...SEC });
    res.end(buf);
  });
}
function page(res, file) {
  fs.readFile(path.join(PUB, file), (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC });
    res.end(buf);
  });
}
function readBody(req) {
  return new Promise((ok, no) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 100000) { no(new HttpErr(413)); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(new HttpErr(400, 'bad json')); } });
    req.on('error', no);
  });
}
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[0]));
const clientIp = req => (TRUST_PROXY && req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0].trim() : req.socket.remoteAddress) || '?';
const isOwner = req => { const s = cookies(req).sid; const e = s && sessions.get(s); return !!e && e > Date.now(); };

/* ---------- orders ---------- */
const NEXT = { new: 'preparing', preparing: 'ready', ready: 'served' };
const openOrders = n => db.orders.filter(o => o.table === Number(n) && o.status !== 'closed' && o.status !== 'cancelled');
function buildOrder(body, table) {
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 30) throw new HttpErr(400, 'Your order is empty.');
  let total = 0;
  const items = body.items.map(l => {
    const it = MENU_BY_ID[l && l.id];
    if (!it) throw new HttpErr(400, 'Unknown item.');
    if (db.soldOut.includes(it.id)) throw new HttpErr(409, it.name + ' just sold out. Please remove it.');
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new HttpErr(400, 'Bad quantity.');
    if (!Array.isArray(l.sel) || l.sel.length !== it.opts.length) throw new HttpErr(400, 'Bad options.');
    let unit = it.price; const parts = [];
    it.opts.forEach((o, i) => {
      const s = l.sel[i];
      if (!Array.isArray(s) || new Set(s).size !== s.length || (o.t === 'single' && s.length !== 1)) throw new HttpErr(400, 'Bad options.');
      const names = s.map(j => { if (!Number.isInteger(j) || !o.c[j]) throw new HttpErr(400, 'Bad options.'); unit += o.c[j][1]; return o.c[j][0]; });
      if (names.length) parts.push(names.join(', '));
    });
    total += unit * qty;
    return { name: it.name, opts: parts.join(' / '), qty, price: unit };
  });
  const now = Date.now();
  return { id: 'o' + crypto.randomBytes(5).toString('hex'), table: Number(table), items, note: String(body.note || '').slice(0, 300), total, status: 'new', createdAt: now, updatedAt: now };
}
const publicOrder = o => ({ id: o.id, items: o.items, total: o.total, status: o.status, createdAt: o.createdAt });

/* ---------- QR codes (bundled generator, works offline) ---------- */
const QRCode = require('./vendor/qrcode'), QRLevel = require('./vendor/qrcode/QRErrorCorrectLevel');
function qrSvg(text) {
  const q = new QRCode(-1, QRLevel.M); q.addData(text); q.make();
  const n = q.getModuleCount(), pad = 3; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.modules[r][c]) d += `M${c + pad} ${r + pad}h1v1h-1z`;
  const s = n + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/* ---------- routes ---------- */
async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method;

  if (m === 'GET' && p === '/healthz') return json(res, 200, { ok: true });
  if (m === 'GET' && STATIC[p]) return asset(res, STATIC[p][0], STATIC[p][1]);
  let im;
  if (m === 'GET' && (im = /^\/img\/((?:menu\/)?[A-Za-z0-9_-]{1,40}\.(?:jpg|webp))$/.exec(p)))
    return asset(res, 'img/' + im[1], im[1].endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  if (m === 'GET' && p === '/') return page(res, 'index.html');
  if (m === 'GET' && p === '/owner') return page(res, 'owner.html');
  if (m === 'GET' && /^\/t\/[A-Za-z0-9]{6,20}$/.test(p)) return page(res, 'guest.html');
  if (m === 'GET' && p === '/api/menu') return json(res, 200, MENU);

  /* guests: everything is tied to a table token from the QR code */
  let mm;
  if (m === 'GET' && (mm = /^\/api\/table\/([A-Za-z0-9]+)$/.exec(p))) {
    const n = tableByToken(mm[1]);
    if (!n) return json(res, 404, { error: 'invalid code' });
    return json(res, 200, { table: Number(n), orders: openOrders(n).map(publicOrder), soldOut: db.soldOut,
      paused: !!db.paused, requests: db.requests.filter(r => r.table === Number(n) && !r.done).map(r => r.kind) });
  }
  if (m === 'POST' && p === '/api/order') {
    const body = await readBody(req);
    const n = tableByToken(String(body.token || ''));
    if (!n) throw new HttpErr(404, 'This QR code is not valid.');
    if (db.paused) throw new HttpErr(503, 'PAUSED');
    const now = Date.now(), hits = (tableHits.get(n) || []).filter(t => now - t < 300000);
    if (hits.length >= 8 || openOrders(n).length >= 15) throw new HttpErr(429, 'Too many orders from this table. Please ask the staff.');
    const o = buildOrder(body, n);
    hits.push(now); tableHits.set(n, hits);
    db.orders.push(o); save(); broadcast('order');
    return json(res, 200, { order: publicOrder(o) });
  }

  if (m === 'POST' && p === '/api/cancel') {
    const body = await readBody(req);
    const n = tableByToken(String(body.token || ''));
    if (!n) throw new HttpErr(404, 'This QR code is not valid.');
    const o = db.orders.find(x => x.id === body.id && x.table === Number(n));
    if (!o) throw new HttpErr(404, 'Order not found.');
    if (o.status !== 'new') throw new HttpErr(409, 'STARTED');
    o.status = 'cancelled'; o.updatedAt = Date.now();
    save(); broadcast('change');
    return json(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/request') {
    const body = await readBody(req);
    const n = tableByToken(String(body.token || ''));
    if (!n) throw new HttpErr(404, 'This QR code is not valid.');
    const kind = body.kind === 'bill' ? 'bill' : 'waiter';
    const now = Date.now();
    const open = db.requests.find(r => r.table === Number(n) && r.kind === kind && !r.done);
    if (open) return json(res, 200, { ok: true, already: true });
    const recent = db.requests.filter(r => r.table === Number(n) && now - r.at < 120000);
    if (recent.length >= 4) throw new HttpErr(429, 'Please give us a moment.');
    db.requests.push({ id: 'r' + crypto.randomBytes(4).toString('hex'), table: Number(n), kind, at: now, done: false });
    save(); broadcast('request');
    return json(res, 200, { ok: true });
  }

  /* owner login */
  if (m === 'POST' && p === '/api/owner/login') {
    const ip = clientIp(req), f = fails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) throw new HttpErr(429, 'Too many attempts. Wait a minute.');
    const body = await readBody(req);
    if (!ownerCheck(String(body.password || ''))) {
      f.n++; if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; } fails.set(ip, f);
      throw new HttpErr(401, 'Wrong password.');
    }
    fails.delete(ip);
    const sid = crypto.randomBytes(24).toString('base64url');
    sessions.set(sid, Date.now() + SESSION_MS);
    const secure = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? ' Secure;' : '';
    return json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly;${secure} SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}` });
  }

  /* owner-only area */
  if (p.startsWith('/api/owner/')) {
    if (!isOwner(req)) throw new HttpErr(401, 'Please sign in.');
    if (m !== 'GET' && !req.headers['x-requested-with']) throw new HttpErr(400, 'Bad request.');
    if (m === 'POST' && p === '/api/owner/logout') {
      sessions.delete(cookies(req).sid);
      return json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (m === 'GET' && p === '/api/owner/state') {
      const today = dayKey(Date.now());
      const done = db.orders.filter(o => o.status !== 'cancelled' && dayKey(o.createdAt) === today);
      const sold = {};
      for (const o of done) for (const i of o.items) sold[i.name] = (sold[i.name] || 0) + i.qty;
      return json(res, 200, {
        shop: MENU.shop, currency: MENU.currency, currencyAfter: !!MENU.currencyAfter, locale: MENU.locale || 'en-US',
        menu: MENU.items, soldOut: db.soldOut, paused: !!db.paused,
        orders: db.orders.filter(o => o.status !== 'closed' && o.status !== 'cancelled'),
        requests: db.requests.filter(r => !r.done),
        tables: Object.keys(db.tables).map(n => ({ n: Number(n), token: db.tables[n] })),
        today: {
          orders: done.length,
          takings: done.reduce((s, o) => s + o.total, 0),
          items: Object.entries(sold).sort((a, b) => b[1] - a[1]).slice(0, 8),
          recent: db.orders.filter(o => dayKey(o.createdAt) === today)
                    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 40)
                    .map(o => ({ id: o.id, table: o.table, total: o.total, status: o.status, createdAt: o.createdAt, items: o.items }))
        }
      });
    }
    if (m === 'GET' && p === '/api/owner/qr') {
      const base = String(url.searchParams.get('base') || '').replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s"'<>]{1,200}$/.test(base)) throw new HttpErr(400, 'Enter a full address starting with http:// or https://');
      return json(res, 200, { codes: Object.keys(db.tables).map(n => ({ n: Number(n), url: `${base}/t/${db.tables[n]}`, svg: qrSvg(`${base}/t/${db.tables[n]}`) })) });
    }
    if (m === 'GET' && p === '/api/owner/info') {
      const ips = [];
      for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) ips.push(`http://${i.address}:${PORT}`);
      return json(res, 200, { addresses: ips });
    }
    if (m === 'GET' && p === '/api/owner/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', ...SEC });
      res.write(': ok\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return;
    }
    if (m === 'POST' && (mm = /^\/api\/owner\/order\/(o[0-9a-f]+)\/status$/.exec(p))) {
      const body = await readBody(req), o = db.orders.find(x => x.id === mm[1]);
      if (!o) throw new HttpErr(404, 'Order not found.');
      if (NEXT[o.status] !== body.status) throw new HttpErr(409, 'That order already moved on. Refreshing.');
      o.status = body.status; o.updatedAt = Date.now(); save(); broadcast('change');
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && (mm = /^\/api\/owner\/table\/(\d+)\/free$/.exec(p))) {
      const open = openOrders(mm[1]);
      if (open.some(o => o.status !== 'served')) throw new HttpErr(409, 'Some orders are not delivered yet.');
      open.forEach(o => { o.status = 'closed'; o.updatedAt = Date.now(); });
      save(); broadcast('change'); return json(res, 200, { ok: true });
    }
    if (m === 'POST' && (mm = /^\/api\/owner\/table\/(\d+)\/regenerate$/.exec(p))) {
      if (!db.tables[mm[1]]) throw new HttpErr(404);
      db.tables[mm[1]] = newToken(); save(); broadcast('change'); return json(res, 200, { ok: true });
    }
    if (m === 'POST' && (mm = /^\/api\/owner\/request\/(r[0-9a-f]+)\/done$/.exec(p))) {
      const r = db.requests.find(x => x.id === mm[1]);
      if (!r) throw new HttpErr(404, 'Request not found.');
      r.done = true; save(); broadcast('change');
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/owner/pause') {
      const body = await readBody(req);
      db.paused = !!body.paused; save(); broadcast('change');
      return json(res, 200, { ok: true, paused: db.paused });
    }
    if (m === 'POST' && p === '/api/owner/soldout') {
      const body = await readBody(req);
      if (!MENU_BY_ID[body.id]) throw new HttpErr(400);
      db.soldOut = db.soldOut.filter(x => x !== body.id);
      if (body.out) db.soldOut.push(body.id);
      save(); broadcast('change'); return json(res, 200, { ok: true });
    }
  }
  throw new HttpErr(404, 'Not found.');
}

http.createServer((req, res) => {
  handle(req, res).catch(e => {
    if (res.headersSent) return res.end();
    if (e instanceof HttpErr) return json(res, e.code, { error: e.message || 'Error' });
    console.error(e); json(res, 500, { error: 'Server error' });
  });
}).listen(PORT, () => {
  console.log(`Doza Coffee is running on port ${PORT}`);
  console.log(`  Owner dashboard:  http://localhost:${PORT}/owner`);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  On your Wi-Fi:    http://${i.address}:${PORT}/owner`);
});
