// DASHBOARD — a read-only web page to check the bot from a phone or PC.
// It only READS files the bot writes (status.json, decisions/sentiment/journal .jsonl, reports/*.md).
// It has no buttons that trade, never touches API keys, and refuses to start without a password.
// Standalone: DASHBOARD_PASSWORD=... npm run dashboard -- data/live      (default port 8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { routeQuantDesk } from './quantdesk/bridge.mjs';

const MAX_FAILS = 10, LOCK_MS = 15 * 60e3;

function tailJsonl(file, n) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  return lines.slice(-n).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function collect(dir, { startEquity = null, stopDrawdownPct = 35 } = {}) {
  const status = readJson(path.join(dir, 'status.json'));
  const state = readJson(path.join(dir, 'state.json')) ?? {};
  const rm = state.riskModel ? { time: state.riskModel.time, days: state.riskModel.days, coins: state.riskModel.coins, corr: state.riskModel.corr } : null;
  const repDir = path.join(dir, 'reports');
  const reports = fs.existsSync(repDir) ? fs.readdirSync(repDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse().slice(0, 60).map(f => f.slice(0, 10)) : [];
  const journal = tailJsonl(path.join(dir, 'journal.jsonl'), 400).map(t => ({
    time: t.time, event: t.event, symbol: t.symbol, side: t.side, qty: t.qty, price: t.price, entry: t.entry, pnl: t.pnl, fee: t.fee, reason: t.reason,
  }));
  const decisions = tailJsonl(path.join(dir, 'decisions.jsonl'), 120).map(d => ({
    time: d.time, symbol: d.symbol, decision: d.decision, want: d.want, price: d.price, conviction: d.conviction, adx: d.adx, reason: d.reason, votes: d.votes,
  }));
  const sentiment = tailJsonl(path.join(dir, 'sentiment.jsonl'), 120);
  return { now: new Date().toISOString(), status, riskModel: rm, reports, journal, decisions, sentiment, startEquity, stopDrawdownPct };
}

// Separate dashboard app: copy the bot's files from the bucket into a local folder (at most once a minute).
// The dashboard app never holds exchange keys — only read access to the records the bot uploads.
export function bucketMirror(store, prefix, dir, { everyMs = 60e3 } = {}) {
  let last = 0, running = null;
  const pull = async () => {
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
    for (const f of ['status.json', 'state.json', 'journal.jsonl', 'decisions.jsonl', 'sentiment.jsonl']) {
      const body = await store.get(`${prefix}/${f}`).catch(() => null);
      if (body != null) fs.writeFileSync(path.join(dir, f), body);
    }
    let days = [];
    try { days = JSON.parse(await store.get(`${prefix}/reports/index.json`) || '[]'); } catch { /* none yet */ }
    for (const d of days.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(-60)) {
      const p = path.join(dir, 'reports', `${d}.md`);
      if (fs.existsSync(p)) continue;
      const body = await store.get(`${prefix}/reports/${d}.md`).catch(() => null);
      if (body != null) fs.writeFileSync(p, body);
    }
  };
  return async () => {
    if (Date.now() - last < everyMs) return running;
    last = Date.now();
    running = pull().catch(() => {});
    return running;
  };
}

// Password stored as salted scrypt hash (never the password itself).
export function hashPassword(pw, salt = crypto.randomBytes(16)) {
  return { salt: salt.toString('hex'), hash: crypto.scryptSync(pw, salt, 32).toString('hex') };
}
export function checkHashed(rec, pw) {
  try { return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(rec.salt, 'hex'), 32), Buffer.from(rec.hash, 'hex')); } catch { return false; }
}

// Same-origin fallback for the market tabs when the browser cannot reach Binance directly.
// Public, read-only endpoints only; nothing signed, no keys.
const BAPI = /^\/bapi(\/fapi\/v1\/(time|exchangeInfo|klines|ticker\/24hr|premiumIndex|openInterest)|\/futures\/data\/(openInterestHist|globalLongShortAccountRatio|topLongShortPositionRatio))$/;
const bcache = new Map();
export async function proxyBinance(url, res, send, fetchImpl = globalThis.fetch) {
  const m = BAPI.exec(url.pathname);
  if (!m || url.search.length > 300) return send(res, 404, '허용되지 않은 경로');
  const target = `https://fapi.binance.com${m[1]}${url.search}`;
  const ttl = m[1].includes('exchangeInfo') ? 10 * 60e3 : m[1].includes('ticker/24hr') || m[1].includes('premiumIndex') ? 15e3 : 3e3;
  const hit = bcache.get(target);
  if (hit && Date.now() - hit.at < ttl) return send(res, hit.status, hit.body, 'application/json; charset=utf-8');
  try {
    const r = await fetchImpl(target, { signal: AbortSignal.timeout(10000) });
    const body = await r.text();
    if (r.ok) { bcache.set(target, { at: Date.now(), status: r.status, body }); if (bcache.size > 500) bcache.delete(bcache.keys().next().value); }
    return send(res, r.status, body, 'application/json; charset=utf-8');
  } catch { return send(res, 502, '{"msg":"바이낸스 연결 실패"}', 'application/json; charset=utf-8'); }
}

