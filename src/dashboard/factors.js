// Factor risk lab (works in the browser and in Node). Barra-style idea only — no proprietary data or model.
// Factors, built from public daily closes:
//   MKT = BTC log return
//   ALT = average of the peer basket's returns after removing each coin's BTC beta (orthogonal to MKT)
//   MOM = (top-third minus bottom-third of the universe by trailing 30-day return), regressed on MKT and ALT
//         and kept as the residual (orthogonal to the first two)
// Each held coin is regressed on [MKT, ALT, MOM]; residuals are assumed uncorrelated with each other.
// Positions are SIGNED notionals in USDT (short = negative).

export const PEERS = ['BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOTUSDT', 'LTCUSDT', 'TRXUSDT', 'BCHUSDT'];
export const HELD = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const cov = (a, b) => { const ma = mean(a), mb = mean(b); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb); return s / Math.max(1, a.length - 1); };

// Align closes by day: closesBy { SYM: [{ t, close }] } → { days: [t], R: { SYM: [logret] } } (only days every symbol has)
export function alignReturns(closesBy) {
  const syms = Object.keys(closesBy);
  const maps = Object.fromEntries(syms.map(s => [s, new Map(closesBy[s].map(k => [k.t, k.close]))]));
  const days = [...maps[syms[0]].keys()].filter(t => syms.every(s => maps[s].get(t) > 0)).sort((a, b) => a - b);
  const R = Object.fromEntries(syms.map(s => [s, days.slice(1).map((t, i) => Math.log(maps[s].get(t) / maps[s].get(days[i])))]));
  return { days: days.slice(1), R, closes: Object.fromEntries(syms.map(s => [s, days.map(t => maps[s].get(t))])) };
}

// Ordinary least squares with intercept. X: array of columns. Returns { b: [b1..bk], a, resid }.
export function ols(y, X) {
  const n = y.length, k = X.length;
  const cols = [Array(n).fill(1), ...X];
  const A = cols.map(ci => cols.map(cj => ci.reduce((s, v, t) => s + v * cj[t], 0)));
  const v = cols.map(ci => ci.reduce((s, x, t) => s + x * y[t], 0));
  const beta = solve(A, v);
  const resid = y.map((yt, t) => yt - cols.reduce((s, c, j) => s + beta[j] * c[t], 0));
  return { a: beta[0], b: beta.slice(1, k + 1), resid };
}

function solve(A, v) {
  const n = v.length, M = A.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-14) { M[c][c] = 1e-14; }
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

// Build factors over the last `window` days. Needs at least window + momLookback + 1 aligned days.
export function buildFactors(aligned, { window = 60, momLookback = 30, peers = PEERS, held = HELD, bench = 'BTCUSDT' } = {}) {
  const { R, closes } = aligned;
  const N = R[bench].length;
  if (N < window + momLookback) throw new Error(`자료 부족: ${N}일 (필요 ${window + momLookback}일)`);
  const from = N - window;
  const sl = a => a.slice(from);
  const mkt = sl(R[bench]);
  const peerList = peers.filter(p => R[p]);
  // ALT: BTC-beta-removed peer returns, averaged
  const peerResid = peerList.map(p => ols(sl(R[p]), [mkt]).resid);
  const alt = mkt.map((_, t) => mean(peerResid.map(r => r[t])));
  // MOM: rank the universe by trailing momLookback-day return, top third minus bottom third
  const uni = [...new Set([...peerList, ...held])].filter(s => R[s]);
  const third = Math.max(1, Math.floor(uni.length / 3));
  const momRaw = [];
  for (let t = from; t < N; t++) {
    // closes index is one ahead of returns: R[t] = log(c[t+1]/c[t]); rank on info up to day t (inclusive close c[t])
    const rank = uni.map(s => ({ s, m: closes[s][t] / closes[s][t - momLookback] - 1 })).sort((a, b) => b.m - a.m);
    const top = rank.slice(0, third).map(x => R[x.s][t]), bot = rank.slice(-third).map(x => R[x.s][t]);
    momRaw.push(mean(top) - mean(bot));
  }
  const mom = ols(momRaw, [mkt, alt]).resid;
  const F = { MKT: mkt, ALT: alt, MOM: mom };
  const names = Object.keys(F);
  const Fcov = names.map(a => names.map(b => cov(F[a], F[b])));
  const loads = {};
  for (const s of held.filter(h => R[h])) {
    const y = sl(R[s]);
    const fit = ols(y, names.map(n => F[n]));
    loads[s] = { b: Object.fromEntries(names.map((n, i) => [n, fit.b[i]])), specVar: cov(fit.resid, fit.resid), totalVar: cov(y, y),
      r2: 1 - cov(fit.resid, fit.resid) / (cov(y, y) || 1) };
  }
  const residCorr = {};
  const hs = Object.keys(loads);
  const resids = Object.fromEntries(hs.map(s => [s, ols(sl(R[s]), names.map(n => F[n])).resid]));
  for (const a of hs) { residCorr[a] = {}; for (const b of hs) residCorr[a][b] = cov(resids[a], resids[b]) / Math.sqrt(cov(resids[a], resids[a]) * cov(resids[b], resids[b]) || 1); }
  return { window, momLookback, names, Fcov, loads, residCorr, peersUsed: peerList, days: aligned.days.slice(from) };
}

