import { featureFn, studyFeatures, candles } from './load.mjs';
const { cfg, rows } = studyFeatures(process.argv[2] || 'SOL_4H_Claude_Bot.md');
const ft = featureFn(); let n = 0; const bad = { oi_qty: 0, long_share: 0, top_ls: 0, buy_share: 0, funding_8h: 0, close_prev: 0 }; const miss = {};
const C = new Map(candles().map(c => [c.openTime, c]));
for (const [t, s] of rows) { const m = ft(t); n++; m.close_prev = C.get(t - 4*3600e3)?.close ?? null;
  for (const k of Object.keys(bad)) { if (s[k] == null || m[k] == null) { if ((s[k] == null) !== (m[k] == null)) miss[k] = (miss[k] ?? 0) + 1; continue; }
    if (Math.abs(s[k] - m[k]) > Math.abs(s[k]) * 1e-5 + 1e-7) bad[k]++; } }
console.log('rows', n, 'mismatch', bad, 'null-mismatch', miss, 'study rows', cfg.rows);
