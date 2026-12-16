import test from 'node:test';
import assert from 'node:assert/strict';
import { perfStats, perfMarkdown } from '../src/lib/perf.js';
import { lookahead, montecarlo, montecarloTiers } from '../src/quant.js';
import { sizePosition } from '../src/bots/risk.js';
import { BASE } from '../src/research.js';
import { filters } from './helpers.js';

// Trending random walk on 4h bars so the committee actually trades.
function walk(n = 1600, seed = 3) {
  let x = seed, p = 100;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  return Array.from({ length: n }, (_, i) => {
    const drift = Math.sin(i / 120) * 0.004;
    const o = p; p = o * (1 + drift + (rnd() - 0.5) * 0.02);
    return { openTime: i * 14400e3, closeTime: i * 14400e3 + 14400e3 - 1, open: o, close: p,
      high: Math.max(o, p) * (1 + rnd() * 0.01), low: Math.min(o, p) * (1 - rnd() * 0.01), volume: 100 };
  });
}

test('perfStats: return, drawdown, monthly and trade stats', () => {
  const day = 864e5, t0 = Date.parse('2026-01-01T12:00:00Z');
  const eq = [100, 110, 99, 120, 120];
  const s = perfStats(eq.map((e, i) => ({ t: t0 + i * day, equity: e })), [{ pnl: 10 }, { pnl: -5 }, { pnl: -5 }, { pnl: 20 }], { minDays: 3 });
  assert.equal(s.returnPct, 20);
  assert.equal(s.maxDrawdownPct, 10);
  assert.equal(s.winRatePct, 50);
  assert.equal(s.profitFactor, 3);
  assert.equal(s.worstLosingStreak, 2);
  assert.ok(s.sharpe > 0 && s.sortino > 0);
  assert.deepEqual(Object.keys(s.monthly), ['2026-01']);
  assert.match(perfMarkdown(s), /성과 지표/);
});

test('perfStats: hides Sharpe until enough days', () => {
  const s = perfStats([{ t: 0, equity: 10 }, { t: 864e5, equity: 11 }], []);
  assert.equal(s.enoughDays, false);
  assert.match(perfMarkdown(s), /30일 이상 쌓이면/);
});

test('lookahead: changing future candles never changes past trades', () => {
  const c = walk();
  const r = lookahead(c, { ...BASE }, filters, [0.6, 0.8]);
  assert.ok(r.res.some(x => x.tradesBefore > 0), 'synthetic data should produce trades');
  assert.equal(r.ok, true, JSON.stringify(r.res));
});

test('montecarlo: deterministic summary with sensible ordering', () => {
  const trades = Array.from({ length: 40 }, (_, i) => ({ pnlPct: i % 3 === 0 ? 5 : -2, ctx: { stopPct: 3 } }));
  const a = montecarlo(trades, { runs: 500 }), b = montecarlo(trades, { runs: 500 });
  assert.deepEqual(a, b);
  assert.ok(a.returnPct.worst5 <= a.returnPct.median && a.returnPct.median <= a.returnPct.best5);
  const t = montecarloTiers(trades, { start: 25, runs: 500 });
  assert.ok(t.chanceReach50Pct >= 0 && t.chanceHitStopRulePct <= 100);
});

test('risk: volatility scaling is off unless configured', () => {
  const sig = { price: 100, stop: 92 }; // 8% stop
  const cfg = { leverage: 3, riskPerTradePct: 2, maxNotionalUsdt: 1e9, maxStopPct: 6 };
  assert.equal(sizePosition({ signal: sig, equity: 1000, filters, cfg }).ok, false);
  const z = sizePosition({ signal: sig, equity: 1000, filters, cfg: { ...cfg, volScaleUpToPct: 10, volScalePower: 1 } });
  assert.equal(z.ok, true);
  assert.ok(Math.abs(z.riskUsdt - 20 * 6 / 8) < 0.05);
});

test('factors: recovers loadings on synthetic data and risk scales with size', async () => {
  const { alignReturns, buildFactors, bookRisk, historicalVaR } = await import('../src/dashboard/factors.js');
  let x = 5; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.04;
  const n = 260, syms = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'AAAUSDT', 'BBBUSDT', 'CCCUSDT', 'DDDUSDT'];
  const px = Object.fromEntries(syms.map(s => [s, [100]]));
  for (let t = 1; t < n; t++) {
    const m = rnd(), alt = rnd() * 0.5;
    for (const s of syms) { const beta = s === 'BTCUSDT' ? 1 : s === 'SOLUSDT' ? 1.3 : 0.9; const r = s === 'BTCUSDT' ? m : beta * m + alt + rnd() * 0.3; px[s].push(px[s].at(-1) * Math.exp(r)); }
  }
  const closesBy = Object.fromEntries(syms.map(s => [s, px[s].map((c, i) => ({ t: i * 864e5, close: c }))]));
  const al = alignReturns(closesBy);
  const m = buildFactors(al, { window: 180, peers: ['AAAUSDT', 'BBBUSDT', 'CCCUSDT', 'DDDUSDT'] });
  assert.ok(Math.abs(m.loads.SOLUSDT.b.MKT - 1.3) < 0.15, `SOL beta ${m.loads.SOLUSDT.b.MKT}`);
  const a = bookRisk(m, { SOLUSDT: 3000 }, 10000), b = bookRisk(m, { SOLUSDT: 1500 }, 10000);
  assert.ok(Math.abs(a.dailyVolUsdt / b.dailyVolUsdt - 2) < 1e-9);
  const sum = Object.values(a.contributionPct).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 100) < 1e-6);
  assert.ok(historicalVaR(al, { SOLUSDT: 3000 }).var > 0);
});
