// A–E filter study on the bot's real committee strategy. Research only.
import { candles, featureFn, funding } from './load.mjs';
import { backtestPortfolio } from '../../src/lib/simulate.js';
import { BASE } from '../../src/research.js';

const RULES = { oi_min_exclusive: 0, long_share_block_gte: 0.75, pay_8h_reduce_gte: 0.0005, pay_8h_block_gte: 0.001, reduced_multiplier: 0.5 };
const VARIANTS = { A: [], B: ['oi'], C: ['accounts'], D: ['funding'], E: ['oi', 'accounts', 'funding'] };
// same decision logic as the study's screen()
export function screen(row, side, active) {
  for (const [name, field] of [['oi', 'oi_change'], ['accounts', 'long_share'], ['funding', 'funding_8h']]) {
    if (!active.includes(name)) continue;
    const v = row[field]; if (v == null || !Number.isFinite(v)) return { mult: 0, reason: 'MISSING' };
  }
  if (active.includes('oi') && row.oi_change <= RULES.oi_min_exclusive) return { mult: 0, reason: 'OI' };
  if (active.includes('accounts') && row.long_share >= RULES.long_share_block_gte) return { mult: 0, reason: 'CROWDED' };
  if (active.includes('funding')) {
    const cost = side * row.funding_8h;
    if (cost >= RULES.pay_8h_block_gte) return { mult: 0, reason: 'FUNDING_BLOCK' };
    if (cost >= RULES.pay_8h_reduce_gte) return { mult: RULES.reduced_multiplier, reason: 'FUNDING_REDUCE' };
  }
  return { mult: 1, reason: 'PASS' };
}
// self-check against the study's examples
const ex = { oi_change: 0.012, long_share: 0.72, funding_8h: 0.0005 };
console.assert(screen(ex, 1, VARIANTS.E).mult === 0.5 && screen(ex, -1, VARIANTS.E).mult === 1 && screen({ ...ex, funding_8h: -0.001 }, -1, VARIANTS.D).reason === 'FUNDING_BLOCK'
  && screen({ ...ex, long_share: 0.75 }, -1, VARIANTS.C).reason === 'CROWDED' && screen({ ...ex, oi_change: 0 }, 1, VARIANTS.B).reason === 'OI' && screen({}, 1, VARIANTS.E).reason === 'MISSING');

const all = candles(), feat = featureFn();
const fundMap = new Map(funding().map(f => [Math.round(f.t / 60000) * 60000, f.rate]));
const filters = { SOLUSDT: { stepSize: '0.01', minQty: 0.01, maxQty: 1e9, tickSize: '0.001', minNotional: 5 } };
const D = s => Date.parse(s + 'T00:00:00Z');
const PERIODS = { '탐색구간 2024-2025 (자료가 이미 본 기간)': [D('2024-01-01'), D('2026-01-01')], '안 본 구간 2026-01~12-14': [D('2026-01-01'), D('2026-12-15')] };

function stats(r, start) {
  const tr = r.list.filter(t => t.entryTime >= start);
  const gp = tr.filter(t => t.pnl > 0).reduce((a, t) => a + t.pnl, 0), gl = -tr.filter(t => t.pnl < 0).reduce((a, t) => a + t.pnl, 0);
  // daily returns from the 4h curve for Sharpe
  const daily = []; for (let i = 6; i < r.curve.length; i += 6) daily.push(r.curve[i].mtm / r.curve[i - 6].mtm - 1);
  const m = daily.reduce((a, x) => a + x, 0) / daily.length, sd = Math.sqrt(daily.reduce((a, x) => a + (x - m) ** 2, 0) / daily.length);
  return { ret: +r.returnPct.toFixed(1), mdd: +r.maxDrawdownPct.toFixed(1), n: tr.length, win: Math.round(tr.filter(t => t.pnl > 0).length / (tr.length || 1) * 100),
    pf: gl ? +(gp / gl).toFixed(2) : null, expUsd: +((gp - gl) / (tr.length || 1)).toFixed(2), sharpe: sd ? +(m / sd * Math.sqrt(365)).toFixed(2) : null,
    calmar: r.maxDrawdownPct ? +(r.returnPct / r.maxDrawdownPct).toFixed(2) : null, exposurePct: Math.round(r.curve.filter(c => c.exposed).length / r.curve.length * 100),
    fundingUsd: +r.fundingPaid.toFixed(2), filtered: r.filtered };
}
// weekly-block bootstrap of the difference in total return (variant - A), same resample indices for all variants
function bootstrapDiff(ca, cb, iters = 3000, seed = 47) {
  const wk = (c) => { const out = []; for (let i = 42; i < c.length; i += 42) out.push(Math.log(c[i].mtm / c[i - 42].mtm)); return out; };
  const a = wk(ca), b = wk(cb), n = Math.min(a.length, b.length); let x = seed; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const d = [];
  for (let k = 0; k < iters; k++) { let s = 0; for (let j = 0; j < n; j++) { const i = Math.floor(rnd() * n); s += b[i] - a[i]; } d.push((Math.exp(s) - 1) * 100); }
  d.sort((p, q) => p - q); return [+d[Math.floor(iters * 0.025)].toFixed(1), +d[Math.floor(iters * 0.975)].toFixed(1)];
}

const cfg = { ...BASE };
for (const [label, [from, to]] of Object.entries(PERIODS)) {
  const series = { SOLUSDT: all.filter(c => c.openTime < to) };
  const res = {};
  for (const withFunding of [false, true]) for (const [v, act] of Object.entries(VARIANTS)) {
    const r = backtestPortfolio(series, cfg, filters, { startEquity: 1000, window: 300, tradeFrom: from,
      entryFilter: act.length ? (s, t, side) => screen(feat(t), side, act) : null, fundingBy: withFunding ? { SOLUSDT: fundMap } : null });
    res[v + (withFunding ? '' : '_gross')] = r;
  }
  console.log(`\n=== ${label} ===`);
  const A = res.A, aBig = A.list.filter(t => t.entryTime >= from).sort((p, q) => q.pnl - p.pnl).slice(0, 5);
  for (const v of Object.keys(VARIANTS)) {
    const s = stats(res[v], from), g = stats(res[v + '_gross'], from);
    const kept = new Set(res[v].list.map(t => t.entryTime));
    const missed = aBig.filter(t => !kept.has(t.entryTime)).length;
    console.log(v, JSON.stringify({ ...s, retBeforeFunding: g.ret, mddBeforeFunding: g.mdd, missedTop5ofA: missed, ci95_vsA: v === 'A' ? null : bootstrapDiff(A.curve, res[v].curve) }));
  }
  // per-direction breakdown for A and E
  for (const v of ['A', 'B', 'C', 'E']) { const tr = res[v].list.filter(t => t.entryTime >= from);
    const by = d => { const x = tr.filter(t => t.side === d); return `${x.length}건 ${x.reduce((a, t) => a + t.pnl, 0).toFixed(0)}$`; };
    console.log(`  ${v} 롱 ${by('LONG')} / 숏 ${by('SHORT')}`); }
}
