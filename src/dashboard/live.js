// LIVE tab: chart (1m … 1M), price/mark/funding, other traders' positioning, liquidations and whale trades.
// Display only — nothing here changes the bot's 4h signals.
import { api, WS, syncTime, now, perpSymbols, klines, $, esc, f, sgn, cls, px, utc, kst, short, store, cssVar, ema, download, canvas } from './common.js';

const IVS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];
const CARDS = ['SOLUSDT', 'BTCUSDT', 'ETHUSDT'];
const STALE = { ticker: 20e3, kline: 25e3, stats: 15 * 60e3 };
const S = { sym: store.get('liveSym', 'SOLUSDT'), iv: store.get('liveIv', '4h'), candles: [], tick: {}, mark: {}, stats: {}, liq: [], whales: [], at: {}, ws: null, wsTries: 0, whaleMin: store.get('whaleMin', 100000) };

export async function init(el) {
  el.innerHTML = `
  <div class="cards" id="lvCards"></div>
  <section>
    <div class="row">
      <input id="lvSym" list="lvSyms" value="${esc(S.sym)}" autocomplete="off" spellcheck="false" aria-label="종목">
      <datalist id="lvSyms"></datalist>
      <div class="seg" id="lvIv">${IVS.map(i => `<button data-iv="${i}">${i}</button>`).join('')}</div>
      <span class="pill" id="lvConn">연결 중</span>
    </div>
    <div class="quote" id="lvQuote"></div>
    <canvas id="lvChart" class="chart"></canvas>
    <div class="note" id="lvChartNote"></div>
  </section>
  <div class="grid2">
    <section><h2>다른 사람들 포지션</h2><div id="lvStats" class="empty">불러오는 중</div></section>
    <section><h2>펀딩비</h2><div id="lvFund" class="empty">불러오는 중</div></section>
  </div>
  <div class="grid2">
    <section><h2>실시간 강제청산 <span class="mute" style="font-weight:400">(이 종목)</span></h2><div id="lvLiq" class="feed empty">기다리는 중 — 청산이 생기면 바로 보입니다</div></section>
    <section><h2>고래 체결 <select id="lvWhale">${[50e3, 100e3, 250e3, 1e6].map(v => `<option value="${v}" ${v === S.whaleMin ? 'selected' : ''}>${f(v / 1000, 0)}K$ 이상</option>`).join('')}</select></h2><div id="lvWh" class="feed empty">기다리는 중</div></section>
  </div>
  <section><button id="lvMemo" class="btn">📝 시세 메모 저장 (.md)</button><div class="note">메모에는 저장 시각과 각 숫자의 거래소 측정 시각이 함께 적힙니다. 실시간 숫자는 참고용이며 봇의 4시간 판단과는 무관합니다.</div></section>`;
  $('lvIv').onclick = e => { const iv = e.target.dataset?.iv; if (iv) { S.iv = iv; store.set('liveIv', iv); restart(); } };
  $('lvSym').onchange = () => { const v = $('lvSym').value.trim().toUpperCase(); const s = v.endsWith('USDT') ? v : v + 'USDT'; if (s !== S.sym) { S.sym = s; store.set('liveSym', s); restart(); } };
  $('lvWhale').onchange = e => { S.whaleMin = +e.target.value; store.set('whaleMin', S.whaleMin); S.whales = []; renderFeeds(); };
  $('lvMemo').onclick = memo;
  $('lvCards').onclick = e => { const c = e.target.closest('[data-sym]'); if (c) { S.sym = c.dataset.sym; $('lvSym').value = S.sym; store.set('liveSym', S.sym); restart(); } };
  window.addEventListener('resize', () => drawChart());
  await syncTime();
  perpSymbols().then(l => { $('lvSyms').innerHTML = l.map(s => `<option value="${s}">`).join(''); }).catch(() => {});
  await restart();
  setInterval(watchdog, 5000);
  setInterval(loadStats, 60e3);
  setInterval(() => { renderFund(); renderConn(); }, 1000);
  setInterval(syncTime, 10 * 60e3);
}

async function restart() {
  [...$('lvIv').children].forEach(b => b.classList.toggle('on', b.dataset.iv === S.iv));
  S.candles = []; S.liq = []; S.whales = []; S.stats = {};
  renderFeeds();
  await Promise.allSettled([loadChart(), loadTickers(), loadMark(), loadStats()]);
  connect();
}

