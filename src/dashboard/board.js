// MARKET BOARD: every Binance USDT perpetual, refreshed each minute. Watchlist + price alerts (only while
// this page is open) + period comparison of up to 5 coins (price return and difference vs BTC).
import { api, perpSymbols, klines, $, esc, f, sgn, cls, px, kst, short, store, cssVar, canvas } from './common.js';

const B = { rows: [], fund: {}, sort: store.get('bSort', ['q', -1]), q: '', onlyWatch: store.get('bOnly', false),
  watch: new Set(store.get('watch', ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'])), alerts: store.get('alerts', []), at: 0, cmp: store.get('cmp', ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']), cmpDays: store.get('cmpDays', 30) };

export async function init(el) {
  el.innerHTML = `
  <div id="bAlertMsg"></div>
  <section>
    <div class="row"><input id="bQ" placeholder="코인 검색 (예: SOL)" autocomplete="off"><label class="chk"><input type="checkbox" id="bOnly" ${B.onlyWatch ? 'checked' : ''}> ⭐ 관심만</label><span class="pill" id="bUpd">불러오는 중</span></div>
    <div class="tw board"><table id="bTbl"></table></div>
    <div class="note">바이낸스 USDT 무기한 선물 전체 · 1분마다 갱신 · ⭐를 누르면 관심 종목. 펀딩률은 다음 정산 예상값.</div>
  </section>
  <section><h2>가격 알림 <span class="mute" style="font-weight:400">(이 화면이 열려 있는 동안만 작동)</span></h2>
    <div class="row"><input id="aSym" list="bSyms" placeholder="종목" style="width:110px"><select id="aDir"><option value="above">이상</option><option value="below">이하</option></select><input id="aPx" type="number" step="any" placeholder="가격" style="width:120px"><button class="btn" id="aAdd">추가</button></div>
    <datalist id="bSyms"></datalist><div id="aList"></div></section>
  <section><h2>기간 수익률 비교 (최대 5개)</h2>
    <div class="row"><input id="cIn" list="bSyms" placeholder="종목 추가" style="width:120px"><button class="btn" id="cAdd">추가</button>
    <div class="seg" id="cDays">${[7, 30, 90, 180, 365].map(d => `<button data-d="${d}">${d}일</button>`).join('')}</div></div>
    <div id="cChips" class="chips"></div><canvas id="cChart" class="chart"></canvas><div class="tw" id="cTbl"></div>
    <div class="note">일봉 종가 기준 가격 수익률 · "BTC 대비"는 같은 기간 BTC 수익률을 뺀 값 · 펀딩비·수수료는 포함하지 않음</div></section>`;
  $('bQ').oninput = e => { B.q = e.target.value.trim().toUpperCase(); render(); };
  $('bOnly').onchange = e => { B.onlyWatch = e.target.checked; store.set('bOnly', B.onlyWatch); render(); };
  $('bTbl').onclick = e => {
    const th = e.target.closest('th[data-k]'); if (th) { const k = th.dataset.k; B.sort = [k, B.sort[0] === k ? -B.sort[1] : -1]; store.set('bSort', B.sort); return render(); }
    const st = e.target.closest('[data-star]'); if (st) { const s = st.dataset.star; B.watch.has(s) ? B.watch.delete(s) : B.watch.add(s); store.set('watch', [...B.watch]); render(); }
  };
  $('aAdd').onclick = addAlert;
  $('aList').onclick = e => { const i = e.target.dataset?.del; if (i != null) { B.alerts.splice(+i, 1); store.set('alerts', B.alerts); renderAlerts(); } };
  $('cAdd').onclick = () => { const s = norm($('cIn').value); if (s && !B.cmp.includes(s) && B.cmp.length < 5) { B.cmp.push(s); store.set('cmp', B.cmp); $('cIn').value = ''; compare(); } };
  $('cChips').onclick = e => { const s = e.target.dataset?.rm; if (s) { B.cmp = B.cmp.filter(x => x !== s); store.set('cmp', B.cmp); compare(); } };
  $('cDays').onclick = e => { const d = +e.target.dataset?.d; if (d) { B.cmpDays = d; store.set('cmpDays', d); compare(); } };
  window.addEventListener('resize', () => drawCompare());
  perpSymbols().then(l => { $('bSyms').innerHTML = l.map(s => `<option value="${s}">`).join(''); }).catch(() => {});
  renderAlerts();
  await refresh(); compare();
  setInterval(refresh, 60e3);
}

