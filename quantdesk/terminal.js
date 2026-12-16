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
 <div><section class="panel mb" id="truthBox"></section><section class="panel"><div id="xProfile"></div><div id="xState" class="hint mt"></div><div id="xEmbed"></div></section>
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
 let truthTimer=0,truthOpen=false;
 async function truth(){
  if(epoch!==deskEpoch)return;
  const box=$('truthBox');if(!box)return;
  let d=null;
  if(onlineDesk)try{const r=await fetch('/extra/truth',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(15000)});if(r.ok)d=await r.json()}catch{}
  if(epoch!==deskEpoch)return;
  const rows=d?.rows||[],show=truthOpen?rows.slice(0,15):rows.slice(0,3);
  const head=`<div class="between mb"><div class="flex"><h2>트럼프 · 트루스 소셜</h2><span class="tag">원문</span></div><small class="hint">${d?.at?when(d.at)+' KST 조회 · 1분마다':''}</small></div>`;
  if(!rows.length){box.innerHTML=head+`<p class="hint">${onlineDesk?'불러오지 못했습니다. 1분 뒤 다시 시도합니다.':'서버 실행 시에만 표시됩니다.'}</p>`;return}
  box.innerHTML=head+show.map(r=>`<article class="post truthPost"><div class="between"><small>${when(r.t)} KST${r.removed?' · <span class="neg">삭제됨</span>':''}</small><small>${[r.url&&outgoing(r.url,'원문'),r.archive&&outgoing(r.archive,'보관본')].filter(Boolean).join(' · ')}</small></div><p>${r.text?esc(r.text).replace(/\n/g,'<br>'):'<span class="hint">글 없이 사진·영상만 올린 게시물</span>'}${r.media&&r.text?` <span class="hint">· 사진·영상 ${r.media}개</span>`:''}</p></article>`).join('')
   +`<div class="between mt"><small class="hint">${esc(d.source)}. 보관 사이트를 거쳐 몇 분 늦을 수 있습니다.</small>${rows.length>3?button('truthMore',truthOpen?'접기':'더 보기 ('+Math.min(15,rows.length)+'개)'):''}</div>`;
  if($('truthMore'))$('truthMore').onclick=()=>{truthOpen=!truthOpen;truth()};
 }
 truth();
 if(onlineDesk){interval=setInterval(update,5000);refreshNews=setInterval(()=>refreshIntel('news').then(feed),60000);truthTimer=setInterval(truth,60000)}
 stopDesk=()=>{deskEpoch++;clearInterval(interval);clearInterval(refreshNews);clearInterval(truthTimer)}
}
const connectedBot=!!document.querySelector('meta[name=qd-bot][content=connected]');
let lastBotFile=null;
let repDay='';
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
// Trading- bot view (everything the old dashboard had, in QuantDesk style). Read-only.
const BOT_DEC={ENTER:'진입',HOLD:'대기',KEEP:'유지',VETO:'거부',CLOSE:'청산'};
const BOT_AN={trend:'추세',breakout:'돌파',momentum:'모멘텀',regime:'장기'},BOT_SG={bullish:'사자',bearish:'팔자',neutral:'중립'};
const botNum=v=>v!==null&&v!==''&&Number.isFinite(+v)?+v:null;
const botSign=(v,n=2)=>v==null||!Number.isFinite(v)?'—':(v>0?'+':v<0?'−':'')+fmt(Math.abs(v),n);
const botWhy=x=>(/^위원회 확신/.test(x.reason||'')&&Array.isArray(x.votes)&&x.votes.length)?x.votes.map(v=>`${BOT_AN[v.a]||v.a} ${BOT_SG[v.s]||v.s}`).join(' · '):(x.reason||'');
function botAlerts(d){
 const s=d.status||{},peak=botNum(s.equityPeak),e=botNum(s.equity),out=[];
 if(connectedBot&&d.stale)out.push('봇 기록이 늦게 들어오고 있습니다. 봇이 멈췄는지 확인하세요.');
 if(peak&&e!=null&&e/peak-1<=-d.stopPct/100)out.push('멈춤 기준(최고치 −'+d.stopPct+'%)에 도달했습니다. 봇을 멈추고 점검하세요.');
 if(s.dailyHalted===true)out.push('오늘은 하루 손실 한도에 걸려 신규 진입을 쉬고 있습니다.');
 return out.map(a=>`<p class="notice mb">${esc(a)}</p>`).join('')
}
function botKpis(d){
 const s=d.status||{},e=botNum(s.equity),peak=botNum(s.equityPeak),start=d.startEquity;
 const fromStart=start&&e!=null?e/start-1:null,dd=peak&&e!=null?e/peak-1:null,stopLine=peak?peak*(1-d.stopPct/100):null;
 const gross=d.posOK?sum(d.positions.map(a=>a.notional)):null;
 return `<div class="stats mb">${stat('계좌 평가금액',fmt(e)+' <em>USDT</em>',start?'시작 '+fmt(start)+' 대비 <b class="'+paint(fromStart)+'">'+pct(fromStart,1)+'</b>':'시작 금액 미설정')}${stat('최고치',fmt(peak),'최고치 대비 <b class="'+paint(dd)+'">'+pct(dd,1)+'</b>')}${stat('멈춤 기준',fmt(stopLine),'최고치 −'+d.stopPct+'% · 여유 '+fmt(stopLine!=null&&e!=null?e-stopLine:null)+' USDT',stopLine&&e&&e/stopLine-1<.1?'neg':'')}${stat('운용 단계',esc(s.tier||'—'),'1회 위험 '+(botNum(s.riskPerTradePct)??'—')+'% · 레버리지 '+(botNum(s.leverage)??'—')+'배')}${stat('운영',esc(String(s.mode||'—').toUpperCase())+' · '+esc(s.interval||'—'),'움직이는 금액 '+fmt(gross)+' USDT · '+(d.posOK?d.positions.length+'개':'미확인'),s.mode==='live'?'gold':'')}</div>`
}
function botPositions(d){
 const ps=d.positions,head=`<div class="between mb"><h2>지금 포지션</h2>${button('botRisk','위험 분석으로 복사 →','primary')}</div>`;
 if(!ps.length)return `<section class="panel">${head}<p class="hint">${d.posOK?'포지션 없음 · 조건이 맞을 때까지 기다리는 중':'포지션 정보를 확인할 수 없습니다.'}</p></section>`;
 return `<section class="panel">${head}${ps.map(a=>{
  const dir=a.side==='LONG'?1:-1,entry=botNum(a.entry),mark=botNum(a.mark),stop=botNum(a.stop),tp=botNum(a.takeProfit),qty=botNum(a.qty);
  const stopPnl=stop!=null&&entry!=null&&qty!=null?(stop-entry)*qty*dir:null,tpPnl=tp!=null&&entry!=null&&qty!=null?(tp-entry)*qty*dir:null;
  let bar='';
  if(stop!=null&&tp!=null&&entry!=null&&mark!=null&&stop!==tp){
   // left = stop, right = take-profit, whatever the direction
   const at=x=>Math.max(0,Math.min(100,(x-stop)/(tp-stop)*100));
   bar=`<div class="botBar"><span class="botBarFill" style="width:${at(mark).toFixed(1)}%"></span><i style="left:${at(entry).toFixed(1)}%" title="진입"></i><b style="left:${at(mark).toFixed(1)}%"></b></div>
   <div class="between"><small class="neg">손절 ${price(stop)}</small><small>진입 ${price(entry)} · 지금 <b>${price(mark)}</b></small><small class="pos">익절 ${price(tp)}</small></div>`
  }
  return `<div class="botPos"><div class="flex mb"><b>${esc(a.symbol)}</b><span class="tag ${a.side==='LONG'?'pos':'neg'}">${a.side==='LONG'?'롱 · 오르면 수익':'숏 · 내리면 수익'}</span><small>${fmt(qty,4)}개 · 진입 ${safeTime(a.openedAt)} KST</small></div>
  <div class="stats">${stat('지금 손익',badgeVal(botNum(a.pnl),botSign(botNum(a.pnl),3)),'USDT')}${stat('진입가 → 현재가',price(entry)+' → '+price(mark),'')}${stat('손절되면',`<span class="neg">${botSign(stopPnl)}</span>`,'USDT')}${stat('익절되면',`<span class="pos">${botSign(tpPnl)}</span>`,'USDT')}${stat('움직이는 금액',fmt(botNum(a.notional)),'USDT')}</div>${bar}</div>`}).join('')}
 <p class="hint mt">손절·익절 주문은 거래소에 걸려 있습니다. 이 화면은 읽기만 합니다.</p></section>`
}
function botLine(points,{h=170,bands=[],color='#55E2BD'}={}){
 if(points.length<2)return '<p class="hint">자료가 더 쌓이면 그래프가 보입니다.</p>';
 const W=600,P=30,ys=points.map(p=>p.y).concat(bands),mn=Math.min(...ys),mx=Math.max(...ys),r=mx-mn||1;
 const X=i=>P+i*(W-P*2)/(points.length-1),Y=v=>h-P-(v-mn)/r*(h-P*2);
 const path=points.map((p,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(p.y).toFixed(1)).join(' ');
 const g=bands.map(b=>`<line x1="${P}" x2="${W-P}" y1="${Y(b).toFixed(1)}" y2="${Y(b).toFixed(1)}" stroke="#4a5868" stroke-dasharray="4 4"/><text x="${W-P+3}" y="${(Y(b)+4).toFixed(1)}" font-size="10" fill="#99a9bc">${b}</text>`).join('');
 const last=points.at(-1);
 return `<svg viewBox="0 0 ${W} ${h}" role="img" style="width:100%;height:auto">${g}<path d="${path}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${X(points.length-1).toFixed(1)}" cy="${Y(last.y).toFixed(1)}" r="4" fill="${color}"/>
 <text x="${P}" y="${h-8}" font-size="10" fill="#99a9bc">${esc(points[0].l)}</text><text x="${W-P}" y="${h-8}" font-size="10" fill="#99a9bc" text-anchor="end">${esc(last.l)}</text><text x="${P}" y="12" font-size="10" fill="#99a9bc">최고 ${fmt(mx)}</text></svg>`
}
function botEquity(d){
 const closes=d.journal.filter(t=>t.event==='CLOSE'&&Number.isFinite(t.pnl)).slice().reverse();
 const e=botNum(d.status?.equity),base=d.startEquity??(e!=null?e-sum(closes.map(t=>t.pnl)):0);
 let eq=base;const pts=[{y:base,l:'시작'}];
 for(const t of closes){eq+=t.pnl;pts.push({y:eq,l:safeTime(t.time).slice(5)})}
 if(e!=null)pts.push({y:e,l:'지금'});
 return botLine(pts)+'<p class="hint">시작 → 청산마다 → 지금(미실현 손익 포함) 순서입니다.</p>'
}
function botConviction(d){
 const ds=d.decisions.filter(x=>Number.isFinite(x.conviction)).slice(0,60).reverse();
 return botLine(ds.map(x=>({y:x.conviction,l:safeTime(x.time).slice(5)})),{bands:[0.5,0,-0.5],color:'#7AAAFF'})+'<p class="hint">+0.5 위는 사자, −0.5 아래는 팔자 신호입니다(점선). 추세 강도(ADX) 20 이상, 손절폭 6% 이하일 때만 진입합니다.</p>'
}
function botDecisions(d){
 const rows=d.decisions.slice(0,15).map(x=>tr([safeTime(x.time).slice(5),esc((x.symbol||'').replace('USDT','')),price(botNum(x.price)),Number.isFinite(x.conviction)?badgeVal(x.conviction,botSign(x.conviction)):'—',Number.isFinite(x.adx)?fmt(x.adx,0):'—',`<span class="tag">${esc(BOT_DEC[x.decision]||x.decision)}${x.want?' '+(x.want==='LONG'?'롱':'숏'):''}</span>`,`<small>${esc(botWhy(x))}</small>`])).join('');
 return table(['시각 KST','코인','가격','확신','ADX','결정','이유'],rows||'<tr><td colspan="7">아직 판단 기록 없음</td></tr>')
}
function botSentiment(d){
 const s=d.sentiment[0];
 if(!s)return '<p class="hint">아직 기록이 없습니다. 4시간마다 쌓입니다.</p>';
 const f=botNum(s.fundingRatePct),oi=botNum(s.openInterestUsdt),doi=botNum(s.oiChangePct),crowd=botNum(s.crowdLongPct),top=botNum(s.topTraderLongPct),tk=botNum(s.takerBuySellRatio);
 return `<small>${esc(s.symbol)} · ${safeTime(s.time)} KST</small>
 ${metricRow('펀딩비',f!=null?botSign(f,4)+'% · '+(f>0?'롱이 숏에게 돈을 냄 (롱 쏠림)':'숏이 롱에게 돈을 냄 (숏 쏠림)'):'—')}
 ${metricRow('미결제약정',oi!=null?fmt(oi/1e6,0)+'M$ · 4시간 '+(doi!=null?botSign(doi,1)+'%':'—'):'—')}
 ${metricRow('개인 롱 비율',crowd!=null?fmt(crowd,1)+'%'+(crowd>=70?' · 한쪽으로 쏠림':''):'—')}
 ${metricRow('큰손 롱 비율',top!=null?fmt(top,1)+'%':'—')}
 ${metricRow('시장가 매수/매도',tk!=null?fmt(tk,2)+(tk>1?' · 급하게 사는 쪽이 많음':' · 급하게 파는 쪽이 많음'):'—')}
 <p class="hint mt">기록 ${d.sentiment.length}개 · 매매에는 쓰지 않고 쌓는 중입니다. 더 넓은 시장 자료는 퀀트 랩 → 파생 레이더에서 볼 수 있습니다.</p>`
}
function botRisk(d){
 const m=d.riskModel,b=d.status?.book;
 if(!m||!m.coins)return '<p class="hint">다음 4시간 봉이 닫히면 계산됩니다.</p>';
 const syms=Object.keys(m.coins),short=x=>esc(x.replace('USDT',''));
 let h=table(['코인','하루 변동성','BTC 베타'],syms.map(x=>tr([short(x),fmt(botNum(m.coins[x].dailyVolPct),1)+'%',fmt(botNum(m.coins[x].betaToBench),2)])).join(''));
 if(m.corr)h+=`<h3 class="mt mb">상관관계</h3>`+table(['',...syms.map(short)],syms.map(a=>tr([short(a),...syms.map(c=>fmt(botNum(m.corr[a]?.[c]),2))])).join(''));
 if(b){h+=`<div class="mt">${metricRow('보통 하루 흔들림','±'+fmt(botNum(b.dailyRiskUsdt))+' USDT (±'+fmt(botNum(b.dailyRiskPct),1)+'%)')}${metricRow('20일에 한 번 나쁜 날','<span class="neg">−'+fmt(botNum(b.bad95Usdt))+' USDT</span>')}${metricRow('BTC로 치면',botSign(botNum(b.btcEquivalentUsdt),1)+' USDT')}${Object.entries(b.contributionPct||{}).map(([k,v])=>metricRow(esc(k.replace('USDT',''))+' 위험 기여',fmt(botNum(v),0)+'%')).join('')}</div>`+(b.warnings||[]).map(w=>`<p class="notice mt">${esc(w)}</p>`).join('')}
 return h+`<p class="hint mt">최근 ${esc(String(m.days??'—'))}일 기준 · ${safeTime(m.time)} KST 계산. 1에 가까울수록 같이 움직입니다. 분석용이며 매매에는 쓰지 않습니다.</p>`
}
function botPerf(d){
 const p=d.status?.perf;
 if(!p)return '<p class="hint">다음 4시간 봉에 계산됩니다.</p>';
 const v=(x,suf='')=>x==null?'—':x+suf;
 const pf=p.profitFactor==null?(p.trades>0&&p.avgLoss==null?'손실 없음':'—'):fmt(p.profitFactor,2);
 let h=`<div class="stats">${stat('거래 수',v(p.trades),'승률 '+v(p.winRatePct,'%'))}${stat('손익비 (PF)',pf,'평균 이익 '+fmt(p.avgWin,3)+' / 손실 '+fmt(p.avgLoss,3))}${stat('거래당 평균',badgeVal(p.expectancy,botSign(p.expectancy,3)),'USDT')}${stat('최대 낙폭',p.maxDrawdownPct!=null?fmt(p.maxDrawdownPct,1)+'%':'—','최장 연속 손실 '+v(p.worstLosingStreak,'회'))}${stat('샤프 / 소르티노',p.enoughDays?fmt(p.sharpe,2)+' / '+fmt(p.sortino,2):'—',p.enoughDays?'1 이상 양호, 2 이상 우수':'기록 30일 후 (지금 '+v(p.days,'일')+')')}</div>`;
 const months=p.enoughDays&&p.monthly?Object.entries(p.monthly).slice(-12):[];
 if(months.length)h+=`<div class="mt">${table(['월',...months.map(([k])=>esc(k.slice(2)))],tr(['수익',...months.map(([,x])=>badgeVal(x,botSign(x,1)+'%'))]))}</div>`;
 return h+'<p class="hint mt">짧은 기록의 지표는 운의 영향이 큽니다.</p>'
}
function botTrades(d){
 const t=d.journal.slice(0,40);
 return table(['시각 KST','구분','코인','방향','수량','가격','손익','수수료','이유'],t.map(x=>tr([safeTime(x.time).slice(5),x.event==='OPEN'?'진입':x.event==='CLOSE'?'청산':esc(x.event),esc((x.symbol||'').replace('USDT','')),x.event==='OPEN'?(x.side==='SELL'?'숏':'롱'):(x.side==='BUY'?'숏 정리':'롱 정리'),fmt(botNum(x.qty),4),price(botNum(x.price)),Number.isFinite(x.pnl)?badgeVal(x.pnl,botSign(x.pnl,3)):'—',fmt(botNum(x.fee),4),`<small>${esc((x.event==='OPEN'?(x.reason||'').replace(/\s*추세\(.*$/,''):(x.reason||'')).slice(0,60))}</small>`])).join('')||'<tr><td colspan="9">아직 거래 없음</td></tr>')
}
function botPage(){
 let epoch=++deskEpoch,interval,ctrl,pending=false;
 const repCache=new Map();
 const valid=()=>epoch===deskEpoch;
 $('toolbar').innerHTML=intro('내 봇','READ ONLY',connectedBot?button('botLoad','↻ 갱신'):'<label>기록 JSON <input id="botFile" type="file" accept=".json,application/json"></label>');
 $('view').innerHTML='<div id="botMessage" class="hint mb"></div><div id="botSummary"></div>';
 function statusTop(label,ok=false){$('status').className='status '+(ok?'ok':'off');$('status').innerHTML='<i></i>'+esc(label)}
 function show(d){
  const {status:s,positions:p}=d;
  const isFile=!connectedBot,lag=isFile||d.stale;
  const age=Number.isFinite(Date.parse(s.time))?Math.round((Date.now()-Date.parse(s.time))/60000):null;
  statusTop(d.demo?'데모 데이터':isFile?'파일 분석':lag?'봇 응답 없음'+(age!=null?' '+age+'분':''):'봇 정상 작동',!lag);
  $('botMessage').textContent=(d.demo?'데모용 예시 데이터입니다. 실제 계좌·실제 거래가 아닙니다':isFile?'사용자 제공 파일 · 실시간 연결 없음':d.stale?'봇 기록이 늦습니다 · 마지막 기록 '+safeTime(s.time)+' KST':'자동 갱신 30초 · 봇 기록 '+safeTime(s.time)+' KST')+' · 읽기 전용 (주문 기능 없음)';
  $('botSummary').innerHTML=botAlerts(d)+botKpis(d)+botPositions(d)+
   `<div class="row2 mt"><section class="panel"><h2 class="mb">잔고 흐름 <small>청산된 거래 기준</small></h2>${botEquity(d)}</section>
   <section class="panel"><h2 class="mb">위원회 판단 흐름 <small>확신 점수</small></h2>${botConviction(d)}</section></div>
   <section class="panel mt"><h2 class="mb">최근 판단</h2>${botDecisions(d)}</section>
   <div class="row2 mt"><section class="panel"><h2 class="mb">시장 심리 <small>봇이 4시간마다 기록</small></h2>${botSentiment(d)}</section>
   <section class="panel"><h2 class="mb">위험 분석 <small>Barra 방식</small></h2>${botRisk(d)}</section></div>
   <section class="panel mt"><h2 class="mb">성과 지표</h2>${botPerf(d)}</section>
   <section class="panel mt"><h2 class="mb">거래 기록</h2>${botTrades(d)}</section>
   <section class="panel mt"><div class="between mb"><h2>일일 보고서</h2>${d.reports.length?selectBox('repSel',[['','날짜 선택'],...d.reports.map(v=>[v,v])],repDay):''}</div><pre id="repText" class="report">${d.reports.length?'날짜를 고르면 보고서가 여기에 나옵니다. (매일 09시 KST)':'아직 보고서가 없습니다.'}</pre></section>
   <section class="panel mt"><div class="between"><h2>가상 필터 검토</h2>${button('toShadow','전략 검증으로 이동 →')}</div>
   <p class="hint mt">최근 판단은 체결이나 목표 포지션과 다릅니다. A~E 비교를 위해 데이터 관리에서 별도의 time_utc,side 파일을 먼저 불러오세요. 비교 결과와 X 게시물은 거래 봇으로 전송하지 않습니다.</p></section>`;
  if($('botRisk')){
   $('botRisk').disabled=!d.riskOK||(!isFile&&d.stale);
   $('botRisk').onclick=()=>{
    if(!d.riskOK||(!isFile&&d.stale))return;
    const exposure=new Map(syms().map(k=>[k,0]));
    for(let a of p){const k=a.symbol.slice(0,-4);exposure.set(k,exposure.get(k)+(a.side==='SHORT'?-a.notional:a.notional))}
    positions=exposure;riskCapital=s.equity;asOf=day(Math.min(...['BTC',...p.map(v=>v.symbol.slice(0,-4))].map(k=>book.get(k).at(-1).t)));go(2);notice('가상 포지션을 복사했습니다. 추정 기준일 '+asOf+' UTC')
   };
  }
  if($('repSel')){$('repSel').onchange=e=>{repDay=e.target.value;loadReport()};if(repDay)loadReport()}
  $('toShadow').onclick=()=>go(1)
 }
 async function loadReport(){
  const el=$('repText');if(!el||!repDay)return;
  if(!connectedBot){el.textContent='파일 분석 모드에서는 보고서를 열 수 없습니다.';return}
  if(repCache.has(repDay)){el.textContent=repCache.get(repDay);return}
  el.textContent='불러오는 중…';
  try{const r=await fetch('/api/report?day='+encodeURIComponent(repDay),{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const t=await r.text();repCache.set(repDay,t);if($('repText'))$('repText').textContent=t}
  catch{if($('repText'))$('repText').textContent='보고서를 불러오지 못했습니다.'}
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
  if(!lastBotFile&&window.QD_DEMO?.bot){const b=structuredClone(window.QD_DEMO.bot);b.now=new Date().toISOString();b.status.time=b.now;lastBotFile=normalizeBot(b);lastBotFile.demo=true}
  if(lastBotFile)show(lastBotFile);
  else $('botSummary').innerHTML=`<section class="panel qdBrief"><h2>봇 기록을 연결하기 전입니다</h2><p>이 검토판은 운영 계정에 접근하지 않습니다. Claude용 통합 파일을 기존 인증 대시보드에 적용하면 /api/all에서 상태를 읽습니다. 이곳에서는 비밀값과 계좌 식별자를 제거한 JSON 파일로 확인할 수 있습니다.</p></section><div class="stats mt">${stat('연결 대상','Trading-','기존 대시보드')}${stat('운영 모드','—','서버 기록 대기')}${stat('보유 포지션','—','기록 제공 전')}${stat('주문 권한','없음','읽기 전용','pos')}</div>`
 }
 stopDesk=()=>{deskEpoch++;clearInterval(interval);ctrl?.abort()}
}
