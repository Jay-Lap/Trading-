'use strict';
const onlineDesk=document.querySelector('meta[name=qd-mode]').content==='server';
const intel=JSON.parse(document.getElementById('intelData').textContent);
const hub={idx:0,topic:0,query:'',cal:0,zone:0,asset:'NASDAQCOM',market:0,span:1,fund:'Berkshire Hathaway',contract:'SOL'};
let stopDesk=()=>{},deskEpoch=0;
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const outgoing=(url,label)=>/^https?:\/\//.test(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} <span aria-hidden="true">↗</span></a>`:esc(label);
const when=(t,kst=true)=>t?iso(t+(kst?32400000:0)).slice(0,16).replace('T',' '):'—';
const sourceRows=(g,k)=>intel[g][k]?.rows||[];
const deskGroups=['news','events','world','funds'],deskLabels=['금융 뉴스','경제 캘린더','글로벌 자산','기관 공시','X 인물'];
const numberSign=(x,n=1)=>x==null?'—':(x>0?'+':'')+fmt(x,n);
const badgeVal=(n,t)=>`<span class="${paint(n)}">${t}</span>`;
const bpText=(x)=>numberSign(x,1)+' bp';
const deskMove=(a,i=1)=>a.data.length<=i?null:a.rate?(a.data.at(-1)[1]-a.data.at(-1-i)[1])*100:a.data.at(-1)[1]/a.data.at(-1-i)[1]-1;
const moveLabel=(a,i=1)=>{let v=deskMove(a,i);return v===null?'—':badgeVal(v,a.rate?bpText(v):pct(v))};
const assetValue=a=>fmt(a.data.at(-1)[1],a.dp)+(a.rate?'%':'');
function assetList(){
 const markets=[];
 function add(key,name,type,rate=false,col=1,dp=2){
  const src=key==='Treasury'?'미 재무부':key==='ECB'?'ECB':key.startsWith('^')||key.includes('=')||key.includes('.')?'Yahoo Finance':'FRED';
  const id=col===1?key:key+col;
  let rows=sourceRows('world',key);
  if(key==='Treasury')rows=[...sourceRows('world',key+'-'),...rows];
  const data=rows.filter(p=>Number.isFinite(p[col])).map(p=>[p[0],p[col]]);
  if(data.length>1)markets.push({id,key,name,type,rate,dp,src,data})
 }
 for(const [k,v] of Object.entries({NASDAQCOM:'나스닥 종합',SP500:'S&P 500','^KS11':'코스피','^N225':'닛케이 225','^HSI':'항셍','^STOXX50E':'유로스톡스 50','^GDAXI':'독일 DAX','^FTSE':'영국 FTSE 100','^DJI':'다우존스'}))add(k,v,1);
 ['3개월','2년','5년','10년','30년'].forEach((v,i)=>add('Treasury','미 국채 '+v,2,true,i+1));
 for(const [k,v] of Object.entries({DFII10:'미 실질금리 10년',T10YIE:'기대 인플레 10년',DFF:'미 실효 연방기금금리',BAMLH0A0HYM2:'미 하이일드 OAS'}))add(k,v,2,true);
 add('DX-Y.NYB','달러지수 DXY',3);add('DTWEXBGS','연준 광의 달러지수',3);
 ['EUR / USD','USD / KRW','USD / JPY','USD / CNY','USD / GBP'].forEach((v,i)=>add('ECB',v,3,false,i+1,[1,2].includes(i)?2:4));
 add('VIXCLS','VIX 변동성',4);add('GC=F','금 선물 · USD',4);add('DCOILWTICO','WTI 현물 · USD',4);
 return markets
}
function eventsSorted(){
 return Object.values(intel.events).flatMap(x=>x.rows).sort((a,b)=>a[0]-b[0])
}
function headlinesSorted(){
 let seen=new Set();
 return Object.entries(intel.news).flatMap(([src,x])=>x.rows.map(r=>[...r,src])).sort((a,b)=>b[0]-a[0]).filter(r=>{
  if(seen.has(r[2])||seen.has(r[1]))return false;
  seen.add(r[2]);seen.add(r[1]);return true
 })
}
function cotList(){
 return [...sourceRows('funds','CFTC-'),...sourceRows('funds','CFTC')].sort((a,b)=>a[0].localeCompare(b[0]))
}
function deskGoto(i){hub.idx=i;go(6)}
const intro=(heading,tag,sub)=>`<div class="flex"><h1>${heading}</h1><span class="tag">${tag}</span></div><div class="tools">${sub}</div>`;
const groupLast=g=>Math.max(...Object.values(intel[g]).map(v=>v.at));
const groupIssues=g=>Object.keys(intel[g]).filter(k=>intel[g][k].error);
const deskInFlight=new Map(),recentFetch=new Map();
async function refreshIntel(g){
 if(!onlineDesk)return false;
 if(deskInFlight.has(g))return deskInFlight.get(g);
 const req=(async()=>{
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),35000);
  try{
   let res=await fetch('/intel/'+g,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctrl.signal});
   if(!res.ok)throw Error();
   let data=await res.json();
   for(const key of Object.keys(intel[g]))if(!(key in data))delete intel[g][key];
   for(const [k,v] of Object.entries(data)){
    if(v.rows.length||!intel[g][k])intel[g][k]=v;
    else intel[g][k].error='unavailable'
   }
   recentFetch.set(g,Date.now());
   return Object.values(data).some(x=>!x.error)
  }catch{return false}
  finally{clearTimeout(timer);deskInFlight.delete(g)}
 })();
 deskInFlight.set(g,req);return req
}
function deskPage(){
 const epoch=++deskEpoch,g=deskGroups[hub.idx];let pending=false,interval;
 $('toolbar').innerHTML=intro('뉴스·매크로','GLOBAL',segments('hubNav',deskLabels,hub.idx));
 setSeg('hubNav',deskGoto);
 if(hub.idx===4){socialPage(epoch);return}
 $('view').innerHTML=`<div id="deskArea"></div><div class="deskFoot between mt"><small id="sources"></small>${onlineDesk?button('refreshDesk','↻  자료 갱신'):''}</div><details class="qdDetails mt"><summary>출처별 수집 시각 및 상태</summary><div id="sourceTable"></div></details>`;
 function display(){
  chartDraw=null;
  [newsPage,calendarPage,macroPage,fundsPage][hub.idx]();
  const issues=groupIssues(g),last=groupLast(g);
  const live=recentFetch.has(g)&&!issues.length;
  const tag=!onlineDesk?'저장본':pending?'자료 갱신 중':!recentFetch.has(g)?'저장본':issues.length?'일부 지연':hub.idx===0?'RSS 주기 조회':['','공개 일정','일별 자료','지연 공시'][hub.idx];
  $('status').className='status '+(live?'ok':'wait');$('status').innerHTML='<i></i>'+tag;
  $('sources').textContent=`최근 수집 ${when(last)} KST  ·  `+(!onlineDesk?'단독 HTML 저장본 · 새 자료는 PC 실행기 또는 개인 링크에서 조회하세요.':['뉴스 화면에서 90초마다 조회 · 발행처 지연 가능','시간당 갱신 · 원문에서 일정 변경 확인','15분 캐시 · 일별 지표와 당일 잠정값 포함','4시간 캐시 · 기준일과 제출일을 확인하세요.'][hub.idx])+(issues.length?'  ·  연결 실패 또는 저장본 사용 '+issues.join(', '):'');
  $('sourceTable').innerHTML=table(['출처 · 코드','수집 시각 KST','행 수','상태'],Object.entries(intel[g]).map(([k,v])=>tr([esc(k),when(v.at),v.rows.length,v.error?'수집 실패 · '+(v.rows.length?'이전 자료':'자료 없음'):live||recentFetch.has(g)?'수집됨':'저장본'])).join(''));
  if($('refreshDesk'))$('refreshDesk').disabled=pending
 }
 async function refresh(force){
  if(!onlineDesk||pending||document.hidden&&!force)return;
  if(g==='news')for(let [k,ttl] of [['events',3600],['funds',14400],['world',900]])
   if(recentFetch.has(k)&&Date.now()-recentFetch.get(k)>=ttl*1000)refreshIntel(k);
  pending=true;
  if($('refreshDesk'))$('refreshDesk').disabled=true;
  $('status').innerHTML='<i></i>자료 갱신 중';
  const ok=await refreshIntel(g);
  if(epoch!==deskEpoch)return;
  pending=false;
  if(!ok){recentFetch.delete(g);display();$('status').innerHTML='<i></i>저장본';$('status').className='status wait';$('sources').textContent='수집 실패 · 마지막 저장 자료 '+when(groupLast(g))+' KST';$('refreshDesk').disabled=false;return}
  const y=$('feedRows')?.scrollTop||0;
  const focus=document.activeElement?.id,idx=focus==='headlineQuery'?$('headlineQuery').selectionStart:0;
  display();
  if($('feedRows'))$('feedRows').scrollTop=y;
  if(focus==='headlineQuery'){$(focus).focus({preventScroll:true});$(focus).setSelectionRange(idx,idx)}
 }
 stopDesk=()=>{deskEpoch++;clearInterval(interval);document.removeEventListener('visibilitychange',resume)};
 function resume(){if(!document.hidden)refresh(false)}
 display();
 if(onlineDesk){
  $('refreshDesk').onclick=()=>refresh(true);
  refresh(false);
  if(g==='news'){
   const extras=['world','events','funds'].filter(k=>!recentFetch.has(k));
   if(extras.length)Promise.all(extras.map(refreshIntel)).then(()=>{
    if(epoch!==deskEpoch||document.activeElement?.id==='headlineQuery')return;
    const y=$('feedRows')?.scrollTop||0;
    newsPage();
    $('feedRows').scrollTop=y
   })
  }
  interval=setInterval(()=>refresh(false),[60000,3600000,900000,14400000][hub.idx]);
  document.addEventListener('visibilitychange',resume)
 }
}
function deskCards(){
 let market=assetList();
 return `<div class="tickers macroCards">${['NASDAQCOM','Treasury4','ECB2','DX-Y.NYB'].map(id=>{
  let a=market.find(v=>v.id===id);if(!a)return '';
  return `<button class="ticker" data-asset="${a.id}"><div><small>${a.name} &nbsp; · &nbsp; ${a.data.at(-1)[0].slice(5)}</small><br><strong>${assetValue(a)}</strong><div class="delta">${moveLabel(a)} <small>전일 대비</small></div></div>${spark(a.data.slice(-30).map(p=>p[1]),deskMove(a)>=0?mint:red)}</button>`
 }).join('')}</div>`
}
function bindAssets(){
 document.querySelectorAll('[data-asset]').forEach(el=>el.onclick=()=>{hub.asset=el.dataset.asset;hub.market=0;deskGoto(2)})
}
function newsPage(){
 let all=headlinesSorted(),topics=['전체','한국','글로벌','코인','정책'],upcoming=eventsSorted().filter(r=>r[0]>Date.now()),cots=cotList();
 $('deskArea').innerHTML=deskCards()+`<div class="grid newsGrid"><section class="panel"><div class="between mb"><div class="flex"><h2>금융 뉴스</h2><span class="tag" id="newsCount"></span></div><input id="headlineQuery" type="search" placeholder="제목 · 출처 검색" aria-label="뉴스 검색" value="${esc(hub.query)}"></div><div class="between mb">${segments('topics',topics,hub.topic)}<small>${onlineDesk?'90초마다 조회':'저장본'} · 발행 시각 KST</small></div><div id="feedRows"></div></section>
 <div><section class="panel"><div class="between mb"><h2>다가오는 발표</h2>${button('openCalendar','일정 보기  →','plain')}</div>
 ${upcoming.slice(0,4).map(([t,title,c])=>`<div class="eventLine"><div><small>${when(t).slice(5)} KST</small><h3>${esc(title)}</h3></div><span class="tag">${esc(c)}</span></div>`).join('')||'<small>저장한 일정이 모두 지났습니다.</small>'}
 <p class="hint mt">Fed 금리 발표 시각은 관례에 따른 추정입니다.</p></section>
 <section class="panel mt"><div class="between mb"><h2>CME 운용사 순포지션</h2>${button('openFunds','공시 보기  →','plain')}</div>
 ${['SOL','BTC','ETH'].map(s=>{let v=cots.filter(r=>r[1]===s).at(-1);return v?metricRow(`${s} · ${v[0].slice(5)}`,badgeVal(v[3],numberSign(v[3],0))+' 계약'):''}).join('')}
 <p class="hint mt">CFTC 주간 공시 · 단위가 다른 계약은 합산하지 않습니다.</p></section></div></div><p class="hint mt">상단은 일별 지표와 장중 잠정값입니다. ${['world','events','funds'].some(k=>!recentFetch.has(k)||groupIssues(k).length)?'보조 자료에 저장본이 포함됩니다.':''} 카드를 누르면 기준일과 출처를 확인할 수 있습니다. 뉴스 제목을 누르면 원문으로 이동합니다.</p>`;
 function filter(){
  const a=all.filter(r=>(!hub.topic||r[3]===topics[hub.topic])&&(r[1]+' '+r[4]).toLowerCase().includes(hub.query.toLowerCase().trim()));
  $('newsCount').textContent=a.length+'건';
  $('feedRows').innerHTML=a.map(([t,title,url,type,src])=>`<article class="headline"><time>${when(t).slice(11)}<small>${when(t).slice(5,10)}</small></time><div><small><b class="${['','blue','gold','pos','lav'][topics.indexOf(type)]}">${esc(src)}</b> &nbsp; ${esc(type)} ${intel.news[src]?.error||!recentFetch.has('news')?'<span class="gold"> · 저장본</span>':''}</small>${outgoing(url,title)}</div></article>`).join('')||'<p class="hint mt">조건에 맞는 헤드라인이 없습니다.</p>'
 }
 $('headlineQuery').oninput=e=>{hub.query=e.target.value;filter()};
 setSeg('topics',i=>{hub.topic=i;newsPage()});
 $('openCalendar').onclick=()=>deskGoto(1);$('openFunds').onclick=()=>deskGoto(3);bindAssets();filter()
}
function calendarPage(){
 const now=Date.now(),all=eventsSorted(),rows=all.filter(r=>[r[0]>=now,r[0]>=now&&r[2]==='USD',r[0]>=now&&/CPI|고용 ·|FOMC|PCE|GDP/.test(r[1]),r[0]<now][hub.cal]);
 if(hub.cal===3)rows.reverse();
 let zone=hub.zone?'UTC':'KST',date=t=>when(t,!hub.zone);
 const focus=['CPI','FOMC','고용 ·','PCE'].map(k=>all.find(r=>r[0]>now&&r[1].includes(k)));
 $('deskArea').innerHTML=`<div class="stats mb">${focus.map((r,i)=>stat(['미국 CPI','FOMC 금리 결정','미국 고용','미국 PCE'][i],r?date(r[0]).slice(5):'미공개',r?date(r[0]).slice(0,4)+' · '+zone+' · '+r[6]:'일정 확보 전',i===1?'gold':'')).join('')}</div>
 <section class="panel"><div class="between mb"><h2>경제지표 발표 일정</h2><div class="tools">${segments('eventScope',['예정','미국','주요 지표','지난 일정'],hub.cal)}${segments('eventZone',['KST','UTC'],hub.zone)}${button('saveCal',icon(4)+'CSV')}</div></div>
 <p class="hint mb">BLS · BEA · Fed 공식 일정과 Forex Factory의 이번 주 중·고중요도 일정을 함께 표시합니다. 출처에 따라 같은 발표가 여러 줄로 나옵니다. 예상·이전은 제공된 값만 표시합니다. FOMC는 회의 마지막 날 미국 동부 14시를 가정합니다.</p>
 <div class="deskTable">${table(['일시 '+zone,'통화','지표','예상','이전','출처'],rows.map(([t,title,c,url,f,p,s])=>tr([date(t),esc(c),`<b class="${t>now&&t-now<DAY?'gold':''}">${esc(title)}</b>`,esc(f||'—'),esc(p||'—'),outgoing(url,s)])).join('')||'<tr><td colspan="6">해당 일정 없음 · 자료 수집 시각 확인</td></tr>','calendarRows')}</div></section>`;
 setSeg('eventScope',i=>{hub.cal=i;calendarPage()});setSeg('eventZone',i=>{hub.zone=i;calendarPage()});
 $('saveCal').onclick=()=>save('QuantDesk_calendar.csv',['time_utc,currency,event,forecast,previous,source',...rows.map(([t,title,c,u,f,p,s])=>[iso(t),c,title,f,p,s].map(s=>'"'+String(s).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"').join(','))].join('\n'))
}
function relativeCrypto(a,s){
 let crypto=new Map(book.get(s).filter(p=>p.t%DAY===5*H).map(p=>[day(p.t),p.c]));
 let pairs=a.data.filter(r=>crypto.has(r[0])).slice(-61),x=[],y=[];
 for(let i=1;i<pairs.length;i++){
  let [t,p]=pairs[i],[t0,p0]=pairs[i-1];
  if(Date.parse(t)-Date.parse(t0)>5*DAY)continue;
  x.push(a.rate?p-p0:p/p0-1);y.push(crypto.get(t)/crypto.get(t0)-1)
 }
 return {n:x.length,end:pairs.at(-1)?.[0],rho:x.length>=20&&sd(x)*sd(y)>0?cov(x,y)/sd(x)/sd(y):null}
}
function macroPage(){
 let list=assetList().filter(x=>!hub.market||x.type===hub.market);
 if(!list.length){$('deskArea').innerHTML='<p>수집된 자료가 없습니다.</p>'+button('assetReset','전체 보기');$('assetReset').onclick=()=>{hub.market=0;macroPage()};return}
 const a=list.find(x=>x.id===hub.asset)||list[0];hub.asset=a.id;
 const pts=a.data.slice(-[20,60,120][hub.span]),data=pts.map(([d,v])=>({t:Date.parse(d),v}));
 const curve=sourceRows('world','Treasury').at(-1),spread=curve?(curve[4]-curve[2])*100:null;
 const url=a.src==='FRED'?'https://fred.stlouisfed.org/series/'+a.key:a.src==='ECB'?'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html':a.src==='미 재무부'?'https://home.treasury.gov/resource-center/data-chart-center/interest-rates':'https://finance.yahoo.com/quote/'+encodeURIComponent(a.key)+'/';
 $('deskArea').innerHTML=`<div class="grid"><section class="panel"><div class="between"><div><small>${outgoing(url,a.src)} · ${a.data.at(-1)[0]} · ${a.src==='Yahoo Finance'?'일봉 잠정치 가능':'일별 관측'}</small><h2 class="mt">${a.name}</h2></div><div class="flex">${selectBox('assetPick',list.map(v=>[v.id,v.name]),a.id)}${segments('macroDays',['20개','60개','120개'],hub.span)}</div></div>
 <div class="lead mb"><strong>${assetValue(a)}</strong>${moveLabel(a,pts.length-1)}<small>표시 구간 · ${pts.length}개 관측치</small></div>${chartBox(true)}</section>
 <section class="panel"><h2>코인과의 동행 정도</h2><p class="hint mt">최근 공통 관측 구간의 피어슨 상관계수</p>${['SOL','BTC','ETH'].map(s=>{
  let c=relativeCrypto(a,s);return `<div class="corrLine">${metricRow(s,badgeVal(c.rho,numberSign(c.rho,2)))}<div class="diverge"><i style="left:${50+50*Math.min(0,c.rho)}%;width:${50*Math.abs(c.rho)}%;background:${c.rho>=0?mint:red}"></i></div><small>${c.end||'—'}까지 · ${c.n}쌍</small></div>`
 }).join('')}<p class="hint mt">시장 현지 관측일과 코인 UTC 일말을 날짜로 맞춥니다. 금리는 차분, 그 외는 수익률을 사용합니다. 종가 시차가 있으며 20쌍 미만은 생략합니다.</p></section></div>
 <section class="panel mt"><div class="between mb">${segments('marketType',['전체','주식','금리·신용','환율','변동성·원자재'],hub.market)}<b>미 10년 − 2년 &nbsp; ${spread==null?'—':badgeVal(spread,bpText(spread))} <small>${curve?.[0]||''}</small></b></div>
 <div class="deskTable">${table(['자산','최근값','1구간','5구간','20구간','30개 추이','기준일','출처'],list.map(r=>`<tr data-macro="${r.id}" class="click ${r===a?'sel':''}"><td><button class="plain">${r.name}</button></td><td>${assetValue(r)}</td><td>${moveLabel(r)}</td><td>${moveLabel(r,5)}</td><td>${moveLabel(r,20)}</td><td>${spark(r.data.slice(-30).map(p=>p[1]),deskMove(r,20)>=0?mint:red)}</td><td>${r.data.at(-1)[0]}</td><td>${r.src}</td></tr>`).join(''),'worldRows')}</div>
 <p class="hint mt">1구간은 해당 자산의 직전 관측치까지입니다. 미국 국채는 수익률, OAS는 신용 스프레드입니다. ECB의 유로 기준 환율을 교차 계산합니다. 휴장과 발표 지연으로 기준일이 다를 수 있습니다.</p></section>`;
 setSeg('marketType',i=>{hub.market=i;macroPage()});setSeg('macroDays',i=>{hub.span=i;macroPage()});
 $('assetPick').onchange=e=>{hub.asset=e.target.value;macroPage()};
 document.querySelectorAll('[data-macro]').forEach(el=>el.onclick=()=>{hub.asset=el.dataset.macro;macroPage();$('toolbar').scrollIntoView()});
 plot(data,[{v:data.map(p=>p.v),name:a.name+(a.rate?' (%)':''),color:mint,fill:true}])
}
function fundsPage(){
 let rows=cotList(),names=[...new Set(['SOL','BTC','ETH',...rows.map(x=>x[1])])].filter(k=>rows.some(x=>x[1]===k));
 let series=s=>rows.filter(r=>r[1]===s).slice(-26);
 if(!names.includes(hub.contract))hub.contract=names[0];
 let a=series(hub.contract),v=a.at(-1),lines=['자산운용사','레버리지 펀드','딜러'].map((name,i)=>({name,color:colors[i],v:a.map(r=>r[i+3])}));
 let issuers=Object.keys(intel.funds).filter(k=>!k.startsWith('CFTC')&&sourceRows('funds',k).length);
 if(!issuers.includes(hub.fund))hub.fund=issuers[0];
 let reports=sourceRows('funds',hub.fund),h=reports[0];
 $('deskArea').innerHTML=`<div class="grid"><section class="panel"><div class="between mb"><div><h2>CFTC 주간 순포지션</h2><small>금융선물 TFF · 선물만 · ${v?v[0]:'최근 자료 없음'} 기준 · 계약 수</small></div>${selectBox('contract',names.map(s=>[s,s]),hub.contract)}</div>${legend(lines)}${chartBox(true)}
 <p class="hint mt">${outgoing('https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm','CFTC 원문')} · 통상 화요일 기준, 금요일 공개. 분류별 롱에서 숏을 뺀 계약 수입니다. 헤지 포지션을 포함하며 코인 현물 수급을 직접 나타내지 않습니다.</p></section>
 <section class="panel"><div class="between mb"><h2>SEC 13F 보고서</h2>${selectBox('fundPick',issuers.map(s=>[s,s]),hub.fund)}</div>
 ${h?`<p class="hint">보고 기준 ${h[0]} · 제출 ${h[1]}</p>${h[3].length?h[3].slice(0,5).map(([name,value])=>metricRow(esc(name),'$'+compact(value))).join(''):'<p class="hint mt">상세 보유액은 SEC 원문에서 확인하세요.</p>'}
 <div class="flex mt">${reports.map(r=>outgoing(r[2],r[0]+' 원문')).join('')}</div>`:'<p>확인 가능한 공시가 없습니다.</p>'}
 <p class="hint mt">최근 정기 보고서의 발행사명별 상위 5개 평가액(USD)입니다. 옵션과 수정 보고서는 제외하며 공매도·전체 자산은 보이지 않습니다. 분기 말부터 통상 최대 45일 시차가 있습니다.</p></section></div>
 <section class="panel mt"><div class="between mb"><h2>선물 시장별 수급</h2><small>표준·마이크로 계약의 규모가 다릅니다.</small></div>
 ${table(['계약','기준일','OI','자산운용사 순계약','전주 대비','레버리지 펀드','딜러'],names.map(name=>{
  const a=series(name),r=a.at(-1),last=a.at(-2),delta=last&&Date.parse(r[0])-Date.parse(last[0])===7*DAY?r[3]-last[3]:null;
  const cell=x=>badgeVal(x,numberSign(x,0));
  return tr([`<button data-cot="${name}" class="plain ${name===hub.contract?'green':''}">${name}</button>`,r[0],fmt(r[2],0),cell(r[3]),cell(delta),cell(r[4]),cell(r[5])])
 }).join(''))}</section>`;
 if(a.length)plot(a.map(r=>({t:Date.parse(r[0]),v:r[2]})),lines);
 $('contract').onchange=e=>{hub.contract=e.target.value;fundsPage()};
 $('fundPick').onchange=e=>{hub.fund=e.target.value;fundsPage()};
 document.querySelectorAll('[data-cot]').forEach(el=>el.onclick=()=>{hub.contract=el.dataset.cot;fundsPage();$('toolbar').scrollIntoView()})
}