async function loadChart() {
  try { S.candles = await klines(S.sym, S.iv, 300); S.at.kline = now(); drawChart(); }
  catch (e) { $('lvChartNote').textContent = '차트를 불러오지 못했습니다: ' + e.message; }
}
async function loadTickers() {
  const syms = [...new Set([...CARDS, S.sym])];
  const all = await api('/fapi/v1/ticker/24hr').catch(() => []);
  for (const t of all) if (syms.includes(t.symbol)) S.tick[t.symbol] = { c: +t.lastPrice, P: +t.priceChangePercent, q: +t.quoteVolume, h: +t.highPrice, l: +t.lowPrice, E: t.closeTime };
  S.at.ticker = now(); renderCards(); renderQuote();
}
async function loadMark() {
  try { const m = await api('/fapi/v1/premiumIndex', { symbol: S.sym }); S.mark[S.sym] = { p: +m.markPrice, i: +m.indexPrice, r: +m.lastFundingRate, T: m.nextFundingTime, E: m.time }; S.at.mark = now(); renderQuote(); renderFund(); } catch { /* next tick */ }
}

// OI (4h change from 5-minute history), whole-market account ratio, top-trader position ratio, taker flow.
async function loadStats() {
  const s = S.sym, p = { symbol: s, period: '5m' };
  const [oi, acc, top, oiNow] = await Promise.allSettled([
    api('/futures/data/openInterestHist', { ...p, limit: 49 }), api('/futures/data/globalLongShortAccountRatio', { ...p, limit: 1 }),
    api('/futures/data/topLongShortPositionRatio', { ...p, limit: 1 }), api('/fapi/v1/openInterest', { symbol: s })]);
  if (s !== S.sym) return;
  const st = {};
  if (oi.status === 'fulfilled' && oi.value.length) {
    const last = oi.value.at(-1), ago = oi.value.find(x => x.timestamp === last.timestamp - 4 * 3600e3);
    st.oi = { qty: +last.sumOpenInterest, usdt: +last.sumOpenInterestValue, chg4h: ago ? (+last.sumOpenInterest / +ago.sumOpenInterest - 1) * 100 : null, t: last.timestamp };
  }
  if (oiNow.status === 'fulfilled') st.oiNow = { qty: +oiNow.value.openInterest, t: oiNow.value.time };
  if (acc.status === 'fulfilled' && acc.value[0]) st.acc = { long: +acc.value[0].longAccount * 100, t: acc.value[0].timestamp };
  if (top.status === 'fulfilled' && top.value[0]) st.top = { long: +top.value[0].longAccount * 100, ratio: +top.value[0].longShortRatio, t: top.value[0].timestamp };
  S.stats = st; renderStats();
}

function connect() {
  try { S.ws?.close(); } catch { /* ignore */ }
  const l = S.sym.toLowerCase();
  const streams = [...new Set([...CARDS.map(s => s.toLowerCase() + '@ticker'), l + '@ticker', l + '@markPrice@1s', `${l}@kline_${S.iv}`, l + '@forceOrder', l + '@aggTrade'])];
  const ws = new WebSocket(WS + streams.join('/'));
  S.ws = ws;
  ws.onopen = () => { S.wsTries = 0; renderConn(); };
  ws.onclose = () => { if (S.ws !== ws) return; const d = Math.min(30e3, 1000 * 2 ** S.wsTries++); setTimeout(() => { if (S.ws === ws) connect(); }, d); renderConn(); };
  ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  ws.onmessage = ev => { if (S.ws === ws) onMsg(JSON.parse(ev.data)); };
}

function onMsg({ stream, data: d }) {
  if (!d) return;
  if (stream.endsWith('@ticker')) { S.tick[d.s] = { c: +d.c, P: +d.P, q: +d.q, h: +d.h, l: +d.l, E: d.E }; S.at.ticker = now(); renderCards(); if (d.s === S.sym) renderQuote(); }
  else if (stream.includes('@markPrice')) { S.mark[d.s] = { p: +d.p, i: +d.i, r: +d.r, T: d.T, E: d.E }; S.at.mark = now(); renderQuote(); }
  else if (stream.includes('@kline_')) {
    const k = d.k; if (k.i !== S.iv || d.s !== S.sym) return;
    const c = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, ct: k.T, tb: +k.V };
    const last = S.candles.at(-1);
    if (last && last.t === c.t) S.candles[S.candles.length - 1] = c; else if (!last || c.t > last.t) { S.candles.push(c); if (S.candles.length > 400) S.candles.shift(); }
    S.at.kline = now(); drawChart();
  } else if (stream.endsWith('@forceOrder')) {
    const o = d.o; const q = +o.z || +o.q, p = +o.ap || +o.p;
    S.liq.unshift({ t: o.T, side: o.S, qty: q, price: p, usd: q * p }); S.liq = S.liq.slice(0, 30); renderFeeds();
  } else if (stream.endsWith('@aggTrade')) {
    const usd = +d.p * +d.q;
    if (usd >= S.whaleMin) { S.whales.unshift({ t: d.T, buy: !d.m, price: +d.p, usd }); S.whales = S.whales.slice(0, 30); renderFeeds(); }
  }
}

