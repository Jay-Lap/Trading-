'use strict';
const securityDB=JSON.parse(document.getElementById('stockData').textContent);
const securityMap=new Map(securityDB.rows.map(r=>[r[0],r]));
const isKR=s=>/\.K[QS]$/.test(s);
const aliases={NVDA:'엔비디아',AAPL:'애플',MSFT:'마이크로소프트 마소',TSLA:'테슬라',GOOG:'구글 알파벳',GOOGL:'구글 알파벳',AMZN:'아마존',META:'메타 페이스북',COIN:'코인베이스',MSTR:'스트래티지 마이크로스트래티지',PLTR:'팔란티어',AMD:'에이엠디',INTC:'인텔',AVGO:'브로드컴',NFLX:'넷플릭스',JPM:'제이피모건',ORCL:'오라클',ARM:'암홀딩스',TSM:'대만 반도체',HOOD:'로빈후드',MU:'마이크론',QCOM:'퀄컴',SPY:'에스앤피',QQQ:'나스닥',VOO:'뱅가드',TSLL:'테슬라 레버리지',SOXL:'반도체 레버리지','035420.KS':'네이버','005380.KS':'현대차','BRK-B':'버크셔 해서웨이'};
const stockState={symbol:'005930.KS',scope:0,key:'',period:1,display:0,pins:new Set(['005930.KS','000660.KS','NVDA','TSLA','AAPL','QQQ']),cache:new Map()};
const getPrefs=(k,f)=>{try{return JSON.parse(localStorage.getItem('qd15.'+k))??f}catch{return f}};
const setPrefs=(k,v)=>{try{localStorage.setItem('qd15.'+k,JSON.stringify(v))}catch{}};
let pinData=getPrefs('stockPins',null);
if(Array.isArray(pinData))stockState.pins=new Set(pinData.filter(k=>securityMap.has(k)));
const stockPeriods=['5d','1y','1y','5y'];
const stockSearch=s=>s.toUpperCase().replace(/\s/g,'');
const stockIndex=securityDB.rows.map(([s,n,m,k])=>stockSearch([s,n,m,k,aliases[s]||''].join(' ')));
function stockPage(){
 const epoch=++deskEpoch,s=stockState;
 let dispose=()=>{};
 $('toolbar').innerHTML=intro('주식','KR · US',segments('stockScope',['전체','국내','미국','ETF','★ 관심'],s.scope));
 $('view').innerHTML=`<div class="qdStocks"><section class="panel"><div class="between mb"><h2>종목 찾기</h2><small id="stockCount"></small></div><input aria-label="종목 검색" id="stockQuery" type="search" placeholder="삼성전자 · 000660 · NVDA · 애플" value="${esc(s.key)}"><div id="matches"></div><p class="hint mt">KIND · Nasdaq Trader · ${esc(securityDB.asof)} 목록<br>종목 기호·기업명·업종 검색. ETF 및 기타 상장증권 포함. ★는 이 브라우저에만 저장됩니다.</p></section>
 <div><section class="panel"><div id="stockHead"></div><div id="productTop"></div><div id="stockQuotes"></div><div id="stockTools"></div><div id="stockGraph"></div></section><div id="stockMetrics" class="stats mt"></div>
 <div class="panel mt"><div class="between"><h2>관심 종목</h2><small>선택하면 조회</small></div><div class="flex mt" id="stockPins"></div></div>
 <p class="hint mt">주식 차트는 정규장이 기본이며 분봉에서 시간외 포함을 선택할 수 있습니다. 표시 가격은 출처·체결 시각·세션에 따라 다를 수 있습니다. 분봉과 장중 일봉은 미확정이며 배당과 환율을 반영하지 않습니다.</p></div></div>`;
 function pin(k){
  if(s.pins.has(k))s.pins.delete(k);else s.pins.add(k);
  setPrefs('stockPins',[...s.pins]);matches();pinList();
  if($('pinCurrent'))$('pinCurrent').textContent=s.pins.has(s.symbol)?'★':'☆'
 }
 function pinList(){
  $('stockPins').innerHTML=[...s.pins].map(k=>`<button data-pick="${k}">${esc(isKR(k)?securityMap.get(k)[1]:k)}</button>`).join('')||'<small>종목 옆의 별을 눌러 추가하세요.</small>'
 }
 function matches(){
  let key=stockSearch(s.key);
  let hits=securityDB.rows.filter(([k,n,m,t],i)=>[true,isKR(k),!isKR(k),t==='ETF',s.pins.has(k)][s.scope]&&stockIndex[i].includes(key));
  hits.sort((a,b)=>Number(b[0].split('.')[0]===key)-Number(a[0].split('.')[0]===key));
  $('stockCount').textContent=fmt(hits.length,0)+'개';
  $('matches').innerHTML=hits.slice(0,80).map(([k,n,m])=>`<div class="stockItem ${k===s.symbol?'current':''}"><button class="stockPick" data-pick="${k}"><b>${esc(isKR(k)?n:k+' · '+(aliases[k]||n))}</b><small>${esc(m)}  ·  ${esc(isKR(k)?k.split('.')[0]:n)}</small></button><button class="pin ${s.pins.has(k)?'gold':''}" aria-label="관심 ${k}" data-pin="${k}">${s.pins.has(k)?'★':'☆'}</button></div>`).join('')+(hits.length>80?'<p class="hint mt">첫 80개 표시 · 이름 또는 기호로 좁혀 보세요.</p>':!hits.length?'<p class="hint mt">일치하는 종목이 없습니다.</p>':'');
  $('matches').scrollTop=0
 }
 function refreshTabs(){
  for(const [id,key] of [['stockScope','scope']])document.querySelectorAll('#'+id+' button').forEach((b,i)=>b.classList.toggle('on',s[key]===i))
 }
 $('stockQuery').oninput=e=>{s.key=e.target.value;matches()};
 $('stockQuery').onkeydown=e=>{if(e.key==='Enter')$('matches').querySelector('button')?.click()};
 for(const id of ['matches','stockPins'])$(id).onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.pin)return pin(b.dataset.pin);
  s.symbol=b.dataset.pick;matches();refresh();
  if(innerWidth<861)$('stockHead').scrollIntoView({block:'start'})
 };
 setSeg('stockScope',v=>{s.scope=v;refreshTabs();matches()});
 function refresh(){
  dispose();dispose=showStock(s,()=>pin(s.symbol),refresh)
 }
 stopDesk=()=>{deskEpoch++;dispose()};
 matches();pinList();refresh()
}
const basePeople=JSON.parse(document.getElementById('peopleData').textContent);
const xValid=s=>typeof s==='string'&&/^[a-zA-Z0-9_]{1,15}$/.test(s);
const xExtra=getPrefs('handles',[]);
const peopleState={current:'',category:'전체',query:'',extra:Array.isArray(xExtra)?xExtra.filter(xValid).slice(0,80):[],received:null,keyword:'',sub:0};
function socialPage(epoch){
 const x=peopleState;let interval,refreshNews,loading=false,embed='',oldIds=null;
 const people=()=>{let items=[...basePeople],seen=new Set(items.map(p=>p[0].toLowerCase()));for(let h of [...x.extra,...(x.received?.accounts||[])])if(xValid(h)&&!seen.has(h.toLowerCase())){seen.add(h.toLowerCase());items.push([h,h,'추가',h])}return items};
 $('view').innerHTML=`<div class="between mb"><div class="flex"><h2>영향력 있는 계정</h2><span class="tag" id="peopleCount"></span></div><div class="flex">${button('xRefresh','↻ 조회')}<span id="xClock" class="hint"></span></div></div>
 <div class="qdStocks"><section class="panel"><div class="between mb"><h2>관심 계정</h2>${selectBox('xGroup',['전체','정책','코인','거래소','금융','테크','추가'].map(i=>[i,i]),x.category)}</div>
 <input id="accountFilter" value="${esc(x.query)}" placeholder="이름 · @계정 검색" aria-label="계정 찾기">
 <div id="peopleList"></div>
 <form id="personAdd" class="flex mt"><input id="userHandle" placeholder="@계정명" aria-label="추가할 계정" maxlength="16" required><button type="submit">추가</button></form>
 <p class="hint mt">추가한 이름은 이 브라우저에 저장됩니다. 직접 스트림 대상은 서버에서 별도 등록합니다.</p></section>
 <div><section class="panel"><div id="xProfile"></div><div id="xState" class="hint mt"></div><div id="xEmbed"></div></section>
 <section class="panel mt"><div class="between mb">${segments('xTabs',['전체','X 원문','관련 보도·발표'],x.sub)}<input id="postFilter" aria-label="본문 검색" placeholder="키워드 검색" value="${esc(x.keyword)}"></div><div id="postRows"></div></section></div></div>`;
 function list(){
  let q=x.query.trim().replace(/^@/,'').toLowerCase();
  let visible=people().filter(p=>(x.category==='전체'||p[2]===x.category)&&(p[0]+p[1]).toLowerCase().includes(q));
  $('peopleCount').textContent=people().length+'개';
  $('peopleList').innerHTML=`<button data-handle="" class="watchPerson ${!x.current?'current':''}"><b>전체 계정</b><small>모든 분야</small></button>`+visible.map(([h,name,cat])=>`<button data-handle="${esc(h)}" class="watchPerson ${x.current===h?'current':''}"><span><b>${esc(name)}</b><small>@${esc(h)}</small></span><small>${esc(cat)}</small></button>`).join('')
 }
 function profile(){
  let r=people().find(p=>p[0]===x.current);
  $('xProfile').innerHTML=r?`<div class="between"><div class="flex"><h2>${esc(r[1])}</h2>${outgoing('https://x.com/'+r[0],'@'+r[0])}</div><div class="flex">${button('xView',embed?'공개 보기 닫기':'X 공개 보기')}${x.extra.includes(x.current)?button('xRemove','목록에서 제거'):''}</div></div>`:`<div class="between"><h2>𝕏 &nbsp; 게시물과 관련 뉴스</h2><small>KST · 최근 수신분</small></div>`;
  if($('xRemove'))$('xRemove').onclick=()=>{x.extra=x.extra.filter(h=>h!==x.current);setPrefs('handles',x.extra);choose('')};
  if($('xView'))$('xView').onclick=async()=>{
   if(embed){embed='';profile();return}
   const h=x.current;embed=h;
   $('xView').textContent='공개 보기 닫기';
   const link=outgoing('https://x.com/'+h,'X에서 확인');
   $('xEmbed').innerHTML='<p class="hint mt">공개 프로필 확인 중…</p>';
   let data=null;
   if(onlineDesk)try{
    const res=await fetch('/profile/'+h,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12500)});
    if(res.ok)data=await res.json()
   }catch{}
   if(epoch!==deskEpoch||embed!==h||x.current!==h)return;
   if(!data?.rows?.length){
    const msg=!onlineDesk?'개인 링크 또는 PC 실행기에서 조회하세요.':data?.state==='limited'?`X 공개 조회 제한 · ${fmt(data.seconds,0)}초 뒤에 다시 시도하세요.`:'공개 자료를 불러오지 못했습니다. 로그인이나 열람 제한이 있을 수 있습니다.';
    $('xEmbed').innerHTML=`<p class="notice mt">${msg} ${link}</p>`;return
   }
   $('xEmbed').innerHTML=`<p class="gold mt">공개 프로필 표본 · 최신순 전체 피드가 아닙니다.</p><small>${when(data.at)} KST 조회 · 최대 10분 캐시 · 과거 인기 글 포함</small><div class="publicSample mt">${data.rows.map(post=>`<article class="post"><div class="between"><small>${when(post.t)} KST · @${esc(h)}</small>${outgoing('https://x.com/'+h+'/status/'+post.id,'X 원문')}</div><p>${esc(post.text)}</p></article>`).join('')}</div>`
  };
  $('xEmbed').innerHTML='';
 }
 function choose(h){x.current=h;embed='';list();profile();feed()}
 function feed(){
  if(epoch!==deskEpoch)return;
  let d=x.received,now=Date.now(),active=d?.state==='connected'&&Math.abs(now-d.seen)<90000;
  let code=active?'X 스트림 연결':d?.state==='off'?'X 스트림 꺼짐':d?.state==='failed'?'조회 실패':!onlineDesk?'저장본':d?.state?.startsWith('http')?'X HTTP '+d.state.slice(4):'연결 확인 중';
  let included=d?.accounts?.some(h=>h.toLowerCase()===x.current.toLowerCase());
  $('status').className='status '+(active?'ok':'off');$('status').innerHTML='<i></i>'+esc(code);
  $('xState').innerHTML=`<b class="${active?'pos':'gold'}">${esc(code)}</b> · ${active?'서버 수신 후 5초마다 화면을 갱신합니다. 최근 24시간 최대 150건, 재게시 제외.':'원문 스트림은 X API 권한과 서버 설정이 필요합니다. 요금이 발생할 수 있습니다.'} ${x.current&&d&&!included?'이 계정은 서버 수신 목록에 없습니다.':''}<br>관련 보도는 제목 일치 및 기관·개인 RSS입니다. X 작성자의 발언으로 해석하지 마세요.`;
  let matches=people().filter(r=>!x.current||r[0]===x.current);
  let isPost=(d?.posts||[]).filter(p=>matches.some(r=>r[0].toLowerCase()===p.handle.toLowerCase())&&now-p.t<DAY).map(p=>[p.t,p.text,'https://x.com/'+p.handle+'/status/'+p.id,'X 원문','@'+p.handle,true]);
  let news=headlinesSorted().filter(([t,title,url,topic,src])=>matches.some(([h,n,c,aliases])=>({'federalreserve':'Fed','SECGov':'SEC','ecb':'ECB','VitalikButerin':'Vitalik 블로그'}[h]===src||aliases.split('|').some(v=>title.toLowerCase().includes(v.toLowerCase())))));
  let a=[...(x.sub===2?[]:isPost),...(x.sub===1?[]:news)].sort((a,b)=>b[0]-a[0]).filter(r=>(r[1]+' '+r[4]).toLowerCase().includes(x.keyword.toLowerCase()));
  $('postRows').innerHTML=a.slice(0,100).map(([t,title,url,topic,src,post])=>`<article class="post"><div class="between"><div class="flex"><span class="tag ${post?'pos':'blue'}">${post?'X 원문':'관련 보도·발표'}</span><b>${esc(src)}</b></div><small>${when(t)} KST</small></div><p>${esc(title)}</p>${outgoing(url,post?'X에서 보기':'원문 열기')}</article>`).join('')||'<p class="notice">조건에 맞는 수신 기록이 없습니다. 구독 시작 전 게시물과 미수신 내역은 계정 링크에서 확인하세요.</p>'
 }
 async function update(){
  if(!onlineDesk||loading||document.hidden)return;
  loading=true;
  try{
   const r=await fetch('/social',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(7000)});
   if(!r.ok)throw Error();
   const d=await r.json();if(epoch!==deskEpoch)return;
   if(oldIds){let n=d.posts.filter(p=>!oldIds.has(p.id)).length;if(n)notice(`X 새 게시물 ${n}건`)}
   oldIds=new Set(d.posts.map(p=>p.id));
   const refreshList=x.received?.accounts?.join()!==d.accounts.join();x.received=d;
   if(refreshList)list();$('xClock').textContent=when(Date.now())+' KST 조회'
  }catch{if(epoch===deskEpoch)x.received={...(x.received||{}),state:'failed'}}
  finally{loading=false}
  feed()
 }
 $('peopleList').onclick=e=>{let b=e.target.closest('button');if(b)choose(b.dataset.handle)};
 $('xGroup').onchange=e=>{x.category=e.target.value;list()};
 $('accountFilter').oninput=e=>{x.query=e.target.value;list()};
 $('postFilter').oninput=e=>{x.keyword=e.target.value;feed()};
 $('personAdd').onsubmit=e=>{
  e.preventDefault();let h=$('userHandle').value.trim().replace(/^@/,'');
  if(!xValid(h))return notice('영문, 숫자, 밑줄만 1~15자 사용할 수 있습니다.');
  let item=people().find(p=>p[0].toLowerCase()===h.toLowerCase());
  if(!item){if(x.extra.length>=80)return notice('사용자 계정은 80개까지 등록됩니다.');x.extra.push(h);setPrefs('handles',x.extra)}
  $('userHandle').value=x.query=$('accountFilter').value='';x.category=$('xGroup').value='전체';choose(item?.[0]||h)
 };
 setSeg('xTabs',i=>{x.sub=i;document.querySelectorAll('#xTabs button').forEach((b,j)=>b.classList.toggle('on',i===j));feed()});
 const reload=()=>{update();if(onlineDesk)refreshIntel('news').then(feed)};
 $('xRefresh').onclick=reload;
 list();profile();feed();reload();
 if(onlineDesk){interval=setInterval(update,5000);refreshNews=setInterval(()=>refreshIntel('news').then(feed),60000)}
 stopDesk=()=>{deskEpoch++;clearInterval(interval);clearInterval(refreshNews)}
}
const connectedBot=!!document.querySelector('meta[name=qd-bot][content=connected]');
let lastBotFile=null;
const safeTime=t=>Number.isFinite(Date.parse(t))?when(Date.parse(t)):'—';
function normalizeBot(raw){
 if(!raw||typeof raw!=='object'||!Object.hasOwn(raw,'status'))throw Error('기존 대시보드의 /api/all 형식 JSON을 선택하세요.');
 const status=raw.status || {};
 const records=k=>(Array.isArray(raw[k])?raw[k]:[]).filter(p=>p&&/^[A-Z0-9]{2,18}USDT$/.test(p.symbol)&&Number.isFinite(Date.parse(p.time))).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
 const pos=Array.isArray(status.positions)?status.positions:[];
 const now=Date.parse(raw.now),t=Date.parse(status.time);
 const stale=!(Number.isFinite(t)&&Number.isFinite(now)&&now-t>=-30000&&now-t<=(+raw.staleMinutes||3)*60000);
 const ok=Array.isArray(status.positions)&&pos.every(p=>p&&/^[A-Z0-9]{2,18}USDT$/.test(p.symbol)&&['LONG','SHORT'].includes(p.side)&&Number.isFinite(p.notional)&&p.notional>=0);
 const riskOK=ok&&pos.length>0&&Number.isFinite(status.equity)&&status.equity>0&&pos.every(p=>book.has(p.symbol.slice(0,-4)));
 return {status,stale,positions:ok?pos:[],posOK:ok,riskOK,journal:records('journal'),sentiment:records('sentiment'),decisions:records('decisions'),reports:(Array.isArray(raw.reports)?raw.reports:[]).filter(day=>typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)),
  startEquity:+raw.startEquity>0?+raw.startEquity:null,stopPct:+raw.stopDrawdownPct>0?+raw.stopDrawdownPct:35,riskModel:raw.riskModel&&typeof raw.riskModel==='object'?raw.riskModel:null}
}
// Trading- additions: start-equity return, tier, stop line, live performance and the bot's own risk model.
function botExtras(d){
 const s=d.status||{},e=+s.equity,peak=+s.equityPeak,start=d.startEquity,num=v=>Number.isFinite(+v)&&v!==null&&v!==''?+v:null;
 const fromStart=start&&e>0?e/start-1:null,stopLine=peak>0?peak*(1-d.stopPct/100):null,room=stopLine&&e>0?e/stopLine-1:null;
 const pf=s.perf||{},bk=s.book||null,rm=d.riskModel;
 const tile=(k,v,sub,c='')=>stat(k,v,sub,c);
 let html=`<div class="stats mb">${tile('시작 대비',pct(fromStart),start?'시작 '+fmt(start)+' USDT':'시작금 미설정',paint(fromStart))}${tile('운용 단계',esc(s.tier||'—'),'거래당 위험 '+(num(s.riskPerTradePct)??'—')+'% · '+(num(s.leverage)??'—')+'배')}${tile('멈춤선까지',pct(room),'고점 −'+d.stopPct+'% = '+fmt(stopLine)+' USDT',room!=null&&room<.1?'neg':'')}${tile('거래 수',num(pf.trades)??'—','승률 '+(num(pf.winRatePct)??'—')+'%')}${tile('손익비 (PF)',pf.profitFactor==null?(pf.trades>0&&pf.avgLoss==null?'손실 없음':'—'):fmt(pf.profitFactor,2),'평균 이익 '+fmt(pf.avgWin,3)+' / 손실 '+fmt(pf.avgLoss,3))}</div>`;
 const rows=[['최대 낙폭',pf.maxDrawdownPct!=null?fmt(-pf.maxDrawdownPct,1)+'%':'—'],['가장 긴 회복 대기',pf.longestUnderwaterDays!=null?pf.longestUnderwaterDays+'일':'—'],['최악 연속 손실',pf.worstLosingStreak!=null?pf.worstLosingStreak+'번':'—'],
  ['샤프 지수',pf.enoughDays&&pf.sharpe!=null?fmt(pf.sharpe,2):'기록 30일 후'],['소르티노 지수',pf.enoughDays&&pf.sortino!=null?fmt(pf.sortino,2):'기록 30일 후'],['기록 일수',pf.days!=null?pf.days+'일':'—']];
 const months=pf.enoughDays&&pf.monthly?Object.entries(pf.monthly).slice(-12):[];
 html+=`<div class="row2 mb"><section class="panel"><h2 class="mb">실계좌 성과 지표</h2>${rows.map(([k,v])=>metricRow(k,v)).join('')}${months.length?'<h3 class="mt">월별 수익률</h3>'+months.map(([k,v])=>metricRow(k,badgeVal(v/100,fmt(v,1)+'%'))).join(''):'<p class="hint mt">월별 수익률과 샤프·소르티노는 기록이 30일 쌓이면 표시합니다. 짧은 기록의 지표는 운의 영향이 큽니다.</p>'}</section>`;
 const contrib=bk?.contributionPct?Object.entries(bk.contributionPct):[];
 html+=`<section class="panel"><h2 class="mb">봇의 위험 분석</h2>${bk?metricRow('하루 1σ 변동',fmt(bk.dailyRiskUsdt,3)+' USDT ('+fmt(bk.dailyRiskPct,2)+'%)')+metricRow('나쁜 날 (20일에 1번)','−'+fmt(bk.bad95Usdt,3)+' USDT')+metricRow('BTC 환산 노출',fmt(bk.btcEquivalentUsdt,2)+' USDT')+contrib.map(([k,v])=>metricRow(esc(k)+' 위험 기여',v+'%')).join('')+(bk.warnings||[]).map(w=>`<p class="notice mt">${esc(w)}</p>`).join(''):'<p class="hint">보유 포지션이 없거나 아직 계산 전입니다.</p>'}
 ${rm?.corr?'<h3 class="mt">코인 상관계수 (봇 계산, '+esc(String(rm.days||'—'))+'일)</h3>'+Object.entries(rm.corr).map(([a,row])=>metricRow(esc(a),Object.entries(row).filter(([b])=>b!==a).map(([b,c])=>esc(b.replace('USDT',''))+' '+fmt(c,2)).join(' · '))).join(''):''}
 <p class="hint mt">과거 변동으로 추정한 값입니다. 급락 때는 상관이 커져 실제 손실이 더 클 수 있습니다.</p></section></div>`;
 return html
}
function botPage(){
 let epoch=++deskEpoch,interval,ctrl,pending=false;
 const valid=()=>epoch===deskEpoch;
 $('toolbar').innerHTML=intro('내 봇','READ ONLY',connectedBot?'<a href="/classic" class="blue">기존 화면 ↗</a>'+button('botLoad','↻ 갱신'):'<label>기록 JSON <input id="botFile" type="file" accept=".json,application/json"></label>');
 $('view').innerHTML='<div id="botMessage" class="hint mb"></div><div id="botSummary"></div>';
 function statusTop(label,ok=false){$('status').className='status '+(ok?'ok':'off');$('status').innerHTML='<i></i>'+esc(label)}
 function show(d){
  const {status:s,positions:p}=d;
  const isFile=!connectedBot,lag=isFile||d.stale;
  statusTop(isFile?'파일 분석':lag?'기록 지연':'봇 기록 연결',!lag);
  const peak=Number.isFinite(s.equityPeak)&&s.equityPeak>0&&Number.isFinite(s.equity)?s.equity/s.equityPeak-1:null;
  const gross=d.posOK?sum(p.map(a=>a.notional)):null;
  const empty=(n,label)=>`<tr><td colspan="${n}">${label}</td></tr>`;
  $('botMessage').textContent=(isFile?'사용자 제공 파일 · 실시간 연결 없음':d.stale?'기록 지연 또는 상태 없음 · 조회 시각을 확인하세요.':'자동 갱신 30초')+' · 봇 기록 '+safeTime(s.time)+' KST · 주문 전송 없음';
  const bySymbol=new Map();for(let r of d.sentiment)if(!bySymbol.has(r.symbol))bySymbol.set(r.symbol,r);
  $('botSummary').innerHTML=`<div class="stats mb">${stat('운영 모드',esc(s.mode?.toString().toUpperCase()||'—'),esc(s.interval||'주기 없음'),s.mode==='live'?'gold':'')}${stat('순자산 USDT',fmt(s.equity),'최고 '+fmt(s.equityPeak))}${stat('고점 대비',pct(peak),'봇 기록 기준',paint(peak))}${stat('총 명목 USDT',fmt(gross),d.posOK?p.length+'개 포지션':'미확인')}${stat('일일 손실 제한',s.dailyHalted===true?'중단':s.dailyHalted===false?'미발동':'—','운영 봇 판정',s.dailyHalted?'neg':'')}</div>
  ${botExtras(d)}
  <section class="panel"><div class="between mb"><h2>보유 포지션</h2>${button('botRisk','위험 분석으로 복사 →','primary')}</div>
  ${table(['종목','방향','수량','진입가','표시가','미실현 손익','손절가','목표가'],p.map(a=>tr([a.symbol,a.side,fmt(a.qty,5),price(a.entry),price(a.mark),badgeVal(a.pnl,fmt(a.pnl)),price(a.stop),price(a.takeProfit)])).join('')||empty(8,d.posOK?'보유 기록 없음':'포지션 미확인'))}
  <p class="hint mt">가상 위험 계산에 순자산과 부호 있는 명목금액을 복사합니다. ${d.riskOK?'위험 계산은 로컬 과거 자료의 기준일을 사용합니다.':'유효한 포지션, 양수 순자산 및 전 종목의 4시간 이력이 필요합니다.'} ${!isFile&&d.stale?'기록이 지연되어 복사를 막았습니다.':''}</p></section>
  <section class="panel mt"><h2 class="mb">봇이 관측한 파생 지표</h2>${table(['종목','관측 KST','펀딩 %','OI 수량','OI 금액 변화 %','롱 계정 %','상위 롱 %','테이커 매수/매도'],[...bySymbol.values()].map(a=>tr([a.symbol,safeTime(a.time),fmt(a.fundingRatePct,5),compact(a.openInterest),fmt(a.oiChangePct),fmt(a.crowdLongPct,1),fmt(a.topTraderLongPct,1),fmt(a.takerBuySellRatio)])).join('')||empty(8,'관측 기록 없음'))}
  <p class="hint mt">봇의 OI 변화는 금액 기준입니다. 최근 표시 펀딩과 백테스트의 8시간 환산 확정률이 다릅니다. 공식 진입 필터 재현에는 확정 자료와 시점별 목표 방향 CSV가 필요합니다.</p></section>
  <div class="row2 mt"><section class="panel"><h2 class="mb">최근 판단</h2>${table(['종목','시각 KST','판정','희망 방향','확신','ADX','사유'],d.decisions.slice(0,12).map(r=>tr([r.symbol,safeTime(r.time).slice(5),esc(r.decision),esc(r.want||'—'),Number.isFinite(r.conviction)?badgeVal(r.conviction,fmt(r.conviction,2)):'—',Number.isFinite(r.adx)?fmt(r.adx,1):'—',esc(r.reason||'—')])).join('')||empty(7,'판단 없음'))}<p class="hint mt">진입 조건: |확신| ≥ 0.5 그리고 ADX ≥ 20 (봇 설정 기준, 이 화면은 읽기만 합니다)</p></section>
  <section class="panel"><h2 class="mb">최근 체결</h2>${table(['종목','시각 KST','구분','체결가','기록 손익','수수료'],d.journal.slice(0,12).map(r=>tr([r.symbol,safeTime(r.time).slice(5),esc(r.event),price(r.price),fmt(r.pnl),fmt(r.fee,4)])).join('')||empty(6,'체결 없음'))}</section></div>
  <section class="panel mt"><div class="between"><h2>가상 필터 검토</h2>${button('toShadow','전략 검증으로 이동 →')}</div>
  <p class="hint mt">최근 판단은 체결이나 목표 포지션과 다릅니다. A~E 비교를 위해 데이터 관리에서 별도의 time_utc,side 파일을 먼저 불러오세요. 비교 결과와 X 게시물은 거래 봇으로 전송하지 않습니다.</p>
  ${connectedBot&&d.reports.length?`<div class="flex mt">${d.reports.slice(0,5).map(v=>`<a class="blue" target="_blank" rel="noopener noreferrer" href="/api/report?day=${v}">${v} 보고서 ↗</a>`).join('')}</div>`:''}</section>`;
  $('botRisk').disabled=!d.riskOK||(!isFile&&d.stale);
  $('botRisk').onclick=()=>{
   if(!d.riskOK||(!isFile&&d.stale))return;
   const exposure=new Map(syms().map(k=>[k,0]));
   for(let a of p){const k=a.symbol.slice(0,-4);exposure.set(k,exposure.get(k)+(a.side==='SHORT'?-a.notional:a.notional))}
   positions=exposure;riskCapital=s.equity;asOf=day(Math.min(...['BTC',...p.map(v=>v.symbol.slice(0,-4))].map(k=>book.get(k).at(-1).t)));go(2);notice('가상 포지션을 복사했습니다. 추정 기준일 '+asOf+' UTC')
  };
  $('toShadow').onclick=()=>go(1)
 }
 async function pull(){
  if(pending||document.hidden||!valid())return;
  pending=true;ctrl=new AbortController();let timeout=setTimeout(()=>ctrl.abort(),22000);
  try{
   let r=await fetch('/api/all',{credentials:'same-origin',cache:'no-store',signal:ctrl.signal,redirect:'error'});
   if(!r.ok)throw Error('HTTP '+r.status);
   const raw=await r.json();if(valid())show(normalizeBot(raw))
  }catch{if(valid()){statusTop('조회 실패');$('botSummary').textContent='봇 기록을 가져올 수 없습니다. 기존 로그인, 버킷 연결 및 /api/all 응답을 확인하세요.';$('botMessage').textContent='이전 값은 숨겼습니다.'}}
  finally{clearTimeout(timeout);pending=false}
 }
 if(connectedBot){$('botLoad').onclick=pull;pull();interval=setInterval(pull,30000)}
 else{
  statusTop('개인 검토판');
  $('botFile').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;
   try{if(file.size>3000000)throw Error('3MB 이하 JSON 파일을 사용하세요.');let data=normalizeBot(JSON.parse(await file.text()));if(valid()){lastBotFile=data;show(data)}}
   catch{if(valid())notice('기존 대시보드의 /api/all 형식 JSON을 확인하세요.')}
  };
  if(lastBotFile)show(lastBotFile);
  else $('botSummary').innerHTML=`<section class="panel qdBrief"><h2>봇 기록을 연결하기 전입니다</h2><p>이 검토판은 운영 계정에 접근하지 않습니다. Claude용 통합 파일을 기존 인증 대시보드에 적용하면 /api/all에서 상태를 읽습니다. 이곳에서는 비밀값과 계좌 식별자를 제거한 JSON 파일로 확인할 수 있습니다.</p></section><div class="stats mt">${stat('연결 대상','Trading-','기존 대시보드')}${stat('운영 모드','—','서버 기록 대기')}${stat('보유 포지션','—','기록 제공 전')}${stat('주문 권한','없음','읽기 전용','pos')}</div>`
 }
 stopDesk=()=>{deskEpoch++;clearInterval(interval);ctrl?.abort()}
}
