// QUANT toolbox (research only — never touches the live bot). Ideas borrowed from open-source tools:
//   perf        quantstats/pyfolio-style statistics of the current strategy (train + unseen last year)
//   lookahead   freqtrade-style check that no decision uses future candles
//   montecarlo  jesse-style trade-order shuffling → range of outcomes, chance of hitting the stop rule
//   stability   vectorbt-style parameter map → is the current setting a plateau or a lucky spike?
//   volsize     CTA-style volatility sizing: enter smaller instead of sitting out when the stop is wide
// Usage: npm run quant -- <tool> [SYMBOL]
import fs from 'node:fs';
import path from 'node:path';
import { load, BASE, score } from './research.js';
import { backtestPortfolio } from './lib/simulate.js';
import { perfStats } from './lib/perf.js';

const TOOL = process.argv[2] || 'perf';
const SYMBOL = (process.argv[3] || 'SOLUSDT').toUpperCase();
const CACHE = path.resolve('research/.cache');
const DAY = 864e5;

// Live tier-1 sizing (risk 6% of equity, notional ≤ 150% of equity) for the money-path checks.
export const LIVE = { ...BASE, autoTiers: true, tier1RiskPct: 6, tier1NotionalPct: 150, maxNotionalUsdt: 20, riskPerTradePct: 5,
  symbols: ['SOLUSDT'], expandSymbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] };

