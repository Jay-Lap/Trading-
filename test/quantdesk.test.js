// Runs QuantDesk's own suites (browser scripts are plain globals, so they are joined in a vm like its README says)
// plus the Python companion tests. Network-free.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const dir = new URL('../quantdesk/', import.meta.url).pathname;
const join = files => files.map(f => fs.readFileSync(dir + f, 'utf8')).join('\n');
const run = files => {
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    vm.runInNewContext(join(files), { require: createRequire(dir + 'x.js'), console: { log() {} }, Date, Math, JSON, Map, Set, Number, String, Array, Object, Promise, Error });
  } finally { process.chdir(cwd); }
};

test('quantdesk: engine (A~E simulator)', () => run(['engine.js', 'test.js']));
test('quantdesk: quant lab (liquidations, allocation)', () => run(['engine.js', 'quant.js', 'test_quant.js']));
test('quantdesk: factor model', () => run(['engine.js', 'factors.js', 'test_factors.js']));
test('quantdesk: radar (correlation, beta)', () => run(['radar.js', 'test_radar.js']));
test('quantdesk: intraday session bars', () => { execFileSync('node', ['test_products.js'], { cwd: dir }); });

let py = null;
try { execFileSync('python3', ['--version']); py = 'python3'; } catch { /* no python here */ }
test('quantdesk: python companion (markets, free extras)', { skip: !py && 'python3 없음' }, () => {
  for (const f of ['test_markets.py', 'test_extras.py', 'test_barra.py']) execFileSync(py, [f], { cwd: dir, stdio: 'pipe', env: { PATH: process.env.PATH } });
});
test('quantdesk: bridge is off unless QD_ENABLED=1', async () => {
  const { routeQuantDesk } = await import('../src/quantdesk/bridge.mjs');
  const old = process.env.QD_ENABLED; delete process.env.QD_ENABLED;
  assert.equal(await routeQuantDesk({ method: 'GET', headers: {} }, {}, new URL('http://x/quant'), () => {}, ''), false);
  if (old != null) process.env.QD_ENABLED = old;
});