// If the stream goes quiet, fall back to REST so numbers never silently freeze.
async function watchdog() {
  const t = now();
  if (t - (S.at.ticker ?? 0) > STALE.ticker) await loadTickers();
  if (t - (S.at.mark ?? 0) > STALE.ticker) await loadMark();
  if (t - (S.at.kline ?? 0) > STALE.kline) {
    try { const k = await klines(S.sym, S.iv, 2); for (const c of k) { const i = S.candles.findIndex(x => x.t === c.t); if (i >= 0) S.candles[i] = c; else if (c.t > (S.candles.at(-1)?.t ?? 0)) S.candles.push(c); } S.at.kline = now(); drawChart(); } catch { /* next */ }
  }
}

const age = k => (S.at[k] ? (now() - S.at[k]) / 1000 : Infinity);
function renderConn() {
  const open = S.ws?.readyState === 1, stale = age('ticker') * 1000 > STALE.ticker || age('kline') * 1000 > STALE.kline;
  const el = $('lvConn'); if (!el) return;
  el.textContent = open && !stale ? '실시간 연결됨' : open ? '지연 — 다시 조회 중' : '재연결 중 (REST로 대체)';
  el.className = 'pill ' + (open && !stale ? 'ok' : 'bad');
}

function renderCards() {
  $('lvCards').innerHTML = CARDS.map(s => { const t = S.tick[s] ?? {};
    return `<button class="card ${s === S.sym ? 'on' : ''}" data-sym="${s}"><span>${short(s)}</span><b>${px(t.c)}</b><em class="${cls(t.P)}">${sgn(t.P)}%</em></button>`; }).join('');
}

function renderQuote() {
  const t = S.tick[S.sym] ?? {}, m = S.mark[S.sym] ?? {};
  $('lvQuote').innerHTML = `<div><span>현재가</span><b>${px(t.c)}</b></div><div><span>24시간</span><b class="${cls(t.P)}">${sgn(t.P)}%</b></div>
  <div><span>표시가격</span><b>${px(m.p)}</b></div><div><span>지수가격</span><b>${px(m.i)}</b></div>
  <div><span>24시간 고가 / 저가</span><b>${px(t.h)} / ${px(t.l)}</b></div><div><span>거래대금(24시간)</span><b>${t.q ? f(t.q / 1e6, 0) + 'M$' : '-'}</b></div>`;
}

function renderFund() {
  const m = S.mark[S.sym]; if (!m || !$('lvFund')) return;
  const left = Math.max(0, m.T - now()), h = Math.floor(left / 3600e3), mi = Math.floor(left % 3600e3 / 60e3), se = Math.floor(left % 60e3 / 1000);
  const r = m.r * 100;
  $('lvFund').className = '';
  $('lvFund').innerHTML = `<div class="pos"><div><span>표시 펀딩률 (다음 정산 예상)</span><b class="${cls(-r)}">${sgn(r, 4)}%</b></div><div><span>다음 정산까지</span><b>${h}:${String(mi).padStart(2, '0')}:${String(se).padStart(2, '0')}</b></div></div>
  <div class="note">${r > 0 ? '+ 이면 롱이 숏에게 냄 (롱 쏠림)' : '− 이면 숏이 롱에게 냄 (숏 쏠림)'} · 실제 정산 값은 정산 순간에 확정되어 달라질 수 있습니다. 측정 ${utc(m.E)}</div>`;
}