export async function cached(symbol) {
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `${symbol}-${new Date().toISOString().slice(0, 10)}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const d = await load(symbol);
  fs.writeFileSync(f, JSON.stringify(d));
  return d;
}

export function periods(now = Date.now()) {
  return { start: now - 3 * 365 * DAY, split: now - 365 * DAY, end: now + 1 };
}

export function bt(cfg, data, symbol, from, to, opts = {}) {
  const ser = { [symbol]: data.c4.filter(x => x.openTime < to) };
  return backtestPortfolio(ser, cfg, { [symbol]: data.filters[symbol] }, { startEquity: 1000, window: 300, tradeFrom: from, ...opts });
}

const m = r => { const x = { returnPct: +r.returnPct.toFixed(1), maxDrawdownPct: +r.maxDrawdownPct.toFixed(1), trades: r.trades }; return { ...x, score: score(x) }; };
const curveOf = r => r.curve.map(p => ({ t: p.t, equity: p.mtm }));

// ---------- perf ----------
function perf(data, P) {
  const out = {};
  for (const [name, from, to] of [['train', P.start, P.split], ['holdout', P.split, P.end]]) {
    const r = bt(BASE, data, SYMBOL, from, to);
    const s = perfStats(curveOf(r), r.list);
    delete s.monthly;
    out[name] = s;
  }
  return out;
}

// ---------- lookahead ----------
// Run once on real data; then replace everything after a cut point with random junk and run again.
// Every trade that was decided before the cut must be identical — otherwise the code peeks ahead.
export function lookahead(candles, cfg, filters, cuts = [0.5, 0.65, 0.8, 0.9], seed = 7) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const full = backtestPortfolio({ S: candles }, cfg, { S: filters }, { window: 300 }).list;
  const res = [];
  for (const q of cuts) {
    const k = Math.floor(candles.length * q), cutT = candles[k].openTime;
    let px = candles[k - 1].close;
    const junk = candles.map((c, i) => {
      if (i < k) return c;
      const o = px, cl = o * (1 + (rnd() - 0.5) * 0.08); px = cl;
      return { ...c, open: o, close: cl, high: Math.max(o, cl) * (1 + rnd() * 0.03), low: Math.min(o, cl) * (1 - rnd() * 0.03), volume: c.volume * (0.2 + rnd() * 2) };
    });
    const alt = backtestPortfolio({ S: junk }, cfg, { S: filters }, { window: 300 }).list;
    const before = l => l.filter(t => t.exitTime < cutT).map(t => [t.entryTime, t.side, t.entry, t.exit, t.reason, +t.pnl.toFixed(6)].join('|'));
    const a = before(full), b = before(alt);
    const diff = a.filter((s, i) => s !== b[i]).length + Math.abs(a.length - b.length);
    // also the decision at the cut bar itself must not change when only later bars change
    res.push({ cut: new Date(cutT).toISOString().slice(0, 10), tradesBefore: a.length, mismatches: diff });
  }
  return { ok: res.every(r => r.mismatches === 0), res };
}

// ---------- montecarlo ----------
export function montecarlo(trades, { runs = 5000, stopDrawdownPct = 35, seed = 11 } = {}) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const r = trades.map(t => t.pnlPct / 100).filter(Number.isFinite);
  if (r.length < 10) return null;
  const finals = [], mdds = [];
  let hitStop = 0, lost = 0;
  for (let k = 0; k < runs; k++) {
    let e = 1, peak = 1, mdd = 0, stopped = false;
    for (let i = 0; i < r.length; i++) {
      e *= 1 + r[Math.floor(rnd() * r.length)];
      peak = Math.max(peak, e); mdd = Math.max(mdd, (peak - e) / peak);
      if (!stopped && mdd * 100 >= stopDrawdownPct) stopped = true;
    }
    finals.push((e - 1) * 100); mdds.push(mdd * 100);
    if (stopped) hitStop++;
    if (e < 1) lost++;
  }
  const q = (a, p) => { const s = [...a].sort((u, v) => u - v); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1); };
  return { trades: r.length, runs,
    returnPct: { worst5: q(finals, 0.05), median: q(finals, 0.5), best5: q(finals, 0.95) },
    maxDrawdownPct: { typical: q(mdds, 0.5), bad5: q(mdds, 0.95), worst1: q(mdds, 0.99) },
    chanceLossPct: +(lost / runs * 100).toFixed(1), chanceHitStopRulePct: +(hitStop / runs * 100).toFixed(1) };
}

// Same idea, but replays the LIVE money path: each trade is an R-multiple (profit ÷ risk) taken from the
// research run, and the risk per trade follows the live tiers (6% capped by notional ≤150% until equity
// first reaches 50, then 2%). Answers: from today's balance, how often do we reach 50 / hit the -35% stop rule?
export function montecarloTiers(trades, { start = 25, n = trades.length, runs = 5000, stopDrawdownPct = 35, seed = 13 } = {}) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const R = trades.map(t => { const sp = t.ctx?.stopPct; const baseRisk = sp > 0 ? Math.min(2, 2.7 * sp) : 2; return { r: t.pnlPct / baseRisk, sp }; })
    .filter(t => Number.isFinite(t.r) && t.sp > 0);
  if (R.length < 10) return null;
  const finals = [];
  let stop = 0, tier2 = 0, below = 0;
  for (let k = 0; k < runs; k++) {
    let e = start, peak = start, hi = false, stopped = false;
    for (let i = 0; i < n && !stopped; i++) {
      const t = R[Math.floor(rnd() * R.length)];
      const risk = hi ? Math.min(2, 0.9 * 3 * t.sp) : Math.min(6, 1.5 * t.sp);
      e *= 1 + t.r * risk / 100;
      if (e >= 50) hi = true;
      peak = Math.max(peak, e);
      if ((peak - e) / peak * 100 >= stopDrawdownPct) stopped = true;
    }
    finals.push(e); if (stopped) stop++; if (hi) tier2++; if (e < start) below++;
  }
  const q = p => { const s = [...finals].sort((a, b) => a - b); return +s[Math.floor(p * (s.length - 1))].toFixed(1); };
  return { start, tradesPerPath: n, runs, endEquity: { worst5: q(0.05), median: q(0.5), best5: q(0.95) },
    chanceReach50Pct: +(tier2 / runs * 100).toFixed(1), chanceHitStopRulePct: +(stop / runs * 100).toFixed(1), chanceBelowStartPct: +(below / runs * 100).toFixed(1) };
}

// ---------- stability ----------
const GRIDS = [
  { name: '확신 기준 × ADX 기준', a: ['committeeThreshold', [0.4, 0.45, 0.5, 0.55, 0.6]], b: ['committeeAdxMin', [15, 20, 25, 30]] },
  { name: '손절 ATR × 익절 ATR', a: ['stopAtrMult', [1.5, 2, 2.5, 3]], b: ['takeProfitAtrMult', [3, 4, 5, 6, 7]] },
  { name: '변동성 한도(손절폭 %)', a: ['maxStopPct', [4, 5, 6, 7, 8, 10]], b: null },
];
function stability(data, P) {
  const out = [];
  for (const g of GRIDS) {
    const [ka, va] = g.a, [kb, vb] = g.b ?? [null, [null]];
    const cells = [];
    for (const a of va) for (const b of vb) {
      const cfg = { ...BASE, [ka]: a, ...(kb ? { [kb]: b } : {}) };
      cells.push({ a, b, train: m(bt(cfg, data, SYMBOL, P.start, P.split)).score, holdout: m(bt(cfg, data, SYMBOL, P.split, P.end)).score });
    }
    const cur = cells.find(c => c.a === BASE[ka] && (!kb || c.b === BASE[kb]));
    const ia = va.indexOf(BASE[ka]), ib = kb ? vb.indexOf(BASE[kb]) : 0;
    const nb = cells.filter(c => { const da = Math.abs(va.indexOf(c.a) - ia), db = kb ? Math.abs(vb.indexOf(c.b) - ib) : 0; return da + db === 1 || (da === 1 && db === 1); });
    const avg = k => +(nb.reduce((s, c) => s + c[k], 0) / nb.length).toFixed(1);
    const rank = k => 1 + cells.filter(c => c[k] > cur[k]).length;
    out.push({ grid: g.name, axes: [ka, kb], values: [va, vb], cells, current: cur, neighbourAvg: { train: avg('train'), holdout: avg('holdout') },
      rank: { train: rank('train'), holdout: rank('holdout'), of: cells.length } });
  }
  return out;
}

// ---------- volsize ----------
export const VOL_VARIANTS = [
  { id: 'now', text: '지금: 손절폭 6% 넘으면 쉬기', patch: {} },
  { id: 'cap10', text: '10%까지는 같은 위험으로 진입', patch: { volScaleUpToPct: 10, volScalePower: 0 } },
  { id: 'scale10', text: '10%까지 진입, 위험을 6/손절폭 비율로 줄임', patch: { volScaleUpToPct: 10, volScalePower: 1 } },
  { id: 'scale10sq', text: '10%까지 진입, 위험을 (6/손절폭)² 로 크게 줄임', patch: { volScaleUpToPct: 10, volScalePower: 2 } },
  { id: 'scale14', text: '14%까지 진입, 위험을 6/손절폭 비율로 줄임', patch: { volScaleUpToPct: 14, volScalePower: 1 } },
];
async function volsize(P) {
  const out = {};
  for (const sym of ['SOLUSDT', 'BTCUSDT', 'ETHUSDT']) {
    const data = await cached(sym);
    out[sym] = VOL_VARIANTS.map(v => {
      const cfg = { ...BASE, ...v.patch };
      const tr = bt(cfg, data, sym, P.start, P.split), ho = bt(cfg, data, sym, P.split, P.end);
      return { id: v.id, text: v.text, train: m(tr), holdout: m(ho), scaledTrades: ho.list.filter(t => t.ctx?.stopPct > 6).length };
    });
  }
  const data = await cached('SOLUSDT');
  out.SOL_live_sizing = VOL_VARIANTS.map(v => {
    const cfg = { ...LIVE, ...v.patch };
    const run = (from, to) => { const r = backtestPortfolio({ SOLUSDT: data.c4.filter(x => x.openTime < to) }, cfg, data.filters, { startEquity: 25, window: 300, tradeFrom: from }); return m(r); };
    return { id: v.id, train: run(P.start, P.split), holdout: run(P.split, P.end) };
  });
  return out;
}

async function main() {
  const P = periods();
  let out;
  if (TOOL === 'volsize') out = await volsize(P);
  else {
    const data = await cached(SYMBOL);
    if (TOOL === 'perf') out = perf(data, P);
    else if (TOOL === 'lookahead') out = { BASE: lookahead(data.c4, BASE, data.filters[SYMBOL]), LIVE: lookahead(data.c4, { ...LIVE, symbols: ['S'], expandSymbols: ['S'] }, data.filters[SYMBOL]) };
    else if (TOOL === 'montecarlo') {
      const r = backtestPortfolio({ [SYMBOL]: data.c4 }, BASE, data.filters, { startEquity: 1000, window: 300, tradeFrom: P.start });
      const perYear = Math.round(r.list.length / 3);
      out = { 'BASE(위험 2%) 3년': { actual: { returnPct: +r.returnPct.toFixed(1), maxDrawdownPct: +r.maxDrawdownPct.toFixed(1) }, ...montecarlo(r.list) },
        '실계좌 단계 규칙, 25 USDT에서 1년': montecarloTiers(r.list, { start: 25, n: perYear }),
        '실계좌 단계 규칙, 25 USDT에서 3년': montecarloTiers(r.list, { start: 25, n: r.list.length }) };
    } else if (TOOL === 'stability') out = stability(data, P);
    else throw new Error('tool: perf | lookahead | montecarlo | stability | volsize');
  }
  fs.mkdirSync('research', { recursive: true });
  fs.writeFileSync(`research/quant-${TOOL}.json`, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
  console.log('\n과거 데이터로 한 시험입니다. 실계좌는 바꾸지 않았습니다.');
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main().catch(e => { console.error(e); process.exit(1); });
