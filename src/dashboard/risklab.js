// FACTOR tab: compare a base book and a changed book of BTC/ETH/SOL signed notionals.
// Factor model in factors.js (MKT = BTC, ALT = BTC-neutral peer basket, MOM = 30-day relative strength spread).
import { dailyCloses, $, esc, f, sgn, cls, short, store } from './common.js';
import { alignReturns, buildFactors, bookRisk, historicalVaR, shocks, PEERS, HELD } from './factors.js';

const FN = { MKT: 'BTC 시장', ALT: '알트 묶음 (BTC 효과 제거)', MOM: '모멘텀 (30일 상대강도)', SPECIFIC: '코인 고유 (설명 안 되는 부분)' };
const WINDOWS = [30, 60, 90, 180];
let aligned = null, getStatus = () => null;

export async function init(el, opts = {}) {
  getStatus = opts.getStatus ?? getStatus;
  const st = getStatus(), botBook = Object.fromEntries(HELD.map(s => [s, 0]));
  for (const p of st?.positions ?? []) if (botBook[p.symbol] != null) botBook[p.symbol] = Math.round((p.side === 'SHORT' ? -1 : 1) * p.notional * 100) / 100;
  const base = store.get('flBase', botBook), chg = store.get('flChg', botBook);
  const eq = store.get('flEq', st?.equity ? Math.round(st.equity * 100) / 100 : 10000);
  const inputs = (id, b) => HELD.map(s => `<label>${short(s)}<input type="number" step="any" id="${id}${s}" value="${b[s] ?? 0}"></label>`).join('');
  el.innerHTML = `
  <section><h2>포지션 넣기 <span class="mute" style="font-weight:400">(USDT, 숏은 마이너스)</span></h2>
    <div class="flgrid"><div><h3>지금 (기준)</h3>${inputs('fb', base)}</div><div><h3>바꾸면 (변경안)</h3>${inputs('fc', chg)}</div>
    <div><h3>계산 조건</h3><label>계좌 금액<input type="number" step="any" id="flEq" value="${eq}"></label>
    <label>추정 기간<select id="flWin">${WINDOWS.map(w => `<option ${w === store.get('flWin', 60) ? 'selected' : ''} value="${w}">${w}일</option>`).join('')}</select></label></div></div>
    <div class="row"><button class="btn" id="flRun">계산</button><button class="btn ghost" id="flBot">봇 포지션 불러오기</button><button class="btn ghost" id="flEx">예시: SOL 3,000 → 1,500 (계좌 10,000)</button></div>
    <div class="note" id="flMsg"></div></section>
  <div id="flOut"></div>`;
  $('flRun').onclick = run;
  $('flBot').onclick = () => { HELD.forEach(s => { $('fb' + s).value = botBook[s]; $('fc' + s).value = botBook[s]; }); if (st?.equity) $('flEq').value = Math.round(st.equity * 100) / 100; run(); };
  $('flEx').onclick = () => { HELD.forEach(s => { $('fb' + s).value = s === 'SOLUSDT' ? 3000 : 0; $('fc' + s).value = s === 'SOLUSDT' ? 1500 : 0; }); $('flEq').value = 10000; run(); };
  run();
}

const read = id => Object.fromEntries(HELD.map(s => [s, +$(id + s).value || 0]));

async function load() {
  if (aligned) return aligned;
  $('flMsg').textContent = `바이낸스 일봉 ${HELD.length + PEERS.length}종목 불러오는 중…`;
  const need = Math.max(...WINDOWS) + 31 + 5;
  const got = await Promise.all([...HELD, ...PEERS].map(s => dailyCloses(s, need).then(v => [s, v]).catch(() => [s, null])));
  const ok = Object.fromEntries(got.filter(([, v]) => v?.length > 40));
  aligned = alignReturns(ok);
  aligned.missing = got.filter(([, v]) => !(v?.length > 40)).map(([s]) => s);
  return aligned;
}