function renderStats() {
  const st = S.stats, c = S.candles.at(-1);
  const tb = c && c.v > 0 ? c.tb / c.v * 100 : null;
  const old = t => (t && now() - t > STALE.stats ? ' <span class="tag VETO">지연</span>' : '');
  const row = (k, v, n, t) => `<tr><td>${k}</td><td><b>${v}</b>${old(t)}</td><td class="mute wrap">${n}</td></tr>`;
  $('lvStats').className = 'tw';
  $('lvStats').innerHTML = `<table>
  ${row('전체 계정 롱 비중', st.acc ? f(st.acc.long, 1) + '%' : '-', '바이낸스 전체 계정 중 롱 계정 비율 (5분 통계). 개인만의 수치는 아님', st.acc?.t)}
  ${row('상위 트레이더 롱 비중', st.top ? f(st.top.long, 1) + '%' : '-', '상위 계좌의 포지션 규모 기준 (5분 통계)', st.top?.t)}
  ${row('미결제약정', st.oi ? f(st.oi.usdt / 1e6, 1) + 'M$' : '-', '시장에 걸려 있는 전체 포지션 규모', st.oi?.t)}
  ${row('미결제약정 4시간 변화', st.oi?.chg4h != null ? sgn(st.oi.chg4h, 2) + '%' : '-', '정확히 4시간 전 5분 통계와 비교', st.oi?.t)}
  ${row(`테이커 매수 비중 (${S.iv} 진행 중 봉)`, tb != null ? f(tb, 1) + '%' : '-', '이번 봉 시작 이후 시장가 매수량 ÷ 전체 거래량. 봉이 끝나기 전까지 계속 바뀜', null)}
  </table><div class="note">${interpret(st, c)} 통계 시각 ${utc(st.acc?.t ?? st.oi?.t)} (KST ${kst(st.acc?.t ?? st.oi?.t)}) · 1분마다 갱신</div>`;
}

function interpret(st, c) {
  if (!st.oi?.chg4h || S.candles.length < 2) return '';
  const k = S.candles, back = k.find(x => x.t >= (k.at(-1).t - 4 * 3600e3)) ?? k[0];
  const pUp = c.c > back.o, oiUp = st.oi.chg4h > 0;
  const msg = pUp && oiUp ? '가격↑ 미결제약정↑: 새 롱이 들어오는 중일 수 있음.' : !pUp && oiUp ? '가격↓ 미결제약정↑: 새 숏이 들어오는 중일 수 있음.'
    : pUp ? '가격↑ 미결제약정↓: 숏 정리(숏 커버링) 가능성.' : '가격↓ 미결제약정↓: 롱 정리 가능성.';
  return msg + ' (참고용 해석 — 강제청산 여부는 이것만으로 확정할 수 없음)';
}

function renderFeeds() {
  const liq = $('lvLiq'), wh = $('lvWh'); if (!liq) return;
  if (S.liq.length) { liq.className = 'feed'; liq.innerHTML = S.liq.map(x => `<div><span class="mute">${kst(x.t)}</span> <b class="${x.side === 'SELL' ? 'down' : 'up'}">${x.side === 'SELL' ? '롱 청산' : '숏 청산'}</b> ${f(x.usd / 1000, 1)}K$ @ ${px(x.price)}</div>`).join(''); }
  else { liq.className = 'feed empty'; liq.textContent = '기다리는 중 — 청산이 생기면 바로 보입니다'; }
  if (S.whales.length) { wh.className = 'feed'; wh.innerHTML = S.whales.map(x => `<div><span class="mute">${kst(x.t)}</span> <b class="${x.buy ? 'up' : 'down'}">${x.buy ? '시장가 매수' : '시장가 매도'}</b> ${f(x.usd / 1000, 0)}K$ @ ${px(x.price)}</div>`).join(''); }
  else { wh.className = 'feed empty'; wh.textContent = '기다리는 중'; }
}

