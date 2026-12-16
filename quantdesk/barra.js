'use strict';
// Barra-style multi-factor risk (Trading- edition). Model is estimated on the server (barra.py) from free
// Binance data; this page only does the portfolio arithmetic: exposures, risk split, VaR / ES, crisis replays.
const bx={mode:0,rows:null,equity:null,model:null,stress:null,from:''};
function barraRisk(m,rows,equity){
 const k=m.factors.length,byS=new Map(m.coins.map(c=>[c.s,c])),F=m.cov;
 const held=rows.filter(r=>r.amt&&byS.has(r.s)),missing=rows.filter(r=>r.amt&&!byS.has(r.s)).map(r=>r.s);
 const x=Array(k).fill(0);
 for(const r of held){const c=byS.get(r.s);for(let j=0;j<k;j++)x[j]+=r.amt*c.x[j]}
 const Fx=x.map((_,a)=>x.reduce((s,v,b)=>s+F[a][b]*v,0));
 const facVar=x.reduce((s,v,a)=>s+v*Fx[a],0);
 const specVar=held.reduce((s,r)=>s+(r.amt*byS.get(r.s).spec)**2,0);
 const total=facVar+specVar,sig=Math.sqrt(Math.max(total,0));
 const factorContrib=x.map((v,a)=>total>0?v*Fx[a]/total:0);
 const assetContrib=held.map(r=>{const c=byS.get(r.s);const m1=c.x.reduce((s,v,a)=>s+v*Fx[a],0)+r.amt*c.spec**2;return {s:r.s,amt:r.amt,beta:c.beta,spec:c.spec,share:total>0?r.amt*m1/total:0}});
 // historical: revalue today's book with each of the last ~365 days of actual moves
 const pnl=[];
 for(let t=0;t<m.dates.length;t++){let v=0,ok=true;for(const r of held){const q=m.returns[r.s]?.[t];if(q==null){ok=false;break}v+=r.amt*(Math.exp(q)-1)}if(ok)pnl.push(v)}
 const sorted=[...pnl].sort((a,b)=>a-b),q=p=>sorted.length?sorted[Math.max(0,Math.floor(p*sorted.length)-1)]:null;
 const tail=p=>{const n=Math.max(1,Math.floor(p*sorted.length));return sorted.length?sorted.slice(0,n).reduce((s,v)=>s+v,0)/n:null};
 const gross=held.reduce((s,r)=>s+Math.abs(r.amt),0),net=held.reduce((s,r)=>s+r.amt,0);
 return {x,expo:x.map(v=>equity?v/equity:null),facVar,specVar,sig,sigPct:equity?sig/equity:null,factorContrib,assetContrib,missing,
  var95:1.645*sig,var99:2.326*sig,es95:2.063*sig,es99:2.665*sig,hVar95:q(.05),hVar99:q(.01),hEs95:tail(.05),hEs99:tail(.01),hDays:pnl.length,gross,net}
}
function barraStress(m,s,rows){
 const byS=new Map(m.coins.map(c=>[c.s,c]));
 return s.scenarios.map(sc=>{
  const btc=sc.moves.BTCUSDT;let v=0,proxied=[];
  for(const r of rows){if(!r.amt)continue;let mv=sc.moves[r.s];if(mv==null){if(btc==null)continue;mv=(byS.get(r.s)?.beta??1)*btc;proxied.push(r.s.replace('USDT',''))}v+=r.amt*mv}
  return {...sc,pnl:v,btc,proxied}
 })
}
function factorPage(){
 if(bx.mode===1){
  factorPage3();
  $('toolbar').querySelector('.tools')?.insertAdjacentHTML('afterbegin',segments('fxMode',['Barra 다요인','간단 3요인'],1));
  setSeg('fxMode',i=>{bx.mode=i;factorPage()});
  return
 }
 const epoch=++deskEpoch,ctrl=new AbortController(),alive=()=>epoch===deskEpoch;
 stopDesk=()=>{deskEpoch++;ctrl.abort()};
 $('toolbar').innerHTML=`<div class="flex"><h1>팩터 분석</h1><span class="tag">Barra 방식 · 7요인 · 코인 다수</span></div><div class="tools">${segments('fxMode',['Barra 다요인','간단 3요인'],0)}</div>`;
 setSeg('fxMode',i=>{bx.mode=i;factorPage()});
 $('view').innerHTML=`<div id="bxTop"><p class="hint">모형을 불러오는 중… (처음에는 30초쯤 걸릴 수 있습니다)</p></div>`;
 const demo=!onlineDesk&&window.QD_DEMO?.extra?.['barra/model'];
 if(!onlineDesk&&!demo){$('bxTop').innerHTML='<p class="notice">서버 연결 화면에서만 사용할 수 있습니다. 간단 3요인을 이용하세요.</p>';return}
 const get=p=>demo?Promise.resolve(window.QD_DEMO.extra['barra/'+p]):fetch('/extra/barra/'+p,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
 (async()=>{
  try{
   const [m,s,bot]=await Promise.all([bx.model&&Date.now()-bx.model.at<3600000?bx.model:get('model'),bx.stress||get('stress').catch(()=>null),
    bx.rows?null:demo?Promise.resolve(window.QD_DEMO.bot):fetch('/api/all',{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(r=>r.ok?r.json():null).catch(()=>null)]);
   if(!alive())return;
   bx.model=m;if(s)bx.stress=s;
   if(!bx.rows){
    const ps=bot?.status?.positions||[];
    bx.rows=ps.length?ps.map(p=>({s:p.symbol,amt:(p.side==='SHORT'?-1:1)*p.notional})):[{s:'BTCUSDT',amt:0},{s:'ETHUSDT',amt:0},{s:'SOLUSDT',amt:0}];
    bx.equity=+bot?.status?.equity>0?+bot.status.equity:1000;bx.from=ps.length?'내 봇 포지션':'빈 포트폴리오';
   }
   draw()
  }catch{if(alive())$('bxTop').innerHTML='<p class="notice">모형을 계산하지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>'}
 })();
 function draw(){
  const m=bx.model,coins=m.coins.map(c=>c.s);
  $('view').innerHTML=`<div class="row2"><section class="panel"><div class="between mb"><h2>포트폴리오</h2><small>${esc(bx.from)}</small></div>
   <p class="hint mb">롱은 +, 숏은 − 금액(USDT). 주문은 나가지 않습니다.</p>
   <div id="bxRows"></div><div class="flex mt">${button('bxAdd','+ 코인 추가')}${button('bxBot','내 봇 포지션 불러오기')}</div>
   <label class="mt">순자산 USDT <input id="bxEq" type="number" min="1" step="any" value="${bx.equity}"></label></section>
   <section class="panel"><h2 class="mb">위험 요약</h2><div id="bxSum"></div></section></div>
   <div class="row2 mt"><section class="panel"><h2 class="mb">요인 노출과 위험 기여</h2><div id="bxFac"></div></section>
   <section class="panel"><h2 class="mb">코인별 위험 기여</h2><div id="bxAsset"></div></section></div>
   <section class="panel mt"><h2 class="mb">실제 위기 재현 <small>지금 포트폴리오에 과거 위기 때 움직임을 적용</small></h2><div id="bxStress"></div></section>
   <section class="panel mt"><h2 class="mb">요인 성과 <small>매일 횡단면 회귀로 추정한 요인 수익률</small></h2><div id="bxPerf"></div></section>
   <details class="panel mt"><summary><b>코인별 요인 노출표 (${m.coins.length}개)</b></summary><div id="bxExpo" class="mt"></div></details>
   ${demo?'<p class="notice mt">데모: 모형은 '+when(m.at)+' KST에 계산한 스냅샷이고, 포트폴리오는 예시 금액입니다.</p>':''}<section class="panel mt text"><h2>모형 설명</h2><p class="hint mt">${esc(m.source)} · 기준일 ${esc(new Date(m.asof).toISOString().slice(0,10))} UTC · 최근 90일 평균 설명력 R² ${fmt(m.r2*100,0)}% · ${when(m.at)} KST 계산(6시간마다 갱신).<br>
   MSCI Barra와 같은 방식입니다: ① 매일 코인마다 요인 노출을 계산해 표준화 ② 다음 날 수익률을 노출로 회귀(거래대금 가중)해 요인 수익률 추정 ③ 요인 공분산(반감기 90일)과 코인 고유 위험(반감기 60일, 30% 축소)으로 위험 계산.
   차이: Barra는 원본 데이터·팩터 수십 개·장기 이력을 쓰지만, 이 모형은 무료 바이낸스 자료 약 1년, 요인 7개입니다. '규모'는 시가총액 대신 거래대금입니다. 정규분포 VaR는 급락이 잦은 코인에서 위험을 작게 볼 수 있으니 역사적 값과 위기 재현을 같이 보세요.</p></section>`;
  const rowsHtml=()=>bx.rows.map((r,i)=>`<div class="flex mb">${selectBox('bxS'+i,[...new Set([...coins,r.s])].map(s=>[s,s.replace('USDT','')+(coins.includes(s)?'':' (모형 밖)')]),r.s)}<input id="bxA${i}" type="number" step="any" value="${+r.amt.toFixed(2)}" aria-label="금액" style="max-width:140px"><button data-del="${i}" aria-label="삭제">✕</button></div>`).join('');
  $('bxRows').innerHTML=rowsHtml();
  $('bxRows').oninput=$('bxRows').onchange=e=>{const i=+e.target.id.slice(3);if(e.target.id.startsWith('bxS'))bx.rows[i].s=e.target.value;if(e.target.id.startsWith('bxA'))bx.rows[i].amt=+e.target.value||0;calc()};
  $('bxRows').onclick=e=>{const d=e.target.closest('[data-del]');if(d){bx.rows.splice(+d.dataset.del,1);draw()}};
  $('bxAdd').onclick=()=>{bx.rows.push({s:coins.find(c=>!bx.rows.some(r=>r.s===c))||'BTCUSDT',amt:0});draw()};
  $('bxBot').onclick=()=>{bx.rows=null;factorPage()};
  $('bxEq').oninput=e=>{bx.equity=+e.target.value||0;calc()};
  calc();perf();expo()
 }
 function calc(){
  const m=bx.model,r=barraRisk(m,bx.rows,bx.equity),E=bx.equity;
  const usd=v=>v==null?'—':fmt(v)+' USDT',pp=v=>v==null||!E?'':' ('+pct(v/E)+')';
  $('bxSum').innerHTML=`<div class="stats">${stat('하루 변동 (1σ)','±'+fmt(r.sig),pct(r.sigPct,2,false)+' · 연 '+pct(r.sigPct==null?null:r.sigPct*Math.sqrt(365),0,false))}${stat('요인 위험 / 고유 위험',r.facVar+r.specVar>0?pct(r.facVar/(r.facVar+r.specVar),0,false)+' / '+pct(r.specVar/(r.facVar+r.specVar),0,false):'—','시장 공통 vs 코인 자체')}</div>
  ${table(['하루 손실 기준','정규분포','역사적 ('+r.hDays+'일)'],[['VaR 95% (20일에 1번)',r.var95,-r.hVar95],['VaR 99% (100일에 1번)',r.var99,-r.hVar99],['ES 95% (나쁜 5%의 평균)',r.es95,-r.hEs95],['ES 99% (나쁜 1%의 평균)',r.es99,-r.hEs99]].map(([k,a,b])=>tr([k,'<span class="neg">−'+fmt(a)+'</span>'+pp(-a),Number.isFinite(b)?'<span class="neg">−'+fmt(b)+'</span>'+pp(-b):'—'])).join(''))}
  ${metricRow('총 명목 / 순 명목',fmt(r.gross)+' / '+fmt(r.net)+' USDT')}${r.missing.length?`<p class="notice mt">모형 밖 코인(${esc(r.missing.join(', '))})은 위험 계산에서 빠졌습니다.</p>`:''}
  <p class="hint mt">역사적 값은 지금 포트폴리오를 최근 1년의 실제 하루 움직임으로 다시 계산한 것입니다.</p>`;
  const fv=bx.model.stats;
  $('bxFac').innerHTML=table(['요인','노출 (순자산 배수)','요인 연변동','위험 기여'],bx.model.factors.map((n,a)=>tr([`<span title="${esc(bx.model.help[a])}">${esc(n)}</span>`,r.expo[a]==null?'—':badgeVal(r.expo[a],(r.expo[a]>0?'+':'')+fmt(r.expo[a],2)),pct(fv[a].vol,0,false),barraBar(r.factorContrib[a])])).join('')+tr(['코인 고유','—','—',barraBar(r.facVar+r.specVar>0?r.specVar/(r.facVar+r.specVar):0)]))+
   '<p class="hint mt">노출 = 순자산 대비 그 요인에 걸린 크기(시장 요인은 순 명목/순자산). 위험 기여 합계 = 100%. 마이너스 기여는 위험을 줄여 주는 헤지입니다.</p>';
  $('bxAsset').innerHTML=table(['코인','금액','BTC 베타','고유 변동(일)','위험 기여'],r.assetContrib.map(a=>tr([esc(a.s.replace('USDT','')),badgeVal(a.amt,fmt(a.amt)),fmt(a.beta,2),pct(a.spec,1,false),barraBar(a.share)])).join('')||'<tr><td colspan="5">금액을 넣으세요</td></tr>');
  if(bx.stress){
   const ss=barraStress(bx.model,bx.stress,bx.rows);
   $('bxStress').innerHTML=table(['위기','기간 (UTC)','그때 BTC','지금 포트폴리오 손익','순자산 대비'],ss.map(x=>tr([esc(x.name),esc(x.start.slice(2)+' ~ '+x.end.slice(5)),x.btc!=null?badgeVal(x.btc,pct(x.btc,1)):'—',badgeVal(x.pnl,(x.pnl>=0?'+':'−')+fmt(Math.abs(x.pnl))+' USDT'),E?badgeVal(x.pnl,pct(x.pnl/E,1)):'—'])).join(''))+
    `<p class="hint mt">${esc(bx.stress.note)}. 그때 없던 코인은 'BTC 움직임 × 그 코인의 BTC 베타'로 대신 계산합니다${ss.some(x=>x.proxied.length)?' ('+esc([...new Set(ss.flatMap(x=>x.proxied))].join(', '))+')':''}. 레버리지 청산·슬리피지는 넣지 않았습니다.</p>`
  }else $('bxStress').innerHTML='<p class="hint">위기 자료를 받지 못했습니다.</p>'
 }
 function perf(){
  const m=bx.model,cum=a=>m.factorReturns.map(f=>f[a]).reduce((o,v)=>(o.push((o.at(-1)??0)+v),o),[]);
  $('bxPerf').innerHTML=table(['요인','뜻','최근 7일','최근 30일','연 평균','연 변동','t값','1년 누적'],m.stats.map((s,a)=>tr([esc(s.name),`<small>${esc(s.help)}</small>`,badgeVal(s.last7,pct(s.last7,1)),badgeVal(s.last30,pct(s.last30,1)),badgeVal(s.mean,pct(s.mean,0)),pct(s.vol,0,false),`<b class="${Math.abs(s.t)>=2?'gold':''}">${fmt(s.t,1)}</b>`,spark(cum(a),a?blue:mint)])).join(''))+
   '<p class="hint mt">요인 수익률 = 그 요인에 1만큼 노출된 포트폴리오의 하루 수익. |t| ≥ 2(노랑)면 우연이 아닐 가능성이 큽니다. 과거 성과가 앞으로도 이어진다는 보장은 없습니다.</p>'
 }
 function expo(){
  const m=bx.model;
  $('bxExpo').innerHTML=table(['코인','가격','BTC 베타','고유 변동(일)',...m.factors.slice(1)],m.coins.map(c=>tr([esc(c.s.replace('USDT','')),price(c.price),fmt(c.beta,2),pct(c.spec,1,false),...c.x.slice(1).map(v=>`<span style="display:block;text-align:center;background:${v>=0?'rgba(85,226,189,':'rgba(255,120,134,'}${Math.min(.6,Math.abs(v)/3*.6+.05).toFixed(2)})">${fmt(v,2)}</span>`)])).join(''))+'<p class="hint mt">표준화 점수: 0 = 평균, +1 = 평균보다 1 표준편차 높음.</p>'
 }
}
function barraBar(v){
 if(!Number.isFinite(v))return '—';
 const w=Math.min(100,Math.abs(v)*100);
 return `<span class="bxBar"><i style="width:${w.toFixed(0)}%;background:${v>=0?'#ff7886':'#55e2bd'}"></i></span> ${pct(v,0)}`
}