export function createDashboard(opts) { return http.createServer(createHandler(opts)); }

// "Remember this device": signed cookie (issued-at + HMAC). The key comes from the password itself,
// so changing the password logs out every remembered device. Nothing is stored on the server.
const DEVICE_COOKIE = 'qd_dev', DEVICE_DAYS = 365, DAY = 86400e3;
export function deviceToken(key, issued = Date.now()) {
  return `${issued}.${crypto.createHmac('sha256', key).update(`qd-device:${issued}`).digest('base64url')}`;
}
export function deviceIssued(key, cookieHeader = '', now = Date.now()) {
  const m = new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE}=(\\d{13})\\.([A-Za-z0-9_-]{43})(?:;|$)`).exec(cookieHeader);
  if (!m || !key) return 0;
  const issued = Number(m[1]);
  if (issued > now + 60e3 || now - issued > DEVICE_DAYS * DAY) return 0;
  const want = Buffer.from(deviceToken(key, issued).split('.')[1]), got = Buffer.from(m[2]);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? issued : 0;
}

export function createHandler({ dir, password, verify = null, deviceKey = null, startEquity = null, stopDrawdownPct = 35, beforeRead = null, staleMinutes = 3 }) {
  if (!verify && (!password || password.length < 8)) throw new Error('DASHBOARD_PASSWORD(8자 이상)가 없어서 대시보드를 켜지 않습니다');
  const want = password ? crypto.createHash('sha256').update(password).digest() : null;
  const ok = verify ?? (pw => crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), want));
  const devKey = deviceKey ?? (password ? crypto.createHash('sha256').update(`qd-device-key:${password}`).digest() : null);
  const fails = new Map(); // ip -> { n, until }
  const html = fs.readFileSync(new URL('./dashboard.html', import.meta.url), 'utf8');
  // Home-screen icon + web app manifest: public (no data in them), so phones can fetch them without the login.
  const ICONS = Object.fromEntries([180, 192, 512].map(n => [`/icon-${n}.png`, fs.readFileSync(new URL(`./dashboard/icons/icon-${n}.png`, import.meta.url))]));
  ICONS['/apple-touch-icon.png'] = ICONS['/apple-touch-icon-precomposed.png'] = ICONS['/icon-180.png'];
  const MANIFEST = JSON.stringify({ name: '트레이딩 데스크', short_name: '트레이딩', start_url: '/', display: 'standalone', background_color: '#0A0E14', theme_color: '#0A0E14',
    icons: [192, 512].map(n => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })) });
  const JS = Object.fromEntries(['common', 'live', 'board', 'risklab', 'factors'].map(n => [n, fs.readFileSync(new URL(`./dashboard/${n}.js`, import.meta.url), 'utf8')]));

  // Returns 'password' | 'device' | false. A remembered device skips the login prompt.
  const authed = (req) => {
    const h = req.headers.authorization || '';
    if (h.startsWith('Basic ')) {
      const pw = Buffer.from(h.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':');
      if (ok(pw)) return 'password';
    }
    return deviceIssued(devKey, req.headers.cookie || '') ? 'device' : false;
  };
  const remember = (req, res) => { // issue on password login, renew once a day so an active device never expires
    if (!devKey) return;
    const issued = deviceIssued(devKey, req.headers.cookie || '');
    if (issued && Date.now() - issued < DAY) return;
    res.setHeader('Set-Cookie', `${DEVICE_COOKIE}=${deviceToken(devKey)}; Max-Age=${DEVICE_DAYS * 86400}; Path=/; HttpOnly; Secure; SameSite=Lax`);
  };
  const send = (res, code, body, type = 'text/plain; charset=utf-8', extra = {}) => {
    res.writeHead(code, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://fapi.binance.com wss://fstream.binance.com; frame-ancestors 'none'", ...extra,
    });
    res.end(body);
  };

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return send(res, 200, 'ok');
      if (req.method === 'GET' && ICONS[url.pathname]) return send(res, 200, ICONS[url.pathname], 'image/png', { 'Cache-Control': 'public, max-age=604800' });
      if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') return send(res, 200, MANIFEST, 'application/manifest+json; charset=utf-8', { 'Cache-Control': 'public, max-age=86400' });
      if (req.method !== 'GET') return send(res, 405, '읽기 전용입니다');
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const f = fails.get(ip);
      if (f && f.until > Date.now()) return send(res, 429, '비밀번호를 너무 많이 틀렸습니다. 15분 뒤 다시 시도하세요.');
      if (!authed(req)) {
        if (req.headers.authorization?.startsWith('Basic ')) {
          const n = (f?.n ?? 0) + 1;
          fails.set(ip, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
        }
        return send(res, 401, '로그인이 필요합니다', 'text/plain; charset=utf-8', { 'WWW-Authenticate': 'Basic realm="trading-bot", charset="UTF-8"' });
      }
      fails.delete(ip);
      remember(req, res);
      if (await routeQuantDesk(req, res, url, send, html)) return; // QuantDesk (only when QD_ENABLED=1)
      if (url.pathname === '/') return send(res, 200, html, 'text/html; charset=utf-8');
      if (url.pathname.startsWith('/bapi/')) return proxyBinance(url, res, send);
      const js = /^\/js\/(common|live|board|risklab|factors)\.js$/.exec(url.pathname);
      if (js) return send(res, 200, JS[js[1]], 'text/javascript; charset=utf-8');
      if (beforeRead && url.pathname.startsWith('/api/')) await beforeRead();
      if (url.pathname === '/api/all') return send(res, 200, JSON.stringify({ ...collect(dir, { startEquity, stopDrawdownPct }), staleMinutes }), 'application/json; charset=utf-8');
      if (url.pathname === '/api/report') {
        const day = url.searchParams.get('day') || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return send(res, 400, '날짜 형식 오류');
        const p = path.join(dir, 'reports', `${day}.md`);
        return fs.existsSync(p) ? send(res, 200, fs.readFileSync(p, 'utf8')) : send(res, 404, '보고서 없음');
      }
      return send(res, 404, '없는 주소');
    } catch (e) {
      return send(res, 500, '오류');
    }
  };
}

// Started by the bot itself when DASHBOARD_PORT and DASHBOARD_PASSWORD are set. Never throws into the bot.
export function startDashboard({ dir, port, password, startEquity, stopDrawdownPct, log = console.log, beforeRead = null, staleMinutes = 3, lockedIfNoPassword = false }) {
  try {
    if (lockedIfNoPassword && !(password?.length >= 8)) {
      // Separate app without a password yet: answer, but show nothing.
      const srv = http.createServer((req, res) => {
        res.writeHead(req.url === '/health' ? 200 : 503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.url === '/health' ? 'ok' : '잠겨 있음: 비밀번호(DASHBOARD_PASSWORD, 8자 이상)를 설정하면 열립니다.');
      });
      srv.listen(port, () => log(`대시보드 잠김 (비밀번호 미설정): 포트 ${port}`));
      return srv;
    }
    const srv = createDashboard({ dir, password, startEquity, stopDrawdownPct, beforeRead, staleMinutes });
    srv.on('error', e => log(`대시보드 오류 (매매와 무관): ${e.message}`));
    srv.listen(port, () => log(`대시보드 켜짐: 포트 ${port} (보기 전용, 비밀번호 필요)`));
    return srv;
  } catch (e) { log(`대시보드 시작 안 함: ${e.message}`); return null; }
}

const SETUP_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>대시보드 비밀번호 정하기</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f7f9;color:#111;display:flex;justify-content:center;padding:40px 16px}form{background:#fff;padding:24px;border-radius:12px;max-width:360px;width:100%;box-shadow:0 1px 4px #0002}
input,button{width:100%;box-sizing:border-box;padding:12px;margin:6px 0 12px;font-size:16px;border:1px solid #ccc;border-radius:8px}button{background:#111;color:#fff;border:0}p{font-size:14px;color:#555}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}form{background:#1c1c1e}input{background:#2c2c2e;color:#eee;border-color:#444}button{background:#eee;color:#111}p{color:#aaa}}</style></head>
<body><form method="post" action="/setup"><h2>비밀번호 정하기</h2><p>처음 한 번만 나오는 화면입니다. 8자 이상으로 정하세요. 정한 뒤에는 이 화면이 사라지고, 로그인할 때 아이디는 아무거나, 비밀번호는 지금 정한 것을 쓰면 됩니다.</p>
<label>비밀번호<input type="password" name="pw" minlength="8" maxlength="200" required autocomplete="new-password"></label>
<label>한 번 더<input type="password" name="pw2" minlength="8" maxlength="200" required autocomplete="new-password"></label><button>저장</button></form></body></html>`;

