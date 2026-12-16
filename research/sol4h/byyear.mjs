import { candles, featureFn } from './load.mjs';
import { backtestPortfolio } from '../../src/lib/simulate.js';
import { BASE } from '../../src/research.js';
const all = candles(), feat = featureFn(); const D = s => Date.parse(s + 'T00:00:00Z');
const filters = { SOLUSDT: { stepSize: '0.01', minQty: 0.01, maxQty: 1e9, tickSize: '0.001', minNotional: 5 } };
const B = (s, t, side) => { const r = feat(t); return r.oi_change == null ? { mult: 0, reason: 'MISSING' } : r.oi_change > 0 ? { mult: 1, reason: 'PASS' } : { mult: 0, reason: 'OI' }; };
for (const [y, a, b] of [['2024', '2024-01-01', '2025-01-01'], ['2025', '2025-01-01', '2026-01-01'], ['2026', '2026-01-01', '2026-12-15'], ['2023 (지표 없음→참고 불가)', '2023-06-01', '2024-01-01']]) {
  const ser = { SOLUSDT: all.filter(c => c.openTime < D(b)) };
  const o = f => { const r = backtestPortfolio(ser, BASE, filters, { startEquity: 1000, window: 300, tradeFrom: D(a), entryFilter: f }); return `${r.returnPct.toFixed(1)}% / MDD ${r.maxDrawdownPct.toFixed(1)}% / ${r.list.filter(t => t.entryTime >= D(a)).length}건`; };
  if (y.startsWith('2023')) continue;
  console.log(y, 'A', o(null), '| B', o(B));
}
