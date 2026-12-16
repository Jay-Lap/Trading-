// MARKET SENTIMENT recorder — "a small Bloomberg" from Binance's free public futures data.
// RECORD ONLY: nothing here feeds the trading decision. Binance keeps only ~30 days of most of these
// series, so we log them ourselves every candle; later the research tool can test whether they help.
// Every field is optional: one failed endpoint just leaves that field out.
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

export async function marketSentiment(client, symbol, period = '4h') {
  const q = { symbol, period, limit: 1 };
  const [prem, oi, oiHist, crowd, top, taker] = await Promise.allSettled([
    client.public('GET', '/fapi/v1/premiumIndex', { symbol }),
    client.public('GET', '/fapi/v1/openInterest', { symbol }),
    client.public('GET', '/futures/data/openInterestHist', { ...q, limit: 2 }),
    client.public('GET', '/futures/data/globalLongShortAccountRatio', q),
    client.public('GET', '/futures/data/topLongShortPositionRatio', q),
    client.public('GET', '/futures/data/takerlongshortRatio', q),
  ]);
  const ok = r => (r.status === 'fulfilled' ? r.value : null);
  const last = r => { const v = ok(r); return Array.isArray(v) ? v.at(-1) : null; };
  const out = { symbol };
  const p = ok(prem);
  if (p) { out.markPrice = num(p.markPrice); out.fundingRatePct = num(p.lastFundingRate) != null ? +(num(p.lastFundingRate) * 100).toFixed(5) : undefined; }
  if (ok(oi)) out.openInterest = num(ok(oi).openInterest);
  const h = ok(oiHist);
  if (Array.isArray(h) && h.length) {
    out.openInterestUsdt = num(h.at(-1).sumOpenInterestValue);
    if (h.length >= 2 && num(h[0].sumOpenInterestValue)) out.oiChangePct = +((h.at(-1).sumOpenInterestValue / h[0].sumOpenInterestValue - 1) * 100).toFixed(2);
  }
  if (last(crowd)) out.crowdLongPct = num(last(crowd).longAccount) != null ? +(num(last(crowd).longAccount) * 100).toFixed(1) : undefined;
  if (last(top)) out.topTraderLongPct = num(last(top).longAccount) != null ? +(num(last(top).longAccount) * 100).toFixed(1) : undefined;
  if (last(taker)) out.takerBuySellRatio = num(last(taker).buySellRatio);
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  out.fields = Object.keys(out).length - 1;
  return out;
}
