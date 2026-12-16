// Research-only loader: futures 4h candles + metrics/funding features at t-5min (as the study defines).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const BV = process.env.BV_DIR || 'research/sol4h/data'; // filled by fetch.sh (Binance public archive)
const H4 = 4 * 3600e3, M5 = 5 * 60e3;
export function candles() {
  const out = new Map();
  for (const f of fs.readdirSync(`${BV}/klines`).sort()) for (const l of fs.readFileSync(`${BV}/klines/${f}`, 'utf8').split('\n').slice(1)) {
    const r = l.split(','); if (r.length < 10 || !/^\d/.test(r[0])) continue;
    out.set(+r[0], { openTime: +r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5], closeTime: +r[6], takerBuy: +r[9] });
  }
  return [...out.values()].sort((a, b) => a.openTime - b.openTime);
}
export function metrics() {
  const m = new Map();
  for (const f of fs.readdirSync(`${BV}/metrics`)) for (const l of fs.readFileSync(`${BV}/metrics/${f}`, 'utf8').split('\n').slice(1)) {
    const r = l.split(','); if (r.length < 8) continue;
    const t = Date.parse(r[0].replace(' ', 'T') + 'Z');
    m.set(t, { oi: +r[2] || null, topLS: r[5] === '' ? null : +r[5], acctR: r[6] === '' ? null : +r[6] });
  }
  return m;
}
export function funding() {
  const a = [];
  for (const f of fs.readdirSync(`${BV}/funding`)) for (const l of fs.readFileSync(`${BV}/funding/${f}`, 'utf8').split('\n').slice(1)) {
    const r = l.split(','); if (r.length < 3) continue; a.push({ t: +r[0], h: +r[1], rate: +r[2] });
  }
  return a.sort((x, y) => x.t - y.t);
}
// features for the bar that STARTS at t (decision made at t, info up to t-5min)
export function featureFn() {
  const M = metrics(), F = funding(); const C = new Map(candles().map(c => [c.openTime, c]));
  const lastF = t => { let lo = 0, hi = F.length - 1, ans = null; while (lo <= hi) { const k = (lo + hi) >> 1; if (F[k].t <= t) { ans = F[k]; lo = k + 1; } else hi = k - 1; } return ans; };
  return t => {
    const a = M.get(t - M5), b = M.get(t - H4 - M5), prev = C.get(t - H4), f = lastF(t - M5);
    return {
      oi_qty: a?.oi ?? null,
      oi_change: a?.oi && b?.oi ? a.oi / b.oi - 1 : null,
      long_share: a?.acctR != null ? a.acctR / (1 + a.acctR) : null,
      top_ls: a?.topLS ?? null,
      buy_share: prev && prev.volume ? prev.takerBuy / prev.volume : null,
      funding_8h: f ? f.rate * 8 / f.h : null,
    };
  };
}
// the study's own features table (2024-2025), checksum-verified
export function studyFeatures(md) {
  const text = fs.readFileSync(md, 'utf8'); const fence = '```';
  const cfg = JSON.parse(text.split(fence + 'json\n')[1].split('\n' + fence)[0]);
  const raw = text.split('<!-- FEATURES -->\n' + fence + 'csv\n')[1].split('\n' + fence)[0];
  if (crypto.createHash('sha256').update(raw).digest('hex') !== cfg.features.sha256) throw new Error('checksum mismatch');
  const lines = raw.split('\n'), names = lines[0].split(','), start = Date.parse(cfg.start_utc);
  const out = new Map();
  lines.slice(1).forEach((l, i) => { const v = l.split(','); out.set(start + i * H4, Object.fromEntries(names.map((n, j) => [n, v[j] === '' ? null : +v[j] / cfg.features.divisors[j]]))); });
  return { cfg, rows: out };
}