function drawChart() {
  const el = $('lvChart'); if (!el || !S.candles.length) return;
  const narrow = (el.clientWidth || 600) < 520;
  const { ctx, w, h } = canvas(el, narrow ? 300 : 380);
  const k = S.candles.slice(narrow ? -80 : -140), padR = 62, padB = 22, ch = h - padB, cw = w - padR;
  const closes = S.candles.map(x => x.c), e20 = ema(closes, 20).slice(-k.length), e50 = ema(closes, 50).slice(-k.length);
  let hi = Math.max(...k.map(x => x.h)), lo = Math.min(...k.map(x => x.l)); const pad = (hi - lo) * 0.06 || hi * 0.01; hi += pad; lo -= pad;
  const y = v => (hi - v) / (hi - lo) * ch, step = cw / k.length, bw = Math.max(1, step * 0.65);
  const up = cssVar('--up'), down = cssVar('--down'), line = cssVar('--line'), mute = cssVar('--mute'), ink = cssVar('--ink');
  ctx.clearRect(0, 0, w, h);
  ctx.font = '11px system-ui'; ctx.fillStyle = mute; ctx.strokeStyle = line; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, yy = y(v); ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(cw, yy); ctx.stroke(); ctx.fillText(px(v), cw + 6, Math.min(ch - 2, Math.max(11, yy + 4))); }
  k.forEach((c, i) => {
    const x = i * step + step / 2, col = c.c >= c.o ? up : down;
    ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x, y(c.h)); ctx.lineTo(x, y(c.l)); ctx.stroke();
    ctx.fillStyle = col; const top = y(Math.max(c.o, c.c)); ctx.fillRect(x - bw / 2, top, bw, Math.max(1, y(Math.min(c.o, c.c)) - top));
  });
  const path = (arr, col) => { ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); let s = false; arr.forEach((v, i) => { if (v == null) return; const x = i * step + step / 2; s ? ctx.lineTo(x, y(v)) : ctx.moveTo(x, y(v)); s = true; }); ctx.stroke(); ctx.lineWidth = 1; };
  path(e20, cssVar('--accent')); path(e50, cssVar('--warn'));
  const last = k.at(-1), ly = y(last.c);
  ctx.setLineDash([3, 3]); ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(cw, ly); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = last.c >= last.o ? up : down; ctx.fillRect(cw + 2, ly - 9, padR - 4, 18); ctx.fillStyle = '#fff'; ctx.fillText(px(last.c), cw + 6, ly + 4);
  ctx.fillStyle = mute;
  const nLab = narrow ? 3 : 5;
  for (let j = 0; j < nLab; j++) { const i = Math.floor((k.length - 1) * j / (nLab - 1)); const d = new Date(k[i].t + 9 * 3600e3); const lab = ['1d', '3d', '1w', '1M'].includes(S.iv) ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; ctx.fillText(lab, Math.min(cw - 60, Math.max(0, i * step - 20)), h - 6); }
  $('lvChartNote').innerHTML = `${esc(short(S.sym))} ${S.iv} · <span style="color:${cssVar('--accent')}">━ EMA20</span> <span style="color:${cssVar('--warn')}">━ EMA50</span> · 시각은 한국 시간 · 마지막 봉은 아직 끝나지 않은 봉입니다`;
  renderStats();
}

function memo() {
  const t = S.tick[S.sym] ?? {}, m = S.mark[S.sym] ?? {}, st = S.stats, c = S.candles.at(-1);
  const saved = now(), name = `QuantDesk_${short(S.sym)}_${new Date(saved).toISOString().slice(0, 16).replace(/[-:T]/g, '')}Z.md`;
  const L = [`# 시세 메모 · ${S.sym}`, '', `- 저장 시각: ${utc(saved)} (KST ${kst(saved)})`, `- 차트 간격: ${S.iv} (진행 중인 봉 포함 — 확정값 아님)`, '',
    '| 항목 | 값 | 거래소 측정 시각 (UTC) |', '|---|---|---|',
    `| 현재가 | ${t.c ?? '-'} | ${utc(t.E)} |`, `| 24시간 변화 | ${t.P ?? '-'}% | ${utc(t.E)} |`,
    `| 표시가격 / 지수 | ${m.p ?? '-'} / ${m.i ?? '-'} | ${utc(m.E)} |`, `| 표시 펀딩률 | ${m.r != null ? (m.r * 100).toFixed(4) + '%' : '-'} (다음 정산 ${utc(m.T)}) | ${utc(m.E)} |`,
    `| 미결제약정 | ${st.oi ? st.oi.qty + ' (' + (st.oi.usdt / 1e6).toFixed(1) + 'M$)' : '-'} | ${utc(st.oi?.t)} (5분 통계) |`,
    `| 미결제약정 4시간 변화 | ${st.oi?.chg4h != null ? st.oi.chg4h.toFixed(2) + '%' : '-'} | ${utc(st.oi?.t)} |`,
    `| 전체 계정 롱 비중 | ${st.acc ? st.acc.long.toFixed(2) + '%' : '-'} | ${utc(st.acc?.t)} (5분 통계) |`,
    `| 상위 트레이더 롱 비중 | ${st.top ? st.top.long.toFixed(2) + '%' : '-'} | ${utc(st.top?.t)} (5분 통계) |`,
    `| 테이커 매수 비중 (${S.iv} 진행 중 봉) | ${c && c.v ? (c.tb / c.v * 100).toFixed(2) + '%' : '-'} | 봉 시작 ${utc(c?.t)} |`, '',
    '주의: 이 메모의 값은 저장 시각에만 유효합니다. 진행 중인 봉·표시 펀딩률은 확정 전 값입니다. 봇의 4시간 판단과는 별개입니다.'];
  download(name, L.join('\n'));
}
