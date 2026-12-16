import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { riskModel, portfolioRisk } from '../src/lib/riskmodel.js';
import { createDashboard } from '../src/dashboard.js';

const series = (seed, beta = 1) => { let p = 100, b = 100, out = []; let x = seed;
  for (let i = 0; i < 300; i++) { x = (x * 9301 + 49297) % 233280; const m = (x / 233280 - 0.5) * 0.04; b *= 1 + m; p *= 1 + beta * m + ((i * seed) % 7 - 3) * 0.0005;
    out.push({ openTime: i * 4 * 3600e3, close: p, bclose: b }); } return out; };

test('risk model: beta, correlation and portfolio risk', () => {
  const s = series(7, 1.5);
  const m = riskModel({ BTCUSDT: s.map(c => ({ openTime: c.openTime, close: c.bclose })), SOLUSDT: s });
  assert.equal(m.coins.BTCUSDT.betaToBench, 1);
  assert.ok(m.coins.SOLUSDT.betaToBench > 1.3 && m.coins.SOLUSDT.betaToBench < 1.7);
  assert.ok(m.corr.BTCUSDT.SOLUSDT > 0.9);
  const same = portfolioRisk(m, { BTCUSDT: 100, SOLUSDT: 100 }, 1000);
  const hedged = portfolioRisk(m, { BTCUSDT: 100, SOLUSDT: -100 }, 1000);
  assert.ok(same.dailyRiskUsdt > hedged.dailyRiskUsdt);
  assert.equal(same.warnings.length, 1);
  assert.equal(Object.values(same.contributionPct).reduce((a, b) => a + b, 0), 100);
});

test('dashboard: needs a password, serves data read-only, locks out guessing', async () => {
  assert.throws(() => createDashboard({ dir: '.', password: 'short' }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-'));
  fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ time: new Date().toISOString(), mode: 'live', equity: 26, equityPeak: 27, positions: [] }));
  fs.writeFileSync(path.join(dir, 'decisions.jsonl'), JSON.stringify({ decision: 'HOLD', reason: '<script>x</script>' }) + '\n');
  const srv = createDashboard({ dir, password: 'correct horse' }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const auth = pw => ({ Authorization: 'Basic ' + Buffer.from('u:' + pw).toString('base64') });
  try {
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/api/all')).status, 401);
    const ok = await fetch(base + '/api/all', { headers: auth('correct horse') });
    assert.equal(ok.status, 200);
    const d = await ok.json();
    assert.equal(d.status.equity, 26);
    assert.equal(d.decisions[0].reason, '<script>x</script>'); // raw in JSON; the page escapes it
    assert.equal((await fetch(base + '/api/all', { method: 'POST', headers: auth('correct horse') })).status, 405);
    assert.equal((await fetch(base + '/api/report?day=../../etc', { headers: auth('correct horse') })).status, 400);
    for (let i = 0; i < 10; i++) await fetch(base + '/', { headers: auth('wrong') });
    assert.equal((await fetch(base + '/', { headers: auth('correct horse') })).status, 429);
  } finally { srv.close(); }
});

test('dashboard: bucket mirror copies records and listed reports only', async () => {
  const { bucketMirror } = await import('../src/dashboard.js');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-'));
  const files = { 'p/status.json': '{"equity":1}', 'p/journal.jsonl': '{"event":"OPEN"}\n', 'p/reports/index.json': '["2026-12-15","../x"]', 'p/reports/2026-12-15.md': '# r' };
  const gets = [];
  const store = { get: async k => { gets.push(k); return files[k] ?? null; } };
  const pull = bucketMirror(store, 'p', dir, { everyMs: 60e3 });
  await pull(); await pull();
  assert.equal(fs.readFileSync(path.join(dir, 'status.json'), 'utf8'), '{"equity":1}');
  assert.equal(fs.readFileSync(path.join(dir, 'reports', '2026-12-15.md'), 'utf8'), '# r');
  assert.ok(!gets.some(k => k.includes('..')), 'bad report names are ignored');
  assert.equal(gets.filter(k => k === 'p/status.json').length, 1, 'throttled to once a minute');
});

test('dashboard: separate app without password stays locked', async () => {
  const { startDashboard } = await import('../src/dashboard.js');
  const srv = startDashboard({ dir: '.', port: 0, password: '', lockedIfNoPassword: true, log: () => {} });
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await fetch(base + '/api/all')).status, 503);
  assert.equal((await fetch(base + '/health')).status, 200);
  srv.close();
});

