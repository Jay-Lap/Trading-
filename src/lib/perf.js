// Performance statistics in the style of quantstats / pyfolio (idea only, no code copied).
// curve: [{ t: ms, equity }] in time order (any spacing; resampled to one point per UTC day)
// trades: [{ pnl }] net profit per closed trade
const DAY = 864e5;

export function dailySeries(curve) {
  const m = new Map();
  for (const p of curve) if (Number.isFinite(p.equity)) m.set(new Date(p.t).toISOString().slice(0, 10), p.equity);
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, equity]) => ({ day, equity }));
}

const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const std = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };

export function perfStats(curve, trades = [], { minDays = 30 } = {}) {
  const d = dailySeries(curve);
  const out = { days: d.length, enoughDays: d.length >= minDays };
  if (d.length >= 2) {
    const e0 = d[0].equity, e1 = d.at(-1).equity, years = (Date.parse(d.at(-1).day) - Date.parse(d[0].day)) / DAY / 365;
    const r = d.slice(1).map((x, i) => x.equity / d[i].equity - 1);
    const sd = std(r), down = Math.sqrt(mean(r.map(x => Math.min(0, x) ** 2)));
    let peak = e0, mdd = 0, under = 0, longest = 0;
    for (const x of d) {
      if (x.equity >= peak) { peak = x.equity; under = 0; } else { under++; longest = Math.max(longest, under); }
      mdd = Math.max(mdd, (peak - x.equity) / peak);
    }
    const months = {};
    let prev = e0;
    for (const x of d) { const k = x.day.slice(0, 7); months[k] ??= { start: prev }; months[k].end = x.equity; prev = x.equity; }
    const monthly = Object.fromEntries(Object.entries(months).map(([k, v]) => [k, +((v.end / v.start - 1) * 100).toFixed(1)]));
    const mv = Object.values(monthly);
    Object.assign(out, {
      returnPct: +((e1 / e0 - 1) * 100).toFixed(1),
      cagrPct: years > 0.1 ? +(((e1 / e0) ** (1 / years) - 1) * 100).toFixed(1) : null,
      maxDrawdownPct: +(mdd * 100).toFixed(1),
      longestUnderwaterDays: longest,
      sharpe: sd > 0 ? +(mean(r) / sd * Math.sqrt(365)).toFixed(2) : null,
      sortino: down > 0 ? +(mean(r) / down * Math.sqrt(365)).toFixed(2) : null,
      calmar: mdd > 0 && years > 0.1 ? +((((e1 / e0) ** (1 / years) - 1)) / mdd).toFixed(2) : null,
      bestDayPct: +(Math.max(...r) * 100).toFixed(2), worstDayPct: +(Math.min(...r) * 100).toFixed(2),
      monthly, positiveMonthsPct: mv.length ? Math.round(mv.filter(x => x > 0).length / mv.length * 100) : null,
      bestMonthPct: mv.length ? Math.max(...mv) : null, worstMonthPct: mv.length ? Math.min(...mv) : null,
    });
  }
  const pn = trades.map(t => t.pnl).filter(Number.isFinite), w = pn.filter(x => x > 0), l = pn.filter(x => x <= 0);
  const gw = w.reduce((a, b) => a + b, 0), gl = -l.reduce((a, b) => a + b, 0);
  let streak = 0, worstStreak = 0;
  for (const x of pn) { streak = x <= 0 ? streak + 1 : 0; worstStreak = Math.max(worstStreak, streak); }
  Object.assign(out, {
    trades: pn.length, winRatePct: pn.length ? Math.round(w.length / pn.length * 100) : null,
    profitFactor: gl > 0 ? +(gw / gl).toFixed(2) : (gw > 0 ? Infinity : null),
    avgWin: w.length ? +(gw / w.length).toFixed(4) : null, avgLoss: l.length ? +(-gl / l.length).toFixed(4) : null,
    expectancy: pn.length ? +(mean(pn)).toFixed(4) : null, worstLosingStreak: worstStreak,
  });
  return out;
}

// Korean markdown block for the daily report.
export function perfMarkdown(s, unit = 'USDT') {
  const f = (x, suf = '') => (x == null ? '-' : `${x}${suf}`);
  const L = ['## 6. 성과 지표 (시작 이후)'];
  L.push(`- 거래 ${s.trades}회 · 승률 ${f(s.winRatePct, '%')} · 손익비(PF) ${s.profitFactor === Infinity ? '∞ (손실 없음)' : f(s.profitFactor)} · 거래당 평균 ${f(s.expectancy)} ${unit} · 최장 연속 손실 ${s.worstLosingStreak}회`);
  if (s.days >= 2) {
    L.push(`- 수익 ${f(s.returnPct, '%')} · 최대 낙폭 ${f(s.maxDrawdownPct, '%')} · 고점 회복까지 가장 오래 걸린 기간 ${s.longestUnderwaterDays}일`);
    if (s.enoughDays) L.push(`- 샤프 ${f(s.sharpe)} · 소르티노 ${f(s.sortino)} · 칼마 ${f(s.calmar)} (1 이상이면 양호, 2 이상이면 우수)`);
    else L.push(`- 샤프·소르티노: 기록 ${s.days}일 (30일 이상 쌓이면 표시)`);
    const m = Object.entries(s.monthly || {}).slice(-6);
    if (m.length && s.enoughDays) L.push(`- 월별 수익: ${m.map(([k, v]) => `${k.slice(2)} ${v >= 0 ? '+' : ''}${v}%`).join(' · ')}`);
  }
  return L.join('\n');
}
