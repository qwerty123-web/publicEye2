/* Public Eye server. Needs only Node.js 22.13 or newer: no npm install.
   Start:  node server.js      Settings: PORT, DEMO=0 (turns off demo accounts), DATA_DIR, PUBLIC_URL */
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), zlib = require('node:zlib');
let DatabaseSync; try { ({ DatabaseSync } = require('node:sqlite')); } catch { console.error('Please install Node.js 22.13 or newer from https://nodejs.org (you have ' + process.version + ').'); process.exit(1); }
const core = require('./public/core.js'), seed = require('./public/seed.js'), geo = require('./public/places.js');
const PORT = +process.env.PORT || 3000, DEMO = process.env.DEMO !== '0', DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), PUB = path.join(__dirname, 'public');

/* ---------- SQLite: one table per kind of record ---------- */
fs.mkdirSync(DIR, { recursive: true });
const sql = new DatabaseSync(path.join(DIR, 'public-eye.db')); sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL');
const st = {}; for (const c of core.COLLS) { sql.exec(`CREATE TABLE IF NOT EXISTS ${c} (id TEXT PRIMARY KEY, data TEXT NOT NULL)`); st[c] = { put: sql.prepare(`INSERT INTO ${c} VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`), del: sql.prepare(`DELETE FROM ${c} WHERE id=?`), all: sql.prepare(`SELECT data FROM ${c} ORDER BY rowid`) }; }
/* The audit trail can only grow. Changing or deleting a line is refused by the database itself (except the demo reset). */
if (!DEMO) sql.exec("CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'audit is append only'); END; CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'audit is append only'); END");
const store = { load: () => Object.fromEntries(core.COLLS.map(c => [c, st[c].all.all().map(r => JSON.parse(r.data))])), put: (c, o) => st[c].put.run(o.id, JSON.stringify(o)), del: (c, id) => st[c].del.run(id), begin: () => sql.exec('BEGIN'), commit: () => sql.exec('COMMIT'), rollback: () => sql.exec('ROLLBACK') };
const hash = p => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(p, s, 32).toString('hex'); };
const verify = (p, h) => { const [s, k] = h.split(':'); return crypto.timingSafeEqual(crypto.scryptSync(p, Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')); };
/* Without demo data the first start makes one admin account and the fare. Everything else is added in the app. */
function emptyStart({ now, hash }) {
  const { ADMIN_PHONE: phone, ADMIN_PASSWORD: pw } = process.env;
  if (!/^[5-9]\d{9}$/.test(phone || '') || (pw || '').length < 8) { console.error('First start without demo data: set ADMIN_PHONE (10 digits) and ADMIN_PASSWORD (8 or more characters).'); process.exit(1); }
  return { users: [{ id: 'U00001', role: 'admin', name: 'Admin', phone, pass: hash(pw), at: now }], settings: [{ id: 'main', helpline: '112' }], meta: [{ id: 'seq', user: 1, fare: 1 }],
    fares: [{ id: 'FARE-001', minFare: 40, minKm: 1.5, perKm: 20, nightTimes: 1.5, nightFrom: '22:00', nightTo: '05:30', luggage: 0, from: now, by: 'Admin', note: 'Starting rate, to be confirmed with the authority' }] };
}
const app = core.createCore({ store, geo, net: require('./public/roadnet.js'), demoDriverFirst: DEMO, seed: DEMO ? seed : emptyStart, hash, verify, demo: DEMO, digest: t => crypto.createHash('sha256').update(t).digest('hex') });
if (!DEMO && [...app._db.users.values()].some(u => u.phone === '5555500004' && !u.off && verify('demo123', u.pass))) console.warn('\nWARNING: this database still holds the sample accounts with the password demo123.\nDelete the data folder and set ADMIN_PHONE and ADMIN_PASSWORD, or turn those accounts off.\n');
function backup() { try { const d = path.join(DIR, 'backups'); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'backup-' + new Date().toISOString().slice(0, 10) + '.db'); if (!fs.existsSync(f)) sql.exec("VACUUM INTO '" + f.replace(/'/g, "''") + "'"); for (const x of fs.readdirSync(d).sort().slice(0, -7)) fs.unlinkSync(path.join(d, x)); } catch (e) { console.warn('Backup failed:', e.message); } }
backup(); setInterval(backup, 36e5).unref(); setInterval(() => { try { app.tick(); } catch (e) { console.error(e); } }, 3000).unref();

/* ---------- web ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const lan = () => { const a = Object.values(os.networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal).map(n => n.address); return a.find(x => x.startsWith('192.168.')) || a[0]; };
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org https://server.arcgisonline.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" };
const hits = new Map(); setInterval(() => hits.clear(), 6e4).unref();
const streams = new Set(); app.watch(rev => { for (const r of streams) r.write('data: ' + rev + '\n\n'); }); setInterval(() => { for (const r of streams) r.write(': ok\n\n'); }, 25e3).unref();
const send = (res, code, obj) => { const b = Buffer.from(JSON.stringify(obj)), head = { ...HEAD, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  if (b.length > 1400 && /\bgzip\b/.test(res.req.headers['accept-encoding'] || '')) return zlib.gzip(b, { level: 5 }, (e, z) => { res.writeHead(code, e ? head : { ...head, 'Content-Encoding': 'gzip' }); res.end(e ? b : z); }); res.writeHead(code, head); res.end(b); };
/* The app's own files: compressed once and kept in memory until the file changes. */
const FILES = new Map(), PACK = new Set(['.html', '.js', '.css', '.svg', '.webmanifest']);
async function fileOf(file) { const st = await fs.promises.stat(file); if (!st.isFile()) throw new Error('no file'); const tag = st.mtimeMs + ':' + st.size, hit = FILES.get(file); if (hit && hit.tag === tag) return hit; const raw = await fs.promises.readFile(file), x = { tag, raw, gz: PACK.has(path.extname(file)) ? zlib.gzipSync(raw, { level: 9 }) : null, etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url') + '"' }; FILES.set(file, x); return x; }
let secureUrl = null;
/* Place search beyond the app's own list: OpenStreetMap search (Photon, by Komoot), limited to Shivamogga.
   Only the typed words are sent, never the passenger's position, name or number. Answers are kept for an hour. */
const GEO = new Map();
async function geocode(q) {
  const key = q.toLowerCase(), hit = GEO.get(key); if (hit && Date.now() - hit.at < 36e5) return hit.list;
  const r = await fetch('https://photon.komoot.io/api/?limit=8&lat=13.93&lon=75.57&bbox=75.462,13.868,75.628,14.002&q=' + encodeURIComponent(q), { headers: { 'User-Agent': 'public-eye-demo/1.0' }, signal: AbortSignal.timeout(5000) });
  const j = await r.json(), list = (j.features || []).map(f => ({ name: f.properties.name || f.properties.street, street: f.properties.street, district: f.properties.district || f.properties.locality, city: f.properties.city, kind: f.properties.osm_value, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] })).filter(x => x.name && isFinite(x.lat));
  if (GEO.size > 500) GEO.clear(); GEO.set(key, { at: Date.now(), list }); return list;
}
const handle = (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/geocode' && req.method === 'POST') {
    const ip = req.socket.remoteAddress, n = (hits.get(ip) || 0) + 1; hits.set(ip, n); if (n > 1500) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
    let body = ''; req.on('data', b => { body += b; if (body.length > 2000) req.destroy(); });
    req.on('end', async () => { try { const q = String(JSON.parse(body || '{}').q || '').trim().slice(0, 80); send(res, 200, { ok: q.length < 3 ? [] : await geocode(q) }); } catch { send(res, 200, { ok: null }); } });
    return;
  }
  if (url.pathname === '/healthz') return send(res, 200, { ok: true, up: Math.round(process.uptime()) });
  if (url.pathname === '/api/events') { res.writeHead(200, { ...HEAD, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.write('data: ' + app.rev + '\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return; }
  if (url.pathname.startsWith('/api/')) {
    if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json')) return send(res, 405, { error: 'Use POST with JSON.' });
    const ip = req.socket.remoteAddress, n = (hits.get(ip) || 0) + 1; hits.set(ip, n); if (n > 1500) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
    let size = 0; const parts = []; req.on('data', b => { size += b.length; if (size > 9e6) { send(res, 413, { error: 'The photos are too large.' }); req.destroy(); } else parts.push(b); });
    req.on('end', () => { if (size > 9e6) return; try { const name = url.pathname.slice(5), args = parts.length ? JSON.parse(Buffer.concat(parts)) : {}, tok = (req.headers.authorization || '').replace(/^Bearer /, ''); const out = app.call(name, args, tok); if (name === 'boot') { out.lan = process.env.PUBLIC_URL || (lan() ? 'http://' + lan() + ':' + PORT : null); out.secure = secureUrl; } send(res, 200, { ok: out }); } catch (e) { if (!(e instanceof core.Err) && !(e instanceof SyntaxError)) console.error(e); send(res, e.code >= 400 && e.code < 600 ? e.code : e instanceof SyntaxError ? 400 : 500, { error: e instanceof core.Err ? e.message : 'Something went wrong. Try again.' }); } });
    return;
  }
  let p; try { p = decodeURIComponent(url.pathname); } catch { p = '/'; } if (p === '/') p = '/index.html'; const file = path.join(PUB, path.normalize(p));
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403, HEAD); return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEAD); return res.end(); }
  fileOf(file).then(x => { const head = { ...HEAD, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/vendor/') ? 'max-age=86400' : 'no-cache', ETag: x.etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === x.etag) { res.writeHead(304, head); return res.end(); } const gz = x.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) head['Content-Encoding'] = 'gzip'; res.writeHead(200, { ...head, 'Content-Length': (gz ? x.gz : x.raw).length }); res.end(req.method === 'HEAD' ? undefined : gz ? x.gz : x.raw);
  }).catch(() => { res.writeHead(404, { ...HEAD, 'Content-Type': 'text/plain' }); res.end('Not found'); });
};
const server = http.createServer(handle);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { for (const r of streams) r.end(); server.close(); try { sql.close(); } catch { } process.exit(0); });
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Close the other window, or run with another PORT.` : e.message); process.exit(1); });
/* Phones share their location only over https. A self-signed certificate for this laptop's Wi-Fi address is made
   once with OpenSSL (it comes with Git for Windows) and kept in the data folder. The phone warns the first time:
   tap Advanced, then Proceed. Turn it off with HTTPS=0. */
const HTTPS_PORT = +process.env.HTTPS_PORT || PORT + 443;
function startHttps() {
  if (process.env.HTTPS === '0') return;
  const key = path.join(DIR, 'tls-key.pem'), cert = path.join(DIR, 'tls-cert.pem'), made = path.join(DIR, 'tls-for.txt'), ip = lan() || '127.0.0.1';
  try {
    if (!fs.existsSync(key) || !fs.existsSync(cert) || (fs.existsSync(made) ? fs.readFileSync(made, 'utf8') : '') !== ip) {
      require('node:child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825', '-keyout', key, '-out', cert, '-subj', '/CN=Public Eye', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:' + ip], { stdio: 'ignore' });
      fs.writeFileSync(made, ip);
    }
    const tls = require('node:https').createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, handle);
    tls.on('error', e => console.warn('  Secure address not started: ' + (e.code === 'EADDRINUSE' ? 'port ' + HTTPS_PORT + ' is busy.' : e.message)));
    tls.listen(HTTPS_PORT, () => { secureUrl = 'https://' + (lan() || 'localhost') + ':' + HTTPS_PORT; console.log(`  Phones, with location:     ${secureUrl}\n  (The phone warns once: tap Advanced, then Proceed.)\n`); });
  } catch { console.log('  Install Git for Windows or OpenSSL to get an https address, so phones can share their location.\n'); }
}
server.listen(PORT, () => { console.log(`\n  Public Eye is running\n\n  On this laptop:            http://localhost:${PORT}`); if (lan()) console.log(`  On phones (same Wi-Fi):    http://${lan()}:${PORT}`); console.log(DEMO ? '\n  Demo accounts are ON. Password for all of them: demo123\n' : '\n  Demo accounts are off.\n'); startHttps(); });