// Risk of a book of signed notionals { SYM: usdt } (one-day horizon).
export function bookRisk(model, book, equity = null) {
  const { names, Fcov, loads } = model;
  const x = names.map(n => Object.entries(book).reduce((s, [sym, w]) => s + (loads[sym] ? w * loads[sym].b[n] : 0), 0));
  const Fx = Fcov.map(row => row.reduce((s, c, j) => s + c * x[j], 0));
  const factorVar = x.reduce((s, xi, i) => s + xi * Fx[i], 0);
  const spec = Object.fromEntries(Object.entries(book).map(([sym, w]) => [sym, loads[sym] ? w * w * loads[sym].specVar : 0]));
  const specVar = Object.values(spec).reduce((s, v) => s + v, 0);
  const total = factorVar + specVar;
  const vol = Math.sqrt(Math.max(0, total));
  const contrib = Object.fromEntries(names.map((n, i) => [n, total > 0 ? x[i] * Fx[i] / total * 100 : 0]));
  contrib.SPECIFIC = total > 0 ? specVar / total * 100 : 0;
  const gross = Object.values(book).reduce((s, w) => s + Math.abs(w), 0), net = Object.values(book).reduce((s, w) => s + w, 0);
  return { exposure: Object.fromEntries(names.map((n, i) => [n, x[i]])), dailyVolUsdt: vol, dailyVolPct: equity > 0 ? vol / equity * 100 : (gross > 0 ? vol / gross * 100 : 0),
    contributionPct: contrib, gross, net, specificBySymbol: spec };
}

// Historical one-day VaR / expected shortfall from actual joint returns (last `window` days).
export function historicalVaR(aligned, book, { window = 60, level = 0.95 } = {}) {
  const syms = Object.keys(book).filter(s => aligned.R[s]);
  const n = aligned.R[syms[0] ?? 'BTCUSDT']?.length ?? 0;
  if (!syms.length || n < 10) return null;
  const pnl = [];
  for (let t = Math.max(0, n - window); t < n; t++) pnl.push(syms.reduce((s, sym) => s + book[sym] * (Math.exp(aligned.R[sym][t]) - 1), 0));
  const sorted = [...pnl].sort((a, b) => a - b), k = Math.max(1, Math.floor((1 - level) * sorted.length));
  return { days: pnl.length, var: -sorted[k - 1], es: -mean(sorted.slice(0, k)), worst: -sorted[0] };
}

// Instant shock: every coin moves by shockPct, or BTC moves and others follow their MKT loading.
export function shocks(model, book, pct = -10) {
  const all = Object.entries(book).reduce((s, [, w]) => s + w * pct / 100, 0);
  const viaBtc = Object.entries(book).reduce((s, [sym, w]) => s + w * (model.loads[sym]?.b.MKT ?? 1) * pct / 100, 0);
  return { allCoins: all, btcLed: viaBtc };
}