// Separate app: password comes from the env, or from a hash in the bucket, or — only inside a setup window
// (DASHBOARD_SETUP_UNTIL, ms) and only once — is chosen on the first visit.
export async function bucketApp({ store, prefix, dir, envPassword, setupUntil = 0, startEquity, stopDrawdownPct, log = console.log }) {
  const authKey = `${prefix}/dashboard-auth.json`;
  const base = { dir, startEquity, stopDrawdownPct, beforeRead: bucketMirror(store, prefix, dir), staleMinutes: 12 };
  let rec = null;
  try { rec = JSON.parse((await store.get(authKey)) || 'null'); } catch { rec = null; }
  const make = () => envPassword?.length >= 8 ? createHandler({ ...base, password: envPassword })
    : rec ? createHandler({ ...base, verify: pw => checkHashed(rec, pw), deviceKey: crypto.createHash('sha256').update(`qd-device-key:${rec.salt}:${rec.hash}`).digest() }) : null;
  let handler = make();
  const plain = (res, code, msg, type = 'text/plain; charset=utf-8') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'" });
    res.end(msg);
  };
  return async (req, res) => {
    if (handler) return handler(req, res);
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') return plain(res, 200, 'ok');
    if (Date.now() > setupUntil) return plain(res, 503, '잠겨 있음: 비밀번호가 아직 없습니다. 비밀번호 설정 시간이 지났습니다.');
    if (req.method === 'GET') return plain(res, 200, SETUP_HTML, 'text/html; charset=utf-8');
    if (req.method !== 'POST' || url.pathname !== '/setup') return plain(res, 405, '허용되지 않음');
    let body = '';
    for await (const ch of req) { body += ch; if (body.length > 2048) return plain(res, 413, '너무 김'); }
    const f = new URLSearchParams(body), pw = f.get('pw') || '', pw2 = f.get('pw2') || '';
    if (pw.length < 8 || pw.length > 200) return plain(res, 400, '비밀번호는 8자 이상이어야 합니다. 뒤로 가서 다시 해 주세요.');
    if (pw !== pw2) return plain(res, 400, '두 비밀번호가 다릅니다. 뒤로 가서 다시 해 주세요.');
    let existing = null;
    try { existing = await store.get(authKey); } catch { return plain(res, 503, '저장소 오류. 잠시 뒤 다시 해 주세요.'); }
    if (existing || handler) return plain(res, 409, '이미 비밀번호가 정해져 있습니다.');
    const r = hashPassword(pw);
    await store.put(authKey, JSON.stringify({ ...r, created: new Date().toISOString() }));
    rec = r; handler = make();
    log('대시보드 비밀번호가 설정됨 (값은 저장하지 않음)');
    return plain(res, 200, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><p style="font-family:system-ui;padding:24px">✅ 저장했습니다. <a href="/">여기</a>를 누르면 로그인 창이 뜹니다. 아이디는 아무거나, 비밀번호는 방금 정한 것.</p>', 'text/html; charset=utf-8');
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DASHBOARD_PORT || process.env.PORT || 8080);
  const common = { startEquity: Number(process.env.START_EQUITY) || null, stopDrawdownPct: Number(process.env.STOP_DRAWDOWN_PCT || 35) };
  const prefix = process.env.DASHBOARD_BUCKET_PREFIX;
  if (prefix) {
    const { S3Store } = await import('./lib/s3.js');
    const store = S3Store.fromEnv();
    if (!store) { console.error('버킷 설정(S3 환경변수)이 없습니다'); process.exit(1); }
    const h = await bucketApp({ store, prefix, dir: path.resolve('data/mirror'), envPassword: process.env.DASHBOARD_PASSWORD,
      setupUntil: Number(process.env.DASHBOARD_SETUP_UNTIL) || 0, ...common });
    http.createServer((q, r) => h(q, r).catch(() => { try { r.writeHead(500); r.end('오류'); } catch { /* closed */ } })).listen(port, () => console.log(`대시보드 켜짐: 포트 ${port}`));
  } else {
    startDashboard({ ...common, port, password: process.env.DASHBOARD_PASSWORD, dir: path.resolve(process.argv[2] || 'data/live') });
  }
}