const norm = v => { v = String(v || '').trim().toUpperCase(); return v ? (v.endsWith('USDT') ? v : v + 'USDT') : ''; };

async function refresh() {
  try {
    const [syms, t, p] = await Promise.all([perpSymbols(), api('/fapi/v1/ticker/24hr'), api('/fapi/v1/premiumIndex')]);
    const ok = new Set(syms);
    B.rows = t.filter(x => ok.has(x.symbol)).map(x => ({ s: x.symbol, c: +x.lastPrice, P: +x.priceChangePercent, q: +x.quoteVolume, h: +x.highPrice, l: +x.lowPrice }));
    for (const m of p) B.fund[m.symbol] = +m.lastFundingRate * 100;
    for (const r of B.rows) r.fr = B.fund[r.s];
    B.at = Date.now(); $('bUpd').textContent = `${B.rows.length}종목 · ${kst(B.at)}`; $('bUpd').className = 'pill ok';
    render(); checkAlerts();
  } catch (e) { $('bUpd').textContent = '갱신 실패: ' + e.message; $('bUpd').className = 'pill bad'; }
}

function render() {
  const [k, dir] = B.sort;
  let rows = B.rows.filter(r => (!B.q || r.s.includes(B.q)) && (!B.onlyWatch || B.watch.has(r.s)));
  rows.sort((a, b) => (k === 's' ? a.s.localeCompare(b.s) : (a[k] ?? -1e18) - (b[k] ?? -1e18)) * dir);
  const head = (key, label) => `<th data-k="${key}" class="sort">${label}${B.sort[0] === key ? (B.sort[1] < 0 ? ' ▼' : ' ▲') : ''}</th>`;
  $('bTbl').innerHTML = `<tr><th></th>${head('s', '종목')}${head('c', '가격')}${head('P', '24시간')}${head('q', '거래대금')}${head('fr', '펀딩률')}${head('h', '고가')}${head('l', '저가')}</tr>` +
    rows.slice(0, 300).map(r => `<tr><td><button class="star ${B.watch.has(r.s) ? 'on' : ''}" data-star="${r.s}" aria-label="관심">${B.watch.has(r.s) ? '★' : '☆'}</button></td><td><b>${esc(short(r.s))}</b></td><td>${px(r.c)}</td><td class="${cls(r.P)}">${sgn(r.P)}%</td><td>${f(r.q / 1e6, 1)}M</td><td class="${cls(-(r.fr ?? 0))}">${r.fr != null ? sgn(r.fr, 4) + '%' : '-'}</td><td>${px(r.h)}</td><td>${px(r.l)}</td></tr>`).join('') +
    (rows.length ? '' : '<tr><td colspan="8" class="empty">해당 종목 없음</td></tr>');
}

function addAlert() {
  const s = norm($('aSym').value), p = +$('aPx').value, d = $('aDir').value;
  if (!s || !(p > 0)) return;
  B.alerts.push({ s, d, p, hit: null }); store.set('alerts', B.alerts);
  $('aPx').value = '';
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  renderAlerts(); checkAlerts();
}
function renderAlerts() {
  $('aList').innerHTML = B.alerts.length ? `<div class="tw"><table><tr><th>종목</th><th>조건</th><th>상태</th><th></th></tr>${B.alerts.map((a, i) => `<tr><td>${esc(short(a.s))}</td><td>${px(a.p)} ${a.d === 'above' ? '이상' : '이하'}</td><td>${a.hit ? `<b class="up">도달 ${kst(a.hit)}</b>` : '<span class="mute">대기</span>'}</td><td><button class="btn sm" data-del="${i}">삭제</button></td></tr>`).join('')}</table></div>` : '<div class="empty">알림 없음</div>';
}
function checkAlerts() {
  const price = Object.fromEntries(B.rows.map(r => [r.s, r.c]));
  let changed = false;
  for (const a of B.alerts) {
    const c = price[a.s]; if (a.hit || !(c > 0)) continue;
    if (a.d === 'above' ? c >= a.p : c <= a.p) {
      a.hit = Date.now(); changed = true;
      const msg = `${short(a.s)} ${px(c)} — ${px(a.p)} ${a.d === 'above' ? '이상' : '이하'} 도달`;
      $('bAlertMsg').innerHTML = `<div class="warnbox">🔔 ${esc(msg)}</div>`;
      try { if (Notification.permission === 'granted') new Notification('가격 알림', { body: msg }); } catch { /* not supported */ }
    }
  }
  if (changed) { store.set('alerts', B.alerts); renderAlerts(); }
}