test('dashboard: first-visit setup sets a hashed password once, only inside the window', async () => {
  const http = await import('node:http'), os = await import('node:os'), fsm = await import('node:fs'), pathm = await import('node:path');
  const { bucketApp } = await import('../src/dashboard.js');
  const files = {};
  const store = { get: async k => files[k] ?? null, put: async (k, v) => { files[k] = v; } };
  const dir = fsm.mkdtempSync(pathm.join(os.tmpdir(), 'setup-'));
  const start = async (setupUntil) => {
    const h = await bucketApp({ store, prefix: 'p', dir, setupUntil, log: () => {} });
    const srv = http.createServer(h).listen(0); await new Promise(r => srv.once('listening', r));
    return { srv, base: `http://127.0.0.1:${srv.address().port}` };
  };
  const closed = await start(Date.now() - 1);
  assert.equal((await fetch(closed.base + '/')).status, 503);
  closed.srv.close();

  const { srv, base } = await start(Date.now() + 60e3);
  assert.match(await (await fetch(base + '/')).text(), /비밀번호 정하기/);
  const post = (pw, pw2) => fetch(base + '/setup', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ pw, pw2 }) });
  assert.equal((await post('short', 'short')).status, 400);
  assert.equal((await post('correct horse', 'different!!')).status, 400);
  assert.equal((await post('correct horse', 'correct horse')).status, 200);
  assert.ok(!files['p/dashboard-auth.json'].includes('correct horse'), 'only a hash is stored');
  assert.equal((await post('another pass', 'another pass')).status, 405, 'setup cannot run twice');
  const auth = pw => ({ headers: { authorization: 'Basic ' + Buffer.from('me:' + pw).toString('base64') } });
  assert.equal((await fetch(base + '/', auth('wrong pass'))).status, 401);
  assert.equal((await fetch(base + '/', auth('correct horse'))).status, 200);
  srv.close();

  const again = await start(Date.now() + 60e3); // restart: loads the hash from the bucket
  assert.equal((await fetch(again.base + '/', auth('correct horse'))).status, 200);
  assert.equal((await fetch(again.base + '/')).status, 401);
  again.srv.close();
});

test('dashboard: Binance proxy allows only public read endpoints', async () => {
  const { proxyBinance } = await import('../src/dashboard.js');
  const calls = [];
  const fake = async u => { calls.push(u); return { ok: true, status: 200, text: async () => '[]' }; };
  const out = [];
  const send = (res, code, body) => out.push([code, body]);
  await proxyBinance(new URL('http://x/bapi/fapi/v1/klines?symbol=SOLUSDT&interval=4h&limit=2'), null, send, fake);
  await proxyBinance(new URL('http://x/bapi/fapi/v1/order?symbol=SOLUSDT'), null, send, fake);
  await proxyBinance(new URL('http://x/bapi/fapi/v2/account'), null, send, fake);
  await proxyBinance(new URL('http://x/bapi/futures/data/openInterestHist?symbol=SOLUSDT&period=5m&limit=49'), null, send, fake);
  assert.deepEqual(out.map(o => o[0]), [200, 404, 404, 200]);
  assert.deepEqual(calls, ['https://fapi.binance.com/fapi/v1/klines?symbol=SOLUSDT&interval=4h&limit=2', 'https://fapi.binance.com/futures/data/openInterestHist?symbol=SOLUSDT&period=5m&limit=49']);
});

test('dashboard: home-screen icon and manifest are public, data stays locked', async () => {
    const srv = createDashboard({ dir: '/nonexistent', password: 'abcdefgh123' });
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const icon = await fetch(base + '/apple-touch-icon.png');
  assert.equal(icon.status, 200); assert.equal(icon.headers.get('content-type'), 'image/png');
  assert.ok((await icon.arrayBuffer()).byteLength > 1000);
  const m = await (await fetch(base + '/manifest.webmanifest')).json();
  assert.equal(m.name, '트레이딩 데스크'); assert.equal(m.icons.length, 2);
  assert.equal((await fetch(base + '/api/all')).status, 401);
  srv.closeAllConnections?.(); srv.close();
});

test('dashboard remembers a logged-in device with a signed cookie', async () => {
  const { deviceToken, deviceIssued } = await import('../src/dashboard.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-dev-'));
  const srv = createDashboard({ dir, password: 'correct-horse-1' });
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const basic = pw => ({ authorization: 'Basic ' + Buffer.from('u:' + pw).toString('base64') });
  try {
    // password login sets a long-lived, HttpOnly, Secure cookie
    const r1 = await fetch(base + '/api/all', { headers: basic('correct-horse-1') });
    assert.equal(r1.status, 200);
    const set = r1.headers.get('set-cookie') || '';
    assert.match(set, /^qd_dev=\d{13}\.[A-Za-z0-9_-]{43}; Max-Age=31536000; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    const cookie = set.split(';')[0];
    // next visit: cookie alone is enough, no re-issue within a day
    const r2 = await fetch(base + '/api/all', { headers: { cookie } });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('set-cookie'), null);
    // tampered, forged, expired cookies are rejected
    const bad = cookie.slice(0, -2) + (cookie.endsWith('AA') ? 'BB' : 'AA');
    assert.equal((await fetch(base + '/api/all', { headers: { cookie: bad } })).status, 401);
    const other = 'qd_dev=' + deviceToken(Buffer.from('wrong-key'));
    assert.equal((await fetch(base + '/api/all', { headers: { cookie: other } })).status, 401);
    const key = Buffer.from('k');
    const old = Date.now() - 366 * 86400e3;
    assert.equal(deviceIssued(key, 'qd_dev=' + deviceToken(key, old)), 0);
    assert.ok(deviceIssued(key, 'a=1; qd_dev=' + deviceToken(key)) > 0);
    // a password change invalidates remembered devices
    const srv2 = createDashboard({ dir, password: 'a-new-password-2' });
    await new Promise(r => srv2.listen(0, r));
    const r3 = await fetch(`http://127.0.0.1:${srv2.address().port}/api/all`, { headers: { cookie } });
    assert.equal(r3.status, 401);
    srv2.closeAllConnections?.(); srv2.close();
    // wrong password still fails
    assert.equal((await fetch(base + '/api/all', { headers: basic('nope-nope-nope') })).status, 401);
  } finally { srv.closeAllConnections?.(); srv.close(); }
});
