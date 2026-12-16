// "Barra-lite" RISK MODEL — how much risk the open positions really carry and whether they overlap.
// Barra splits risk into shared factors; for a few crypto majors the one factor that matters is
// "the crypto market", proxied by BTC. So we measure each coin's beta to BTC, the correlations,
// and what the combined book would swing on a normal day. ANALYSIS ONLY: never used to trade.

const BARS_PER_DAY = { '1h': 24, '2h': 12, '4h': 6, '1d': 1 };

// log returns keyed by candle open time, so different coins line up bar by bar
function returnsByTime(candles) {
  const m = new Map();
  for (let i = 1; i < candles.length; i++) m.set(candles[i].openTime, Math.log(candles[i].close / candles[i - 1].close));
  return m;
}
const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
function cov(a, b) { const ma = mean(a), mb = mean(b); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb); return s / Math.max(1, a.length - 1); }

// seriesBySymbol: { SYMBOL: candles[] } (same interval). Uses the bars all symbols share.
export function riskModel(seriesBySymbol, { interval = '4h', lookbackBars = 540, bench = 'BTCUSDT' } = {}) {
  const symbols = Object.keys(seriesBySymbol).filter(s => seriesBySymbol[s]?.length > 30);
  const maps = Object.fromEntries(symbols.map(s => [s, returnsByTime(seriesBySymbol[s])]));
  let times = symbols.length ? [...maps[symbols[0]].keys()] : [];
  for (const s of symbols.slice(1)) times = times.filter(t => maps[s].has(t));
  times = times.sort((a, b) => a - b).slice(-lookbackBars);
  const R = Object.fromEntries(symbols.map(s => [s, times.map(t => maps[s].get(t))]));
  const C = {}; // covariance per bar
  for (const a of symbols) { C[a] = {}; for (const b of symbols) C[a][b] = cov(R[a], R[b]); }
  const perDay = BARS_PER_DAY[interval] ?? 6;
  const coins = {};
  for (const s of symbols) {
    const sd = Math.sqrt(C[s][s]);
    coins[s] = {
      dailyVolPct: +(sd * Math.sqrt(perDay) * 100).toFixed(2),
      yearlyVolPct: +(sd * Math.sqrt(perDay * 365) * 100).toFixed(1),
      betaToBench: C[bench]?.[bench] ? +(C[s][bench] / C[bench][bench]).toFixed(2) : null,
    };
  }
  const corr = {};
  for (const a of symbols) { corr[a] = {}; for (const b of symbols) corr[a][b] = +(C[a][b] / Math.sqrt(C[a][a] * C[b][b] || 1)).toFixed(2); }
  return { interval, bench, bars: times.length, days: +(times.length / perDay).toFixed(0), symbols, coins, corr, cov: C, perDay };
}

// exposures: { SYMBOL: signed notional in USDT (+ long, - short) }. Returns 1-day, 1-sigma risk of the book.
export function portfolioRisk(model, exposures, equity) {
  const syms = Object.keys(exposures).filter(s => exposures[s] && model.cov[s]);
  const day = model.perDay;
  let variance = 0;
  for (const a of syms) for (const b of syms) variance += exposures[a] * exposures[b] * model.cov[a][b] * day;
  const sigma = Math.sqrt(Math.max(variance, 0));
  const standalone = syms.reduce((s, x) => s + Math.abs(exposures[x]) * Math.sqrt(model.cov[x][x] * day), 0);
  const contrib = {};
  for (const a of syms) {
    let m = 0; for (const b of syms) m += model.cov[a][b] * day * exposures[b];
    contrib[a] = sigma ? +(exposures[a] * m / variance * 100).toFixed(0) : 0;
  }
  const btcEquivalent = syms.reduce((s, x) => s + exposures[x] * (model.coins[x].betaToBench ?? 1), 0);
  const warnings = [];
  for (let i = 0; i < syms.length; i++) for (let j = i + 1; j < syms.length; j++) {
    const a = syms[i], b = syms[j], c = model.corr[a][b], same = Math.sign(exposures[a]) === Math.sign(exposures[b]);
    if (same && c >= 0.7) warnings.push(`${a}·${b} 같은 방향 + 상관 ${c} → 사실상 같은 베팅을 두 번 한 셈`);
    if (!same && c >= 0.7) warnings.push(`${a}·${b} 반대 방향 + 상관 ${c} → 서로 상쇄돼 수수료만 낼 수 있음`);
  }
  return {
    positions: syms.length,
    dailyRiskUsdt: +sigma.toFixed(3),
    dailyRiskPct: equity ? +(sigma / equity * 100).toFixed(2) : null,
    bad95Usdt: +(1.65 * sigma).toFixed(3), // a bad day that should happen about 1 day in 20
    diversification: sigma ? +(standalone / sigma).toFixed(2) : null, // 1.0 = no diversification at all
    contributionPct: contrib,
    btcEquivalentUsdt: +btcEquivalent.toFixed(2),
    warnings,
  };
}