async function run() {
  const base = read('fb'), chg = read('fc'), eq = +$('flEq').value || 0, win = +$('flWin').value;
  store.set('flBase', base); store.set('flChg', chg); store.set('flEq', eq); store.set('flWin', win);
  try {
    const al = await load();
    const models = Object.fromEntries(WINDOWS.filter(w => al.R.BTCUSDT.length >= w + 31).map(w => [w, buildFactors(al, { window: w })]));
    const m = models[win] ?? Object.values(models).at(-1);
    if (!m) throw new Error('자료가 부족합니다');
    const rb = bookRisk(m, base, eq), rc = bookRisk(m, chg, eq);
    const vb = historicalVaR(al, base, { window: m.window }), vc = historicalVaR(al, chg, { window: m.window });
    const sb = shocks(m, base), sc = shocks(m, chg);
    const end = new Date(m.days.at(-1)).toISOString().slice(0, 10);
    $('flMsg').textContent = `기준일 ${end} UTC · ${m.window}일 추정 · 비교군 ${m.peersUsed.length}종목${al.missing.length ? ' · 못 불러온 종목: ' + al.missing.map(short).join(', ') : ''}`;
    const cell = (a, b, d = 2, suf = '') => `<td>${f(a, d)}${suf}</td><td>${f(b, d)}${suf}</td><td class="${cls(-(b - a))}">${sgn(b - a, d)}${suf}</td>`;
    const pct = v => eq > 0 ? v / eq * 100 : null;
    let h = `<section><h2>결과 요약 (하루 기준)</h2><div class="tw"><table><tr><th></th><th>지금</th><th>바꾸면</th><th>차이</th></tr>
      <tr><td>보통 하루 흔들림 (1σ, USDT)</td>${cell(rb.dailyVolUsdt, rc.dailyVolUsdt)}</tr>
      <tr><td>계좌 대비</td>${cell(pct(rb.dailyVolUsdt), pct(rc.dailyVolUsdt), 2, '%')}</tr>
      <tr><td>과거 95% 나쁜 날 (VaR)</td>${cell(vb?.var, vc?.var)}</tr>
      <tr><td>그보다 나쁜 날 평균 (꼬리 손실)</td>${cell(vb?.es, vc?.es)}</tr>
      <tr><td>모든 코인 동시 −10%</td>${cell(sb.allCoins, sc.allCoins)}</tr>
      <tr><td>BTC −10% (베타만큼 따라감)</td>${cell(sb.btcLed, sc.btcLed)}</tr>
      <tr><td>총 명목금액 (롱+숏 크기)</td>${cell(rb.gross, rc.gross, 0)}</tr>
      <tr><td>순 명목금액 (롱−숏)</td>${cell(rb.net, rc.net, 0)}</tr></table></div>
      <div class="note">흔들림 = 요인 모형 추정. VaR·꼬리 손실 = 최근 ${m.window}일 실제 일별 수익률로 계산(과거 기준, 미래 보장 아님). 마이너스 = 손실.</div></section>`;
    h += `<div class="grid2"><section><h2>위험이 어디서 오나 (분산 기여율)</h2><div class="tw"><table><tr><th>요인</th><th>지금</th><th>바꾸면</th></tr>
      ${Object.keys(FN).map(k => `<tr><td>${FN[k]}</td><td>${f(rb.contributionPct[k], 1)}%</td><td>${f(rc.contributionPct[k], 1)}%</td></tr>`).join('')}</table></div>
      <div class="note">각 요인이 전체 흔들림(분산)에서 차지하는 비율. 합계 100%. 코인별 수익률과는 다른 개념입니다.</div></section>
      <section><h2>요인 노출 (USDT)</h2><div class="tw"><table><tr><th>요인</th><th>지금</th><th>바꾸면</th></tr>
      ${m.names.map(k => `<tr><td>${FN[k]}</td><td>${sgn(rb.exposure[k], 0)}</td><td>${sgn(rc.exposure[k], 0)}</td></tr>`).join('')}</table></div>
      <div class="note">예: BTC 시장 노출 −1,000 = BTC가 1% 오르면 약 10 USDT 손해 보는 위치.</div></section></div>`;
    h += `<section><h2>코인별 요인 민감도 (${m.window}일)</h2><div class="tw"><table><tr><th>코인</th><th>BTC 시장</th><th>알트 묶음</th><th>모멘텀</th><th>설명력 R²</th><th>고유 변동성(일)</th></tr>
      ${Object.entries(m.loads).map(([s, l]) => `<tr><td><b>${short(s)}</b></td><td>${f(l.b.MKT)}</td><td>${f(l.b.ALT)}</td><td>${f(l.b.MOM)}</td><td>${f(l.r2 * 100, 0)}%</td><td>${f(Math.sqrt(l.specVar) * 100, 2)}%</td></tr>`).join('')}</table></div>
      <div class="note">BTC는 시장 요인 그 자체라 1.00 / 고유 0으로 나옵니다.</div></section>`;
    // stability across estimation windows
    const rows = Object.entries(models).map(([w, mm]) => { const a = bookRisk(mm, base, eq), b = bookRisk(mm, chg, eq); return `<tr><td>${w}일</td><td>${f(a.dailyVolUsdt)}</td><td>${f(b.dailyVolUsdt)}</td><td>${f(mm.loads.SOLUSDT?.b.MKT)}</td><td>${f(mm.loads.ETHUSDT?.b.MKT)}</td></tr>`; }).join('');
    h += `<section><h2>점검 1 · 추정 기간을 바꿔도 비슷한가</h2><div class="tw"><table><tr><th>기간</th><th>지금 흔들림</th><th>바꾸면 흔들림</th><th>SOL의 BTC 민감도</th><th>ETH의 BTC 민감도</th></tr>${rows}</table></div>
      <div class="note">기간마다 숫자가 크게 다르면 결과를 덜 믿어야 합니다.</div></section>`;
    const hs = Object.keys(m.residCorr).filter(s => s !== 'BTCUSDT');
    const big = [];
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) { const c = m.residCorr[hs[i]][hs[j]]; if (Math.abs(c) > 0.3) big.push(`${short(hs[i])}–${short(hs[j])} ${f(c)}`); }
    h += `<section><h2>점검 2 · 모형 가정과 한계</h2><ul class="list">
      <li>잔차 상관 (고유 부분끼리, 0에 가까워야 가정이 맞음): ${hs.length > 1 ? hs.map((a, i) => hs.slice(i + 1).map(b => `${short(a)}–${short(b)} <b>${f(m.residCorr[a][b])}</b>`).join(', ')).filter(Boolean).join(', ') : '-'}
        ${big.length ? `<div class="warnbox">⚠️ ${esc(big.join(', '))}: 고유 부분끼리도 같이 움직임 → 실제 위험이 표보다 클 수 있음</div>` : ''}</li>
      <li>비교군 고정 편향: 알트 묶음은 지금 거래되는 ${m.peersUsed.length}종목(${m.peersUsed.map(short).join(', ')})으로 고정. 과거에 사라진 코인은 빠져 있음.</li>
      <li>직교화 순서: BTC → 알트 → 모멘텀 순서로 앞 요인 효과를 뺍니다. 순서를 바꾸면 기여율 배분이 달라집니다.</li>
      <li>중립화 후 총 명목: 순 노출을 0으로 맞춰도 총 명목(${f(rc.gross, 0)} USDT)만큼 고유 위험과 수수료는 남습니다.</li>
      <li>Bloomberg·MSCI의 독점 자료나 모형이 아니라 바이낸스 공개 일봉으로 만든 단순화 모형입니다. 수익 전망이 아닙니다.</li></ul></section>`;
    $('flOut').innerHTML = h;
  } catch (e) { $('flMsg').textContent = '계산 실패: ' + e.message; }
}
