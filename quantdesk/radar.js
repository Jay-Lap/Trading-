'use strict';
// 파생 레이더 (Trading- edition): free public data only. Fear & Greed, stablecoin supply, Coinbase premium,
// Deribit options (DVOL, put/call OI, max pain), funding/OI anomaly scanner, rolling correlation & beta.
// Every block shows its source and fetch time. A failed source shows '—', never a made-up value.
const radar={coin:'BTC',win:180,sort:0};
const RADAR_COINS=['BTC','ETH','SOL','BNB','XRP','DOGE'];
const QD_DEMO=(typeof window!=='undefined'&&window.QD_DEMO)||null;
async function extraData(path,signal){
 if(!onlineDesk&&QD_DEMO?.extra?.[path])return QD_DEMO.extra[path];
 const r=await fetch('/extra/'+path,{cache:'no-store',credentials:'same-origin',signal});
 if(!r.ok)throw Error('HTTP '+r.status);
 return r.json()
}
function logReturns(rows){
 const m=new Map();
 for(let i=1;i<rows.length;i++){const a=+rows[i-1][4],b=+rows[i][4];if(a>0&&b>0)m.set(+rows[i][0],Math.log(b/a))}
 return m
}
// Pearson correlation and beta (to x) on the timestamps both series share, last `win` points.
function pairStats(x,y,win){
 const keys=[...x.keys()].filter(k=>y.has(k)).sort((a,b)=>a-b).slice(-win);
 if(keys.length<30)return null;
 const a=keys.map(k=>x.get(k)),b=keys.map(k=>y.get(k)),n=keys.length;
 const ma=a.reduce((s,v)=>s+v,0)/n,mb=b.reduce((s,v)=>s+v,0)/n;
 let sab=0,saa=0,sbb=0;
 for(let i=0;i<n;i++){sab+=(a[i]-ma)*(b[i]-mb);saa+=(a[i]-ma)**2;sbb+=(b[i]-mb)**2}
 if(!(saa>0&&sbb>0))return null;
 return {rho:sab/Math.sqrt(saa*sbb),beta:sab/saa,n}
}
function heatColor(r){
 if(r==null)return 'transparent';
 const t=Math.max(-1,Math.min(1,r));
 return t>=0?`rgba(255,120,134,${(.12+.6*t).toFixed(2)})`:`rgba(122,170,255,${(.12+.6*-t).toFixed(2)})`
}
function radarPage(epoch){
 const alive=()=>epoch===deskEpoch;
 let timers=[],ctrl=new AbortController();
 $('view').innerHTML=`${!onlineDesk&&QD_DEMO?'<p class="notice mb">데모: 옵션·심리·스캐너는 '+when(QD_DEMO.at)+' KST에 저장한 스냅샷입니다. 상관계수는 바이낸스에서 실시간으로 받습니다.</p>':''}<p class="hint mb">무료 공개 자료만 사용합니다. 각 칸 아래에 출처와 조회 시각을 표시하며, 받지 못한 값은 '—'로 둡니다. 이 화면의 어떤 값도 봇 주문에 쓰이지 않습니다.</p>
 <div id="rdSent" class="stats mb"></div>
 <div class="row2"><section class="panel"><div class="between mb"><h2>옵션 시장 · Deribit</h2>${segments('rdCoin',['BTC','ETH'],radar.coin==='BTC'?0:1)}</div><div id="rdOpt"><p class="hint">불러오는 중…</p></div></section>
 <section class="panel"><div class="between mb"><h2>상관계수 · BTC 베타</h2>${segments('rdWin',['30일','100일'],radar.win===180?0:1)}</div><div id="rdCorr"><p class="hint">불러오는 중…</p></div></section></div>
 <section class="panel mt"><div class="between mb"><h2>펀딩 · OI 이상 탐지</h2>${segments('rdSort',['펀딩 이상','OI 급변','거래대금'],radar.sort)}</div><div id="rdScan"><p class="hint">불러오는 중…</p></div></section>`;
 const fail=(id,msg)=>{if(alive()&&$(id))$(id).innerHTML=`<p class="notice">${msg}</p>`};
 async function sentiment(){
  try{
   const d=await extraData('sentiment',ctrl.signal);if(!alive())return;
   const f=d.fng?.at?.(-1),f7=d.fng?.at?.(-8),st=d.stables,pr=d.premium;
   const fl=v=>v==null?'':v<=24?'neg':v>=75?'pos':'gold';
   $('rdSent').innerHTML=
    stat('공포·탐욕 지수',f?f[1]+' <em>/100</em>':'—',f?esc(f[2])+' · 7일 전 '+(f7?f7[1]:'—')+' · alternative.me':'alternative.me 응답 없음',fl(f?.[1]))+
    stat('스테이블코인 총공급',st?compact(st.total)+' $':'—',st?'7일 '+pct(st.d7)+' · 30일 '+pct(st.d30)+' · DefiLlama':'DefiLlama 응답 없음',st?paint(st.d30):'')+
    stat('코인베이스 프리미엄',pr?pct(pr.premium,3):'—',pr?'CB '+fmt(pr.coinbase,0)+' / 바이낸스 '+fmt(pr.binance,0)+' (USD vs USDT)':'응답 없음',pr?paint(pr.premium):'')+
    stat('조회 시각',when(d.at)+' KST','5분마다 갱신');
   $('rdSent').insertAdjacentHTML('afterend','')
  }catch{if(alive())$('rdSent').innerHTML=stat('시장 심리','—','자료를 받지 못했습니다')}
 }
 async function options(){
  try{
   const d=await extraData('options/'+radar.coin,ctrl.signal);if(!alive())return;
   const dv=d.dvol||[],now=dv.at(-1)?.[1],day=dv.at(-25)?.[1];
   const near=(d.expiries||[]).slice(0,6);
   $('rdOpt').innerHTML=`${metricRow('DVOL (30일 내재변동성 지수)',now!=null?fmt(now,1)+' · 24시간 '+(day?pct(now/day-1,1):'—'):'—')}${spark(dv.map(r=>r[1]),blue)}
   ${metricRow('지수 가격',d.index?fmt(d.index,0)+' USD':'—')}${metricRow('풋/콜 미결제약정 비율',d.pcr!=null?fmt(d.pcr,2):'—')}${metricRow('콜 / 풋 OI ('+esc(d.coin)+')',fmt(d.callOI,0)+' / '+fmt(d.putOI,0))}
   ${table(['만기 (UTC)','콜 OI','풋 OI','P/C','맥스 페인','평균 IV'],near.map(e=>tr([new Date(e.expiry).toISOString().slice(0,10),fmt(e.callOI,0),fmt(e.putOI,0),e.pcr!=null?fmt(e.pcr,2):'—',e.maxPain!=null?fmt(e.maxPain,0):'—',e.iv!=null?fmt(e.iv,1)+'%':'—'])).join('')||'<tr><td colspan="6">만기 자료 없음</td></tr>')}
   <p class="hint mt">${esc(d.source||'Deribit')} · ${when(d.at)} KST · 2분 캐시. P/C가 1보다 크면 풋(하락 대비) 미결제가 더 많다는 뜻입니다. 맥스 페인은 만기 때 옵션 매수자 손실이 가장 큰 가격으로, 가격 예측값이 아닙니다.</p>`
  }catch{fail('rdOpt','Deribit 자료를 받지 못했습니다. 잠시 뒤 다시 시도합니다.')}
 }
 async function scanner(){
  try{
   const d=await extraData('scanner',ctrl.signal);if(!alive())return;
   const key=[r=>-Math.abs(r.fz??0),r=>-Math.abs(r.oi24??0),r=>-(r.q??0)][radar.sort];
   const rows=[...(d.rows||[])].sort((a,b)=>key(a)-key(b));
   const zc=z=>z==null?'':Math.abs(z)>=3?'neg':Math.abs(z)>=2?'gold':'';
   $('rdScan').innerHTML=table(['종목','가격','24시간','거래대금','펀딩 (8h)','펀딩 z','OI 금액','OI 24시간'],rows.map(r=>tr([esc(r.s.replace('USDT','')),price(r.price),badgeVal(r.ch/100,pct(r.ch/100)),compact(r.q),r.f!=null?pct(r.f,4):'—',r.fz!=null?`<b class="${zc(r.fz)}">${fmt(r.fz,1)}</b>`:'—',compact(r.oi),r.oi24!=null?badgeVal(r.oi24,pct(r.oi24,1)):'—'])).join('')||'<tr><td colspan="8">자료 없음</td></tr>')+
    `<p class="hint mt">${esc(d.source||'')} · ${when(d.at)} KST · 5분 캐시. 펀딩 z = 지금 펀딩이 그 코인의 최근 30일(90회) 펀딩 평균에서 몇 표준편차 떨어졌는지. |z| ≥ 2는 노랑, ≥ 3은 빨강. 과열 신호일 수 있지만 그 자체로 매매 근거는 아닙니다.</p>`
  }catch{fail('rdScan','바이낸스 스캐너 자료를 받지 못했습니다.')}
 }
 async function correlation(){
  try{
   const got=await Promise.all(RADAR_COINS.map(s=>publicData('/fapi/v1/klines?symbol='+s+'USDT&interval=4h&limit=600',ctrl.signal).catch(()=>null)));
   if(!alive())return;
   const now=exchangeNow(),ret=new Map();
   RADAR_COINS.forEach((s,i)=>{if(Array.isArray(got[i]))ret.set(s,logReturns(got[i].filter(r=>+r[6]<now)))});
   const coins=RADAR_COINS.filter(s=>ret.has(s));
   if(coins.length<2)throw Error();
   const cell=(a,b)=>{if(a===b)return '<td style="text-align:center">1.00</td>';const p=pairStats(ret.get(a),ret.get(b),radar.win);return `<td style="text-align:center;background:${heatColor(p?.rho)}">${p?fmt(p.rho,2):'—'}</td>`};
   const head='<tr><th></th>'+coins.map(c=>`<th>${c}</th>`).join('')+'</tr>';
   const body=coins.map(a=>`<tr><th>${a}</th>${coins.map(b=>cell(a,b)).join('')}</tr>`).join('');
   const beta=coins.filter(c=>c!=='BTC'&&ret.has('BTC')).map(c=>{const p=pairStats(ret.get('BTC'),ret.get(c),radar.win);return metricRow(c+' · BTC 베타',p?fmt(p.beta,2)+' (상관 '+fmt(p.rho,2)+')':'—')}).join('');
   $('rdCorr').innerHTML=`<div class="scroll"><table><thead>${head}</thead><tbody>${body}</tbody></table></div><div class="mt">${beta}</div>
   <p class="hint mt">바이낸스 4시간봉 로그수익률, 최근 ${radar.win===180?'30일 (180봉)':'100일 (600봉)'}. 빨강 = 같이 움직임, 파랑 = 반대로 움직임. 베타 1.5 = BTC가 1% 움직일 때 평균 1.5% 움직였다는 뜻. 조회 ${when(Date.now())} KST.</p>`
  }catch{fail('rdCorr','캔들 자료를 받지 못했습니다.')}
 }
 setSeg('rdCoin',i=>{radar.coin=['BTC','ETH'][i];document.querySelectorAll('#rdCoin button').forEach((b,j)=>b.classList.toggle('on',i===j));$('rdOpt').innerHTML='<p class="hint">불러오는 중…</p>';options()});
 setSeg('rdWin',i=>{radar.win=[180,600][i];document.querySelectorAll('#rdWin button').forEach((b,j)=>b.classList.toggle('on',i===j));correlation()});
 setSeg('rdSort',i=>{radar.sort=i;document.querySelectorAll('#rdSort button').forEach((b,j)=>b.classList.toggle('on',i===j));scanner()});
 if(!onlineDesk&&!QD_DEMO){for(const id of ['rdOpt','rdCorr','rdScan'])fail(id,'서버 연결 화면에서만 볼 수 있습니다.');$('rdSent').innerHTML='';return}
 sentiment();options();scanner();correlation();
 const every=(fn,ms)=>timers.push(setInterval(()=>{if(alive()&&!document.hidden)fn()},ms));
 every(sentiment,300000);every(options,120000);every(scanner,300000);every(correlation,600000);
 const prev=stopDesk;
 stopDesk=()=>{prev();timers.forEach(clearInterval);ctrl.abort()}
}
