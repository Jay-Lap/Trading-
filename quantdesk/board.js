'use strict';
let stopBoard=()=>{},boardMode=0;
const monitor={watch:new Set(['SOL','BTC','ETH']),alerts:new Map(),sort:'q',desc:true,page:0,query:'',scope:0,min:0,rank:0,limit:12};
let compareSymbols=['BTC','ETH','SOL'],compareDays=30,compareDate='',compareRelative=0;
function board(){
 $('toolbar').innerHTML=`<div class="flex"><h1>마켓 보드</h1>${segments('boardMode',['코인 전체','기간 비교','주식'],boardMode)}</div><div id="boardTools" class="tools"></div>`;
 setSeg('boardMode',i=>{boardMode=i;render()});
 if(boardMode===2)stockBoard();else if(boardMode)relativePage();else screener()
}
// Stock board: watchlist + major U.S./Korean names in one table, refreshed every 15 s. Tap a row for the stock page.
const STOCK_US=['SPY','QQQ','VOO','DIA','IWM','AAPL','MSFT','NVDA','AMZN','GOOGL','META','TSLA','AVGO','BRK-B','JPM','NFLX','AMD','PLTR','COIN','MSTR'];
const STOCK_KR=['005930.KS','000660.KS','373220.KS','207940.KS','005380.KS','000270.KS','035420.KS','035720.KS','068270.KS','105560.KS','012450.KS','247540.KQ'];
let stockBoardScope=0;
function stockBoard(){
 let active=true,timer=0,rows=new Map(),at=0,ctrl=null,sort={k:'',desc:true};
 const lists=()=>[[...stockState.pins],STOCK_US,STOCK_KR][stockBoardScope].filter(k=>securityMap.has(k));
 const spec=k=>isKR(k)?k:k+(securityMap.get(k)?.[3]==='ETF'?':e':':s');
 const name=k=>{const r=securityMap.get(k);return isKR(k)?r[1]:k};
 const sub=k=>{const r=securityMap.get(k);return isKR(k)?k.slice(0,6)+' · '+r[2]:String(r[1]).replace(/ - .*$| Common Stock.*$/,'').slice(0,34)};
 $('boardTools').innerHTML=`<small id="clockBoard">${onlineDesk?'시세 조회 중':'서버 실행 시에만 시세를 받습니다'}</small>${button('reloadStocks','새로고침')}`;
 $('view').innerHTML=`<section class="panel"><div class="between mb"><div class="flex"><h2>주식 보드</h2><span class="tag" id="stockBoardCount"></span></div>${segments('sbScope',['★ 관심','미국 대표','한국 대표'],stockBoardScope)}</div>
 <div id="stockBoardTable"></div>
 <p class="hint mt">미국: Nasdaq 실시간 · 프리마켓·애프터마켓 시간에는 그 가격과 전일 종가 대비 등락률. 한국: 네이버 · 정규장 가격과 NXT 시간외 가격을 따로 표시. 종목을 누르면 주식 화면으로 이동합니다. ★ 관심 종목은 주식 화면에서 별을 눌러 추가합니다.</p></section>`;
 setSeg('sbScope',i=>{stockBoardScope=i;stockBoard()});
 const money=(v,c)=>v==null?'—':c==='KRW'?fmt(v,0)+'원':'$'+fmt(v,2);
 const chg=v=>v==null?'—':`<span class="${v>0?'pos':v<0?'neg':''}">${pct(v/100,2)}</span>`;
 function draw(){
  const keys=lists();
  $('stockBoardCount').textContent=keys.length+'개';
  if(!keys.length){$('stockBoardTable').innerHTML='<p class="hint">관심 종목이 없습니다. 주식 화면에서 종목 옆 별을 눌러 추가하세요.</p>';return}
  let list=keys.map(k=>({k,r:rows.get(k)}));
  if(sort.k)list.sort((a,b)=>{const x=a.r?.[sort.k],y=b.r?.[sort.k];if(x==null||y==null)return (x==null)-(y==null);return (x-y)*(sort.desc?-1:1)});
  const head=['종목',`<button class="plain" data-sort="price">가격</button>`,`<button class="plain" data-sort="ch">등락률${sort.k==='ch'?(sort.desc?' ↓':' ↑'):''}</button>`,'시간외','상태'];
  $('stockBoardTable').innerHTML=`<div class="scroll">${table(head,list.map(({k,r})=>`<tr class="click" data-stock="${esc(k)}">`+[
   `<b>${esc(name(k))}</b><small class="sbSub">${esc(sub(k))}</small>`,money(r?.price,r?.cur),chg(r?.ch),
   r?.ext?`${money(r.ext.price,r.cur)} ${chg(r.ext.ch)}<small class="sbSub">${esc(r.ext.label)}</small>`:'—',
   r?`<span class="tag">${esc(r.status)}</span>`:'<small>불러오는 중</small>'].map(c=>`<td>${c}</td>`).join('')+'</tr>').join(''))}</div>`;
  document.querySelectorAll('[data-stock]').forEach(t=>t.onclick=()=>{stockState.symbol=t.dataset.stock;go(8)});
  document.querySelectorAll('[data-sort]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.sort;sort.desc=sort.k===k?!sort.desc:true;sort.k=k;draw()});
 }
 async function load(){
  if(!active||!onlineDesk)return;
  const keys=lists();if(!keys.length)return;
  ctrl?.abort();ctrl=new AbortController();
  try{
   const r=await fetch('/market/board/'+keys.slice(0,40).map(spec).join(','),{credentials:'same-origin',cache:'no-store',signal:ctrl.signal});
   if(!r.ok)throw Error();
   const d=await r.json();if(!active)return;
   for(const x of d.rows||[])rows.set(x.k,x);at=d.at||Date.now();
   $('clockBoard').textContent=when(at)+' KST 조회 · 15초마다';draw()
  }catch(e){if(active&&e.name!=='AbortError')$('clockBoard').textContent='조회 실패 · 다시 시도 중'}
 }
 $('reloadStocks').onclick=load;
 draw();load();timer=setInterval(()=>{if(!document.hidden)load()},15000);
 stopBoard=()=>{active=false;clearInterval(timer);ctrl?.abort()}
}
function quoteOpen(s){
 if(book.has(s)){symbol=s;if(cfg.mode==='custom'&&!custom.has(s))cfg.mode='mom'}
 coinMarket=0;liveSymbol=s;showLive=true;go(0)
}
function screener(){
 const m=monitor;let data=[],contracts=null,active=true,busy=false,next=0,stamp=0,ctrl;
 $('boardTools').innerHTML=`<small id="clockBoard">공개 시세 조회 중</small>${button('reloadBoard','새로고침')}${button('saveBoard',icon(4)+'목록 CSV')}`;
 $('view').innerHTML=`<div class="notice failure mb" id="boardWarning" hidden></div>
 <div id="breadth" class="stats"></div>
 <section class="panel mt mapPanel"><div class="between mb"><div class="flex"><h2>거래대금 상위 종목</h2><span class="tag">24H · 등락률</span></div><small>색이 진할수록 큰 변동 · 종목을 눌러 시세 열기</small></div>
 <div id="tiles" class="tiles">바이낸스 USDT 무기한 선물 데이터를 불러오는 중입니다.</div></section>
 <div class="grid mt boardLayout">
 <section class="panel"><div class="between"><div class="flex"><h2>선물 스크리너</h2><small id="resultCount"></small></div>${segments('scope',['전체','상승','하락','★ 관심'],m.scope)}</div>
 <div class="screenerTools"><input id="find" placeholder="종목 검색   /" aria-label="종목 검색" maxlength="24" autocomplete="off">
 ${selectBox('volumeMin',[[0,'거래대금 전체'],[1e7,'1천만 USDT 이상'],[1e8,'1억 USDT 이상'],[1e9,'10억 USDT 이상']],m.min)}
 ${selectBox('fundFilter',[[0,'펀딩 전체'],[1,'양수 펀딩'],[2,'음수 펀딩'],[3,'절댓값 0.05% 이상']],m.rank)}
 ${button('clearBoard','초기화','link')}</div>
 <div id="screenTable"></div><div class="between mt"><small>24시간 진폭은 고가 ÷ 저가 − 1</small><div class="flex">${button('prevList','이전')}<small id="pageBoard"></small>${button('nextList','다음')}</div></div></section>
 <div class="sideStack"><section class="panel"><div class="between"><h2>관심 종목</h2><span id="watchCount" class="tag"></span></div>
 <div id="watchList"></div><p class="hint mt">목록의 별표로 추가 · 해제합니다. 새로고침하면 초기화됩니다.</p></section>
 <section class="panel"><h2>가격 알림</h2><p class="sub">보드가 열려 있을 때만 1분 단위로 확인</p>
 <form id="alertForm" class="mt"><div class="flex"><select id="alertAsset" aria-label="알림 종목"></select>${selectBox('alertOp',[['up','이상'],['down','이하']],'up')}</div><div class="flex mt"><input id="alertPrice" type="number" min="0.0000000001" step="any" placeholder="가격 USDT" aria-label="알림 가격" required><button class="primary">등록</button></div></form>
 <div id="alertList" class="mt"></div></section></div>
 </div><p class="hint liveDesc">바이낸스 거래 중인 USDT 코인 무기한 계약 중 영문·숫자 기호의 최신 유효 표본입니다. 등락률과 거래대금은 최근 24시간 기준입니다. 펀딩은 종목별 정산 주기가 다를 수 있는 거래소 표시율이며, 조회가 늦으면 빈칸으로 표시합니다.</p>`;
 $('find').value=m.query;
 const valid=()=>fresh(stamp,120);
 const showMsg=msg=>{$('boardWarning').hidden=!msg;$('boardWarning').textContent=msg};
 function expire(){
  const kept=data.filter(x=>fresh(x.t,120));
  let changed=kept.length!==data.length;
  data=kept;
  for(const x of data)if(x.mt&&!fresh(x.mt,120)){
   x.mt=x.f=x.basis=null;changed=true
  }
  if(changed)draw()
 }
 function filtered(){
  if(!valid())return [];
  let q=m.query.toUpperCase().trim().replace(/USDT$/,'');
  let list=data.filter(x=>x.s.includes(q)&&x.q>=m.min&&[true,x.ch>0,x.ch<0,m.watch.has(x.s)][m.scope]&&[true,x.f>0,x.f<0,x.f!=null&&Math.abs(x.f)>=.0005][m.rank]);
  list.sort((a,b)=>{
   let x=a[m.sort],y=b[m.sort];
   if(x==null||y==null)return (x==null)-(y==null);
   let cmp=typeof x==='number'?x-y:x.localeCompare(y);
   return cmp*(m.desc?-1:1)||a.s.localeCompare(b.s)
  });
  return list
 }
 function link(s){return `<button data-quote="${s}" class="plain">${s}</button>`}
 const money=v=>v>=10?fmt(v):v>=.1?fmt(v,4):v.toFixed(9).replace(/0+$/,'').replace(/\.$/,'');
 function drawTable(){
  const arr=filtered(),last=Math.max(0,Math.ceil(arr.length/m.limit)-1);
  m.page=Math.max(0,Math.min(m.page,last));
  $('resultCount').textContent=fmt(arr.length,0)+'개';
  const columns=[['s','종목'],['c','가격'],['ch','등락률'],['q','거래대금'],['range','진폭'],['f','펀딩률'],['basis','지수 괴리']];
  const rows=arr.slice(m.page*m.limit,(m.page+1)*m.limit).map(x=>tr([
   `<button class="star ${m.watch.has(x.s)?'lit':''}" data-star="${x.s}" aria-label="${x.s} 관심 종목">${m.watch.has(x.s)?'★':'☆'}</button>${link(x.s)}`,
   money(x.c),`<b class="${paint(x.ch)}">${pct(x.ch)}</b>`,compact(x.q),pct(x.range,1,false),`<span class="${paint(x.f)}">${pct(x.f,4)}</span>`,pct(x.basis,3)
  ])).join('');
  $('screenTable').innerHTML=table(columns.map(([k,label])=>`<button data-sort="${k}" class="colSort ${m.sort===k?'green':''}">${label}${m.sort===k?(m.desc?' ↓':' ↑'):''}</button>`),rows||'<tr><td colspan="7" class="hint">표시할 데이터가 없습니다.</td></tr>');
  $('pageBoard').textContent=`${m.page+1} / ${last+1}`;$('prevList').disabled=m.page===0;$('nextList').disabled=m.page>=last;
  $('saveBoard').disabled=!arr.length
 }
 function drawWatch(){
  $('watchCount').textContent=m.watch.size+'개';
  const rows=[...m.watch].map(s=>{let x=data.find(z=>z.s===s);
   return `<div class="minirow"><div class="flex">${badge(s)}${link(s)}</div><div class="right">${x&&valid()?`${money(x.c)} <span class="${paint(x.ch)}">${pct(x.ch)}</span>`:'—'}</div></div>`
  });
  $('watchList').innerHTML=rows.join('')||'<p class="sub">왼쪽 별표를 선택하세요.</p>';
  let asset=$('alertAsset').value;
  let options=[...new Set([...m.watch,...m.alerts.keys()])];
  $('alertAsset').innerHTML=options.map(s=>`<option>${s}</option>`).join('');if(options.includes(asset))$('alertAsset').value=asset;
  $('alertForm').querySelector('button').disabled=!options.length;
  const cards=[];
  for(let [s,z] of m.alerts){
   let x=data.find(a=>a.s===s),hit=valid()&&x&&(z.op==='up'?x.c>=z.price:x.c<=z.price);
   if(hit&&!z.at){z.at=x.t;notice(`${s} 가격 조건 충족 · ${money(x.c)} USDT`)}
   cards.push(`<div class="minirow"><div><b>${s} ${z.op==='up'?'≥':'≤'} ${money(z.price)}</b><div class="sub ${z.at?'gold':''}">${z.at?'충족 · '+iso(z.at).slice(5,19).replace('T',' ')+' UTC':'대기 중'}</div></div><button data-drop="${s}" class="link">삭제</button></div>`)
  }
  $('alertList').innerHTML=cards.join('')||'<span class="hint">관심 종목별 1개 · 화면 내 알림</span>'
 }
 function draw(){
  const arr=valid()?data:[];
  if(arr.length){
   let up=arr.filter(x=>x.ch>0).length,down=arr.filter(x=>x.ch<0).length,fs=arr.filter(x=>x.f!=null);
   let change=avg(arr.map(x=>x.ch));
   $('breadth').innerHTML=`<section class="panel breadthBox"><div class="between"><small>상승 ${up}</small><small>하락 ${down}</small></div><div class="breadth"><b style="width:${100*up/arr.length}%"></b><i style="width:${100*down/arr.length}%"></i></div><small>${arr.length}개 계약 · 보합 ${arr.length-up-down}</small></section>`+
    stat('동일가중 평균 등락',pct(change),'최근 24시간',paint(change))+stat('거래대금 합계',compact(sum(arr.map(x=>x.q))),'USDT · 24h')+stat('양수 펀딩 비중',fs.length?pct(fs.filter(x=>x.f>0).length/fs.length,1,false):'—',`${fs.length}개 유효 계약`);
   $('tiles').innerHTML=arr.slice(0,12).map(x=>`<button data-quote="${x.s}" class="tile" style="background:rgba(${x.ch>=0?'23,171,136':'207,69,90'},${.13+.58*Math.min(1,Math.abs(x.ch)/.10)})"><b>${x.s}</b><strong>${pct(x.ch)}</strong></button>`).join('')
  }else{
   $('breadth').innerHTML='';$('tiles').textContent=busy?'실시간 화면을 준비하고 있습니다.':'시세 대기 중 · 기간 비교는 인터넷 없이 이용할 수 있습니다.'
  }
  drawTable();drawWatch()
 }
 function resetPage(){m.page=0;drawTable()}
 setSeg('scope',i=>{m.scope=i;[...$('scope').children].forEach((b,j)=>b.classList.toggle('on',i===j));resetPage()});
 $('find').oninput=e=>{m.query=e.target.value;resetPage()};
 $('volumeMin').onchange=e=>{m.min=+e.target.value;resetPage()};
 $('fundFilter').onchange=e=>{m.rank=+e.target.value;resetPage()};
 $('prevList').onclick=()=>{m.page--;drawTable()};$('nextList').onclick=()=>{m.page++;drawTable()};
 $('clearBoard').onclick=()=>{m.query='';m.min=m.rank=0;m.sort='q';m.desc=true;$('volumeMin').value=$('fundFilter').value='0';$('find').value='';$('scope').children[0].click()};
 $('view').onclick=e=>{
  let target=e.target.closest('button');if(!target)return;
  let {quote,star,drop,sort}=target.dataset;
  if(quote)quoteOpen(quote);
  if(star){if(m.watch.has(star))m.watch.delete(star);else m.watch.add(star);drawTable();drawWatch()}
  if(drop){m.alerts.delete(drop);drawWatch()}
  if(sort){m.desc=m.sort===sort?!m.desc:sort!=='s';m.sort=sort;resetPage()}
 };
 $('alertForm').onsubmit=e=>{e.preventDefault();if(!$('alertAsset').value)return;m.alerts.set($('alertAsset').value,{price:read('alertPrice'),op:$('alertOp').value});drawWatch()};
 $('saveBoard').onclick=()=>{
  const arr=filtered();if(!arr.length)return notice('새 시세를 확인한 후 저장하세요.');
  save('market_'+day(stamp)+'.csv',['symbol,ticker_utc,price,change_24h,quote_volume,range_24h,mark_time_utc,funding_rate,mark_index_basis',...arr.map(x=>[x.s+'USDT',iso(x.t),x.c,x.ch,x.q,x.range,x.mt?iso(x.mt):'',x.f,x.basis].join(','))].join('\n'))
 };
 let failures=0,partial=false,reason='';
 const pinned=['BTCUSDT','SOLUSDT','ETHUSDT'];
 async function refresh(){
  if(busy||!active||waitLimit())return;
  busy=true;$('reloadBoard').disabled=true;ctrl=new AbortController();
  const watchdog=setTimeout(()=>ctrl.abort(),12500);
  const json=path=>publicData('/fapi/v1/'+path,ctrl.signal);
  try{
   const [infoRes,tickerRes,markRes]=await Promise.allSettled([contracts?null:json('exchangeInfo'),json('ticker/24hr'),json('premiumIndex'),syncClock()]);
   if(!active)return;
   const info=infoRes.value;
   if(Array.isArray(info?.symbols)){
    const names=info.symbols.filter(x=>x.contractType==='PERPETUAL'&&x.status==='TRADING'&&x.quoteAsset==='USDT'&&x.underlyingType==='COIN'&&/^[A-Z0-9]{2,18}USDT$/.test(x.symbol)).map(x=>x.symbol);
    if(names.length)contracts=new Set(names)
   }
   const eligible=contracts||new Set(pinned);
   const marks=Array.isArray(markRes.value)?markRes.value:[];
   const byKey=new Map(marks.map(x=>[x.symbol,x]));
   function makeRows(tickers){
    const rows=[];
    for(let x of tickers){
     if(!eligible.has(x.symbol)||!fresh(+x.closeTime,120)||!(+x.lowPrice>0&&+x.highPrice>=+x.lowPrice&&+x.lastPrice>0&&+x.quoteVolume>0&&Number.isFinite(+x.priceChangePercent)))continue;
     let mark=byKey.get(x.symbol),ready=mark&&fresh(+mark.time,120)&&+mark.indexPrice>0&&+mark.markPrice>0;
     rows.push({s:x.symbol.slice(0,-4),c:+x.lastPrice,ch:+x.priceChangePercent/100,q:+x.quoteVolume,range:+x.highPrice/+x.lowPrice-1,t:+x.closeTime,
      f:ready&&mark.lastFundingRate!==''&&mark.lastFundingRate!=null&&Number.isFinite(+mark.lastFundingRate)?+mark.lastFundingRate:null,
      basis:ready?+mark.markPrice/+mark.indexPrice-1:null,mt:ready?+mark.time:null})
    }
    return rows
   }
   const combined=Array.isArray(tickerRes.value)?tickerRes.value:[];
   let rows=makeRows(combined);
   partial=!contracts||!rows.length;
   if(!rows.length&&!waitLimit()&&!ctrl.signal.aborted&&navigator.onLine&&![403,451].includes(tickerRes.reason?.status)){
    const one=await Promise.allSettled(pinned.map(s=>json('ticker/24hr?symbol='+s)));
    if(!active)return;
    rows=makeRows(one.filter(x=>x.status==='fulfilled').map(x=>x.value))
   }
   if(!rows.length)throw tickerRes.reason||Error(combined.length?'stale':'empty');
   data=rows.sort((a,b)=>b.q-a.q);stamp=Math.max(...data.map(x=>x.t));
   failures=0;reason='';
   showMsg([partial?'전체 목록 조회가 불완전해 확인된 주요 계약만 표시합니다. 모든 통계는 표시 종목 기준입니다.':'',!rows.some(x=>x.mt)?'펀딩·표시가격 수신 대기 중입니다.':''].filter(Boolean).join(' '))
  }catch(e){
   if(!active)return;
   failures++;reason=networkReason(e);
   showMsg(reason+' · '+(valid()?'마지막 조회값을 표시합니다.':'자동 재시도 중입니다. 코인 탭의 개별 시세 연결도 이용할 수 있습니다.'))
  }finally{
   clearTimeout(watchdog);busy=false;next=feedTimer()+Math.max(waitLimit()*1000,failures?Math.min(60000,5000*2**Math.min(4,failures-1)):partial?30000:60000);
   if(active){draw();status()}
  }
 }
 function status(){
  if(!active)return;
  if(stamp&&!valid()){stamp=0;draw();showMsg((reason||'시세가 2분 이상 지연됐습니다.')+' 오래된 가격을 숨겼습니다.')}
  if(valid())expire();
  if(!busy&&feedTimer()>=next)refresh();
  $('reloadBoard').disabled=busy||!!waitLimit();
  $('status').className='status '+(valid()&&!partial&&!reason?'ok':'wait');
  $('status').innerHTML='<i></i>'+(waitLimit()?'요청 제한':valid()?(reason?'재연결 중':partial?'주요 종목':'1분 조회'):busy?'연결 중':!navigator.onLine?'오프라인':reason.includes('오래')?'시세 지연':'연결 실패');
  $('clockBoard').textContent=(valid()?liveClock(stamp)+' UTC · ':'')+(busy?'조회 중':Math.max(waitLimit(),Math.ceil((next-feedTimer())/1000))+'초 후 갱신');
  $('clockBoard').title=clockLabel()
 }
 const leave=resumeFeed(()=>{next=0;syncClock(true);status()});
 function focus(e){if(e.key==='/'&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)&&!$('manual').open){e.preventDefault();$('find').focus()}}
 document.addEventListener('keydown',focus);
 $('reloadBoard').onclick=refresh;
 const timer=setInterval(status,1000);
 stopBoard=()=>{active=false;leave();ctrl?.abort();clearInterval(timer);document.removeEventListener('keydown',focus);$('view').onclick=null;stopBoard=()=>{}};
 status();draw()
}
function relativePage(){
 const keys=[...new Set([...core,...refs.keys,...syms()])],end=day(Math.min(refs.last,...core.map(s=>book.get(s).at(-1).t)));
 if(!compareDate||compareDate>end)compareDate=end;
 $('boardTools').innerHTML=`<small>기준일 UTC</small><input type="date" id="compareDate" aria-label="성과 비교 기준일" max="${end}" value="${compareDate}">${button('saveCompare',icon(4)+'비교 CSV')}`;
 $('view').innerHTML=`<section class="panel"><div class="between mb"><div class="flex"><h2>누적 가격 성과</h2><span class="tag">과거 종가 · 4H</span></div><div class="flex">${segments('relMode',['수익률','BTC 대비'],compareRelative)}${segments('relDays',['7일','30일','90일','1년'],[7,30,90,365].indexOf(compareDays))}</div></div>
 <div class="flex" id="compareList"></div><div id="relChart"></div></section><section id="relTable" class="panel mt"></section>`;
 function run(){
  chartDraw=null;
  $('compareList').innerHTML=keys.map(s=>`<button class="coinToggle ${compareSymbols.includes(s)?'chosen':''}" data-key="${s}">${s}</button>`).join('');
  $('saveCompare').disabled=true;
  let end=Date.parse(compareDate)+DAY-H,n=compareDays*6,first=end-n*H;
  let dates=Array.from({length:n+1},(_,i)=>({t:first+i*H,v:1}));
  function values(s){
   if(book.has(s)){
    const data=book.get(s),start=(first-data[0].t)/H;
    if(start<0||start+n>=data.length)return [];
    return data.slice(start,start+n+1).map(p=>p.c)
   }
   let k=refs.keys.indexOf(s)+1;
   return dates.map(p=>refs.at(p.t)?.[k])
  }
  const prices=new Map([...new Set(['BTC',...compareSymbols])].map(s=>[s,values(s)]));
  let gaps=[...prices].filter(([s,arr])=>arr.length!==n+1||!arr.every(v=>v>0)).map(([s])=>s);
  if(gaps.length){
   $('relChart').innerHTML='<div class="notice failure mt">'+gaps.join(', ')+' 자료가 부족합니다. 기간이나 기준일을 변경하세요.</div>';
   $('relTable').innerHTML='같은 시각의 종가만 비교합니다.';return
  }
  const base=prices.get('BTC'),benchmark=base.map(x=>x/base[0]-1);
  const series=compareSymbols.map((s,i)=>{
   let c=prices.get(s),r=c.map(v=>v/c[0]-1),v=r.map((v,j)=>v-(compareRelative?benchmark[j]:0));
   let ret=c.slice(1).map((p,j)=>Math.log(p/c[j]));
   let peak=c[0],dd=0;for(let p of c){peak=Math.max(peak,p);dd=Math.min(dd,p/peak-1)}
   return {name:s,color:colors[i],v,r:r.at(-1),vol:sd(ret)*Math.sqrt(6),dd}
  });
  $('relChart').innerHTML=legend(series)+chartBox()+`<p class="hint mt">기준 종가 시각 ${day(first+H)} 00:00 UTC · ${compareDays}일 · ${compareRelative?'각 누적 수익률에서 BTC 누적 수익률을 차감한 차이입니다. 차트 1%는 1%p 차이를 뜻합니다.':'각 종목의 시작 종가를 0%에 맞췄습니다.'} 최대 5종목을 선택할 수 있습니다.</p>`;
  plot(dates.map(p=>({...p,t:p.t+H})),series,false,false,true);
  $('relTable').innerHTML='<h2 class="mb">기간별 위험과 성과</h2>'+table(['종목','누적 수익률','BTC 대비','일 변동성','최대 낙폭'],series.map(x=>tr([`<i class="pill" style="background:${x.color}"></i>${x.name}`,`<span class="${paint(x.r)}">${pct(x.r)}</span>`,fmt(100*(x.r-benchmark.at(-1)))+'%p',pct(x.vol,2,false),pct(x.dd)])).join(''))+'<p class="hint mt">가격만 비교합니다. 펀딩·수수료·레버리지는 제외했습니다. 일 변동성은 4시간 로그수익률의 표준편차 × √6입니다.</p>';
  $('saveCompare').disabled=false;
  $('saveCompare').onclick=()=>save('compare_'+compareDate+'.csv',[['close_time_utc',...series.map(x=>x.name+(compareRelative?'_minus_BTC':'_return'))],...dates.map((p,i)=>[iso(p.t+H),...series.map(x=>x.v[i])])].map(r=>r.join(',')).join('\n'))
 }
 $('compareDate').onchange=e=>{if(e.target.value&&e.target.checkValidity()){compareDate=e.target.value;run()}else {e.target.reportValidity();e.target.value=compareDate}};
 setSeg('relMode',i=>{compareRelative=i;relativePage()});
 setSeg('relDays',i=>{compareDays=[7,30,90,365][i];relativePage()});
 $('compareList').onclick=e=>{const s=e.target.dataset.key;if(!s)return;
  if(compareSymbols.includes(s)){if(compareSymbols.length<2)return notice('한 종목 이상 선택하세요.');compareSymbols=compareSymbols.filter(x=>x!==s)}
  else {if(compareSymbols.length>=5)return notice('최대 5개까지 비교할 수 있습니다.');compareSymbols.push(s)}
  run()
 };
 run()
}