let cmpData = [];
async function compare() {
  [...$('cDays').children].forEach(b => b.classList.toggle('on', +b.dataset.d === B.cmpDays));
  $('cChips').innerHTML = B.cmp.map(s => `<span class="chip">${esc(short(s))} <button data-rm="${s}" aria-label="빼기">×</button></span>`).join('');
  const syms = [...new Set(['BTCUSDT', ...B.cmp])];
  const got = await Promise.all(syms.map(s => klines(s, '1d', B.cmpDays + 1).then(k => [s, k.filter(x => x.ct < Date.now())]).catch(() => [s, []])));
  const map = Object.fromEntries(got);
  const ret = s => { const k = map[s]; return k?.length > 1 ? (k.at(-1).c / k[0].c - 1) * 100 : null; };
  const btc = ret('BTCUSDT');
  cmpData = B.cmp.map(s => ({ s, k: map[s] ?? [], r: ret(s) }));
  $('cTbl').innerHTML = `<table><tr><th>종목</th><th>${B.cmpDays}일 수익률</th><th>BTC 대비</th><th>시작 → 끝</th></tr>${cmpData.map(x => `<tr><td><b>${esc(short(x.s))}</b></td><td class="${cls(x.r)}">${sgn(x.r, 1)}%</td><td class="${cls(x.r - btc)}">${x.r != null && btc != null ? sgn(x.r - btc, 1) + '%p' : '-'}</td><td class="mute">${px(x.k[0]?.c)} → ${px(x.k.at(-1)?.c)}</td></tr>`).join('')}</table>`;
  drawCompare();
}
const PALETTE = ['--accent', '--warn', '--up', '--down', '--mute'];
function drawCompare() {
  const el = $('cChart'); if (!el || !cmpData.length) return;
  const { ctx, w, h } = canvas(el, 220), padR = 52;
  const series = cmpData.filter(x => x.k.length > 1).map(x => x.k.map(k => (k.c / x.k[0].c - 1) * 100));
  if (!series.length) return;
  let hi = Math.max(0, ...series.flat()), lo = Math.min(0, ...series.flat()); const pd = (hi - lo) * 0.08 || 1; hi += pd; lo -= pd;
  const y = v => (hi - v) / (hi - lo) * (h - 10) + 5, n = Math.max(...series.map(s => s.length));
  ctx.clearRect(0, 0, w, h); ctx.font = '11px system-ui';
  ctx.strokeStyle = cssVar('--line'); ctx.fillStyle = cssVar('--mute');
  for (const v of [lo + pd, 0, hi - pd]) { ctx.beginPath(); ctx.moveTo(0, y(v)); ctx.lineTo(w - padR, y(v)); ctx.stroke(); ctx.fillText(sgn(v, 0) + '%', w - padR + 4, y(v) + 4); }
  cmpData.filter(x => x.k.length > 1).forEach((x, j) => {
    const s = series[j], col = cssVar(PALETTE[j % PALETTE.length]);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath();
    s.forEach((v, i) => { const xx = i / (n - 1) * (w - padR); i ? ctx.lineTo(xx, y(v)) : ctx.moveTo(xx, y(v)); }); ctx.stroke();
    ctx.fillStyle = col; ctx.fillText(short(x.s), 4 + j * 56, 14);
  });
  ctx.lineWidth = 1;
}
