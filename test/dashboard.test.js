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
