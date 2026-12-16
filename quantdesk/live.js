'use strict';
let coinMarket=0,showLive=true,liveSymbol='SOL',liveRange=180,liveStyle=0,stopLive=()=>{},liveInterval='4h';
const liveClock=t=>new Date(t).toISOString().slice(11,19);
const intervals={'1m':'1분','3m':'3분','5m':'5분','15m':'15분','30m':'30분','1h':'1시간','2h':'2시간','4h':'4시간','6h':'6시간','8h':'8시간','12h':'12시간','1d':'1일','3d':'3일','1w':'1주','1M':'1개월'};
const quickIntervals=['1m','3m','5m','15m','1h','4h','1d','1w'];
const tfName=()=>intervals[liveInterval]+'봉';
const openBar=(p,t)=>p&&p.t<=t&&t<=p.end;
const coinMenus=()=>segments('coinMarket',['무기한 선물','현물','만기 선물','옵션'],coinMarket);
const bindCoin=()=>setSeg('coinMarket',i=>{coinMarket=i;render()});
// Every Binance USDT perpetual coin, by 24h volume, for the coin finder. Cached for a minute.
let coinCache=null;
async function allCoins(){
 if(coinCache&&Date.now()-coinCache.at<60000)return coinCache.list;
 const [info,t]=await Promise.all([publicData('/fapi/v1/exchangeInfo'),publicData('/fapi/v1/ticker/24hr')]);
 const ok=new Set(info.symbols.filter(x=>x.contractType==='PERPETUAL'&&x.status==='TRADING'&&x.quoteAsset==='USDT'&&x.underlyingType==='COIN'&&/^[A-Z0-9]{2,18}USDT$/.test(x.symbol)).map(x=>x.symbol));
 const list=t.filter(x=>ok.has(x.symbol)).map(x=>({s:x.symbol.slice(0,-4),ch:+x.priceChangePercent,q:+x.quoteVolume,p:+x.lastPrice})).sort((a,b)=>b.q-a.q);
 coinCache={at:Date.now(),list};return list
}
function coinFinder(input,pick){
 const box=document.createElement('div');box.className='coinDrop';box.hidden=true;input.parentElement.style.position='relative';input.parentElement.appendChild(box);
 let list=null,loading=false;
 const show=async()=>{
  if(!list&&!loading){loading=true;box.hidden=false;box.innerHTML='<small>전체 코인 목록 불러오는 중…</small>';try{list=await allCoins()}catch{box.innerHTML='<small>목록을 불러오지 못했습니다. 기호를 직접 입력하세요.</small>';loading=false;return}loading=false}
  if(!list)return;
  const q=input.value.trim().toUpperCase().replace(/USDT$/,'');
  const hits=(q?list.filter(c=>c.s.includes(q)).sort((a,b)=>(b.s.startsWith(q))-(a.s.startsWith(q))||b.q-a.q):list).slice(0,40);
  box.hidden=false;
  box.innerHTML=`<small class="cdHead">바이낸스 USDT 무기한 ${list.length}개 · 거래대금 순${q?' · "'+esc(q)+'" 검색':''}</small>`+(hits.map(c=>`<button type="button" data-coin="${c.s}"><b>${c.s}</b><span class="${c.ch>0?'pos':c.ch<0?'neg':''}">${pct(c.ch/100,2)}</span><small>${compact(c.q)}</small></button>`).join('')||'<small>일치하는 코인이 없습니다.</small>')
 };
 input.addEventListener('focus',show);input.addEventListener('input',show);
 box.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-coin]');if(b){e.preventDefault();box.hidden=true;input.value='';pick(b.dataset.coin)}});
 input.addEventListener('blur',()=>setTimeout(()=>box.hidden=true,150));
 input.addEventListener('keydown',e=>{if(e.key==='Escape'){box.hidden=true;input.blur()}})
}
function startLive(){
 if(coinMarket>=2)return coinProducts();
 const spot=coinMarket===1,marketName=spot?'현물':'무기한 선물';
 let other=null;
 const base=liveSymbol,pair=base+'USDT',keys=[...new Set(['SOL','BTC','ETH',base])],ranges=[60,180,360,540];
 const charts=new Map(),ticks=new Map(),metrics=new Map(),mini=new Map(),pending=new Map();
 let socket=null,active=true,attempt=0,reopen=0,connectedAt=0;
 let mark=null,lastBarTime=0,lastChartFetch=-Infinity,lastRest=-Infinity,lastMetrics=-Infinity,lastBarSeen=0;
 let error='',candleError='',repaint=true,streamLast=0,epoch=0,chartStart=feedTimer(),lastStreamBar=0,shortened=false;
 const initiated=feedTimer();
 const onSelect=s=>{
  if(book.has(s)){
   symbol=s;
   if(cfg.mode==='custom'&&!custom.has(s))cfg.mode='mom';
  }
  liveSymbol=s;render()
 };
 $('toolbar').innerHTML=`<div class="flex"><h1>코인</h1>${coinMenus()}${segments('marketMode',['실시간','과거 자료'],0)}</div>
 <div class="tools liveActions"><form id="liveAdd"><input id="livePair" placeholder="코인 찾기 · 전체" aria-label="코인 찾기" maxlength="22" autocomplete="off" required><button>열기</button></form>${button('retryLive','다시 연결')}${button('saveQuote',icon(4)+'시세 메모','primary')}</div>`;
 bindCoin();setSeg('marketMode',i=>{if(i){showLive=false;render()}});
 $('liveAdd').onsubmit=e=>{
  e.preventDefault();let s=$('livePair').value.trim().toUpperCase().replace(/USDT$/,'');
  if(!/^[A-Z0-9]{2,18}$/.test(s))return notice('예시처럼 종목 기호를 입력하세요. XRP 또는 XRPUSDT');
  onSelect(s)
 };
 coinFinder($('livePair'),s=>onSelect(s));
 $('retryLive').onclick=()=>render();
 $('view').innerHTML=`<div class="notice failure" id="liveNote" role="status"></div>
 <div class="tickers live-cards">${keys.map(s=>`<button data-live="${s}" class="ticker ${s===base?'chosen':''}"><div><div class="coin">${badge(s)}${s}<small>/ USDT</small></div><strong>—</strong><span class="delta"></span><small class="stamp">연결 중</small></div></button>`).join('')}</div>
 <div class="grid">
 <section class="panel">
 <div class="between"><div class="flex"><h2 id="lvTitle">${pair}</h2><span class="tag" id="tfTitle">${marketName} · ${tfName()}</span></div><div class="flex">${segments('lvKind',['캔들','라인'],liveStyle)}</div></div>
 <div class="tfBar"><div class="flex">${segments('tfQuick',quickIntervals,quickIntervals.indexOf(liveInterval))}<label class="tfAll">전체 간격${selectBox('lvInterval',Object.entries(intervals),liveInterval)}</label></div><div class="flex"><small>표시</small>${segments('lvRange',ranges.map(n=>n+'봉'),ranges.indexOf(liveRange))}</div></div>
 <div class="legend" id="lvStats">24시간 통계 수신 중</div>
 <div id="liveChart">${chartBox()}<div id="plotNotice">캔들을 불러오는 중입니다.</div></div>
 <div class="between">${legend([{name:'EMA 20',color:gold},{name:'EMA 60',color:purple}])}<small id="lvBar"></small></div>
 </section>
 <section class="panel"><div class="between"><h2>${spot?'현물 정보':'계약 정보'}</h2><span class="tag">${spot?'SPOT':'USDⓈ-M'}</span></div>
 <p class="sub" id="lvAsOf">표시가격 수신 대기</p><div id="lvFields"></div>
 <p class="hint liveDesc">${spot?'바이낸스 현물 시장 기준입니다.':'펀딩률은 정산 전 변할 수 있습니다.'} 괴리율은 10초 이내 시차의 무기한 체결가를 현물로 나눈 값에서 1을 뺍니다. 카드 가격은 최근 체결가이며, 변동률은 최근 24시간 기준입니다.</p></section>
 </div>
 <div ${spot?'hidden':''}><div class="between mt mb"><h2>파생 지표</h2><small>각 지표의 시각은 UTC 기준</small></div>
 <div class="stats" id="liveDetails"></div>
 <p class="hint liveDesc">카드의 작은 그래프는 접속 후 최근 60개 수신 표본입니다. 5분 통계는 1분마다 확인합니다. 차트와 테이커 비중은 선택한 봉 간격을 따릅니다. OI 변화율은 4시간 기준입니다. 이 화면의 값은 과거 자료·전략 검증·위험 분석에 저장되지 않습니다. ‘과거 자료’를 누르면 연결이 종료됩니다.</p></div>`;
 document.querySelectorAll('[data-live]').forEach(b=>b.onclick=()=>onSelect(b.dataset.live));
 setSeg('lvKind',i=>{liveStyle=i;setBtns('lvKind',i);repaint=true;paint()});
 setSeg('lvRange',i=>{liveRange=ranges[i];setBtns('lvRange',i);repaint=true;paint()});
 function setBtns(id,i){[...$(id).children].forEach((b,j)=>b.classList.toggle('on',j===i))}
 function setIntervalChoice(tf){
  if(!Object.hasOwn(intervals,tf)||tf===liveInterval)return;
  const old=liveInterval;liveInterval=tf;epoch++;
  pending.get('candles')?.abort();pending.delete('candles');
  lastBarSeen=lastBarTime=lastStreamBar=0;chartStart=feedTimer();
  charts.clear();candleError='';shortened=false;repaint=true;chartDraw=null;
  $('liveChart').innerHTML=chartBox()+'<div id="plotNotice"></div>';
  $('tfTitle').textContent=marketName+' · '+tfName();
  $('lvInterval').value=tf;setBtns('tfQuick',quickIntervals.indexOf(tf));
  if(socket?.readyState===1){
   try{
    socket.send(JSON.stringify({method:'UNSUBSCRIBE',params:[pair.toLowerCase()+'@kline_'+old],id:2*epoch}));
    socket.send(JSON.stringify({method:'SUBSCRIBE',params:[pair.toLowerCase()+'@kline_'+tf],id:2*epoch+1}))
   }catch{socket.close()}
  }else if(socket?.readyState===0){let oldSocket=socket;socket=null;oldSocket.close();openStream()}
  fetchChart();paint()
 }
 $('lvInterval').onchange=e=>setIntervalChoice(e.target.value);
 setSeg('tfQuick',i=>setIntervalChoice(quickIntervals[i]));
 function updateTick(o,ws){
  if(!o||typeof o.symbol!=='string'||!o.symbol.endsWith('USDT'))return;
  const s=o.symbol.slice(0,-4),t=+o.closeTime,c=+o.lastPrice,ch=+o.priceChangePercent/100,h=+o.highPrice,l=+o.lowPrice,q=+o.quoteVolume;
  if(!keys.includes(s)||!(t>0&&c>0&&h>=l&&l>0&&q>=0)||![c,ch,h,l,q,t].every(Number.isFinite)||t<=(ticks.get(s)?.t||0)||t>exchangeNow()+10000)return;
  ticks.set(s,{c,ch,h,l,q,t,ws,v:+o.volume});
  let vals=mini.get(s)||[];
  vals.push(c);mini.set(s,vals.slice(-60));
  if(s===base){if(ws)streamLast=t;if(fresh(t,20))error=''}
 }
 function updateMark(o){
  if(o?.symbol!==pair||+o.time<=(mark?.t||0)||+o.time>exchangeNow()+10000)return;
  const m={t:+o.time,price:+o.markPrice,index:+o.indexPrice,f:+o.lastFundingRate,next:+o.nextFundingTime};
  if(Object.values(m).every(Number.isFinite)&&m.price>0&&m.index>0&&m.next>0)mark=m
 }
 function candle(r){
  const [t,o,h,l,c,v,end]=r.slice(0,7).map(Number),q=+r[7],b=+r[9];
  if(![t,o,h,l,c,v,b,q,end].every(Number.isFinite)||t%60000||end<=t||t>exchangeNow()+10000||t<1e12||l<=0||l>Math.min(c,o)||h<Math.max(o,c)||v<0||b<0||b>v)return null;
  return {t,o,h,l,c,v,b,q,end}
 }
 function receive(e){
  if(!active)return;
  let d;try{d=JSON.parse(e.data).data}catch{return}
  if(!d)return;
  if(d.e==='24hrTicker')updateTick({symbol:d.s,closeTime:d.E,lastPrice:d.c,priceChangePercent:d.P,highPrice:d.h,lowPrice:d.l,quoteVolume:d.q,volume:d.v},true);
  if(d.s!==pair)return;
  if(d.e==='markPriceUpdate')updateMark({symbol:d.s,time:d.E,markPrice:d.p,indexPrice:d.i,lastFundingRate:d.r,nextFundingTime:d.T});
  if(d.e==='kline'&&d.k?.i===liveInterval&&+d.E>lastBarTime&&fresh(+d.E,60)){
   const k=d.k,p=candle([k.t,k.o,k.h,k.l,k.c,k.v,k.T,k.q,0,k.V]);
   if(!p||p.t<lastBarSeen)return;
   if(lastBarSeen&&p.t>lastBarSeen){
    if(charts.get(lastBarSeen)?.end+1!==p.t)charts.clear();
    lastChartFetch=-Infinity
   }
   lastStreamBar=+d.E;
   charts.set(p.t,p);lastBarTime=+d.E;lastBarSeen=p.t;repaint=true
  }
 }
 function openStream(){
  if(!active||socket||feedTimer()<reopen)return;
  let ws;
  let streams=keys.map(s=>s.toLowerCase()+'usdt@ticker').concat([pair.toLowerCase()+'@markPrice@1s',pair.toLowerCase()+'@kline_'+liveInterval]);
  if(spot)streams=streams.filter(s=>!s.includes('@markPrice'));
  try{ws=new WebSocket((spot?'wss://stream.binance.com/stream?streams=':'wss://fstream.binance.com/market/stream?streams=')+streams.join('/'))}
  catch{reopen=feedTimer()+30000;return}
  socket=ws;connectedAt=feedTimer();
  ws.onmessage=e=>{if(socket===ws)receive(e)};
  ws.onerror=()=>{if(ws.readyState<2)ws.close()};
  ws.onclose=()=>{if(socket===ws){socket=null;reopen=feedTimer()+Math.min(60000,1500*2**Math.min(6,attempt++))}}
 }
 async function get(id,path,done){
  if(!active||pending.has(id)||waitLimit())return;
  const ctrl=new AbortController();pending.set(id,ctrl);
  const timeout=setTimeout(()=>ctrl.abort(),10000);
  try{
   const obj=await publicData((spot&&id!=='other')?path.replace('/fapi/v1/','/api/v3/'):path,ctrl.signal);
   if(active&&pending.get(id)===ctrl)done(obj)
  }catch(e){
   if(!active||pending.get(id)!==ctrl)return;
   if(id==='tick'+base)error=networkReason(e);
   if(id==='candles')candleError=networkReason(e)
  }finally{clearTimeout(timeout);if(pending.get(id)===ctrl)pending.delete(id)}
 }
 function fetchChart(){
  if(pending.has('candles')||waitLimit())return;
  lastChartFetch=feedTimer();
  const seq=epoch,tf=liveInterval,started=exchangeNow();
  get('candles',`/fapi/v1/klines?symbol=${pair}&interval=${tf}&limit=600`,rows=>{
   if(seq!==epoch||!Array.isArray(rows)||!rows.length)return;
   const a=rows.map(candle);
   if(a.some(p=>!p)){candleError='잘못된 캔들 응답';return}
   // Some historical series have shifts or listing gaps. Never join across a discontinuity.
   let cutoff=0;
   for(let i=1;i<a.length;i++)if(a[i-1].end+1!==a[i].t)cutoff=i;
   shortened=cutoff>0;
   for(let p of a.slice(cutoff)){
    const old=charts.get(p.t);
    if(old&&p.t===lastBarSeen&&(lastStreamBar>=started||old.v>p.v))continue;
    charts.set(p.t,p)
   }
   const latest=a.at(-1);
   if(latest.t>=lastBarSeen&&openBar(latest,exchangeNow())&&charts.get(latest.t)===latest){
    lastBarSeen=latest.t;lastBarTime=exchangeNow()
   }
   if(latest.t>lastBarSeen)lastBarSeen=latest.t;
   const limit=Math.max(a[cutoff].t,lastBarSeen>latest.end+1?lastBarSeen:0);
   for(let t of charts.keys())if(t<limit)charts.delete(t);
   candleError='';repaint=true;paint()
  })
 }
 function fetchStats(){
  lastMetrics=feedTimer();
  for(let [id,key] of [['openInterestHist','sumOpenInterest'],['globalLongShortAccountRatio','longAccount'],['topLongShortPositionRatio','longShortRatio']]){
   get(id,`/futures/data/${id}?symbol=${pair}&period=5m&limit=49`,rows=>{
    if(!Array.isArray(rows))return;
    let a=rows.filter(o=>o.symbol===pair&&+o.timestamp>0&&+o.timestamp<=exchangeNow()+10000&&o[key]!=null&&Number.isFinite(+o[key])).sort((x,y)=>x.timestamp-y.timestamp);
    if(!a.length)return;
    let t=+a.at(-1).timestamp,v=+a.at(-1)[key],old=a.find(p=>+p.timestamp===t-H);
    if(v<=0||(key==='longAccount'&&v>1))return;
    metrics.set(key,{t,v,change:old&&+old[key]>0?v/+old[key]-1:null})
   })
  }
 }
 function paint(){
  if(!active)return;
  const now=exchangeNow(),q=ticks.get(base),ok=fresh(q?.t,20),m=fresh(mark?.t,20)?mark:null,delay=feedTimer()-initiated>10000;
  const status=$('status');
  $('saveQuote').disabled=!ok;
  const last=charts.get(lastBarSeen),current=openBar(last,now)&&fresh(lastBarTime,25);
  const fallback=!ok&&current&&fresh(lastStreamBar,20);
  status.title=clockLabel();
  status.className='status '+(ok?q.ws?'ok':'wait':fallback?'wait':delay?'bad':'wait');
  status.innerHTML='<i></i>'+(ok?q.ws?'실시간 · WS':'주기 조회 · REST':fallback?'캔들 수신 중':!navigator.onLine?'오프라인':waitLimit()?'요청 제한':delay?(q?'시세 지연':'연결 실패'):'연결 중');
  const note=$('liveNote');
  note.textContent=waitLimit()?networkReason():fallback?'24시간 통계 대기 중 · 선택 종목은 진행 중인 봉의 최근 체결가를 표시합니다.':!ok&&(delay||error)?(error||(q?'현재가 이벤트가 20초 이상 지연됐습니다.':'바이낸스에서 시세를 받지 못했습니다.'))+' 자동 재시도 중입니다. 과거 자료는 오프라인으로 볼 수 있습니다.':!book.has(base)?`${base}의 실시간 시세만 조회 중입니다. 전략 검증용 이력은 데이터 관리에서 추가하세요.`:'';
  note.style.display=note.textContent?'block':'none';
  for(let el of document.querySelectorAll('[data-live]')){
   const s=el.dataset.live,x=ticks.get(s),valid=fresh(x?.t,20),d=el.querySelector('.delta');
   if(s===base&&fallback){
    el.classList.remove('dim');el.querySelector('strong').textContent=price(last.c);d.textContent='';
    el.querySelector('.stamp').textContent=liveClock(lastStreamBar)+' UTC · 캔들';el.querySelector('.spark')?.remove();continue
   }
   el.classList.toggle('dim',!valid);
   el.querySelector('strong').textContent=valid?price(x.c):'—';
   d.textContent=valid?pct(x.ch):'';d.className='delta '+(valid?x.ch>0?"pos":x.ch<0?"neg":"muted":'muted');
   el.querySelector('.stamp').textContent=valid?`${liveClock(x.t)} UTC · ${x.ws?'WS':'REST'}`:x?`지연 · ${liveClock(x.t)} UTC`:delay?'수신 대기':'연결 중';
   el.querySelector('.spark')?.remove();
   const values=mini.get(s);if(valid&&values?.length>1)el.insertAdjacentHTML('beforeend',spark(values,values.at(-1)>=values[0]?mint:red))
  }
  $('lvStats').innerHTML=ok?`<span>24h 고가 <b>${price(q.h)}</b></span><span>저가 <b>${price(q.l)}</b></span><span>거래대금 <b>${compact(q.q)} USDT</b></span>`:'24시간 통계 수신 대기';
  $('lvAsOf').textContent=m?`${liveClock(m.t)} UTC · ${pair}`:mark?'표시가격 지연':'표시가격 수신 대기';
  const next=m&&m.next>now?iso(m.next).slice(5,16).replace('T',' ')+' UTC':'—';
  $('lvFields').innerHTML=metricRow('최근 체결가',ok?price(q.c):fallback?price(last.c):'—')+metricRow('표시가격',m?price(m.price):'—')+metricRow('지수가격',m?price(m.index):'—')+metricRow('표시가 / 지수 괴리',m?pct(m.price/m.index-1,3):'—')+metricRow('펀딩률 · 거래소 표시',m?pct(m.f,4):'—')+metricRow('다음 정산',next)+metricRow('24h 거래량',ok?compact(q.v)+' '+base:'—');

  if(spot){
   $('lvAsOf').textContent=ok?liveClock(q.t)+' UTC · '+pair:'체결 수신 대기';
   $('lvFields').innerHTML=metricRow('현물 체결가',ok?price(q.c):'—')+metricRow('24h 변동률',ok?pct(q.ch):'—')+metricRow('24h 고가',ok?price(q.h):'—')+metricRow('24h 저가',ok?price(q.l):'—')+metricRow('거래량',ok?compact(q.v)+' '+base:'—')+metricRow('테이커 매수 비중',current&&last.v>0?pct(last.b/last.v,2,false):'—')
  }
  const recent=fresh(other?.t,20);
  $('lvFields').innerHTML+=metricRow((spot?'무기한':'현물')+' 체결가'+(recent?' · '+liveClock(other.t)+' UTC':''),recent?price(other.c):'—')+metricRow('선물 / 현물 괴리율',recent&&ok&&Math.abs(q.t-other.t)<=10000?pct((spot?other.c/q.c:q.c/other.c)-1,3):'—');
  const metric=(key,name,format)=>{
   let x=metrics.get(key),valid=fresh(x?.t,900);
   return stat(name,valid?format(x):'—',x?(valid?'5분 통계 · ':'지연 · ')+liveClock(x.t):'수신 대기')
  };
  $('liveDetails').innerHTML=metric('sumOpenInterest','OI 수량 · '+base,x=>compact(x.v))+metric('sumOpenInterest','OI 변화율 · 4h',x=>pct(x.change))+metric('longAccount','전체 롱 계정 비중',x=>pct(x.v,2,false))+metric('longShortRatio','상위 포지션 롱 / 숏',x=>fmt(x.v,3))+stat('테이커 매수 비중',current&&last.v>0?pct(last.b/last.v,2,false):'—','진행 중인 '+tfName());
  $('lvBar').textContent=current?tfName()+' · '+iso(last.t).slice(0,16).replace('T',' ')+' UTC 시작 · 진행 중':tfName()+' 수신 대기';
  $('lvBar').title=clockLabel();
  if(charts.size<2){
   $('plotNotice').textContent=candleError|| (feedTimer()-chartStart>9000?'과거 캔들이 부족합니다. 다시 조회하고 있습니다.':tfName()+' 불러오는 중…');
   return
  }
  $('plotNotice').textContent=current?'':'마지막 봉 갱신 지연 · 과거 차트';
  if(shortened)$('lvBar').textContent+=' · 연속 구간만 표시';
  if(repaint){
   let all=Array.from(charts.values()).sort((a,b)=>a.t-b.t),a=all.slice(-liveRange);
   const lines=[{name:'EMA 20',v:ema(all,20).slice(-a.length),color:gold},{name:'EMA 60',v:ema(all,60).slice(-a.length),color:purple}];
   if(liveStyle)lines.unshift({name:'종가',v:a.map(p=>p.c),color:mint,fill:true});
   $('graph').dataset.interval=liveInterval;$('graph').dataset.bars=a.length;
   plot(a,lines,liveStyle===0,true);
   repaint=false
  }
 }
 function cycle(){
  if(!active)return;
  const now=feedTimer();
  if(fresh(streamLast,8))attempt=0;
  if(socket&&now-connectedAt>25000&&!fresh(streamLast,25)){
   let old=socket;socket=null;old.close();reopen=now+3000
  }
  if(!waitLimit()){
   openStream();
   if(now-lastRest>=5000){
    lastRest=now;
    syncClock();
    for(let s of keys)if(!fresh(ticks.get(s)?.t,4))get('tick'+s,'/fapi/v1/ticker/24hr?symbol='+s+'USDT',o=>updateTick(o,false));
    get('other',(spot?'/fapi/v1/':'/api/v3/')+'ticker/24hr?symbol='+pair,x=>{if(x?.symbol===pair&&+x.lastPrice>0)other={t:+x.closeTime,c:+x.lastPrice}});
    if(!spot&&!fresh(mark?.t,4))get('mark','/fapi/v1/premiumIndex?symbol='+pair,updateMark)
   }
   const current=charts.get(lastBarSeen);
   const pull=charts.size<2?9000:!openBar(current,exchangeNow())?1500:!fresh(lastStreamBar,7)?5000:240000;
   if(now-lastChartFetch>=pull)fetchChart();
   if(!spot&&now-lastMetrics>=60000)fetchStats()
  }
  paint()
 }
 const leave=resumeFeed(async()=>{
  await syncClock(true);
  if(!active)return;
  lastRest=lastChartFetch=lastMetrics=-Infinity;reopen=0;
  cycle()
 });
 $('saveQuote').onclick=()=>{
  const now=exchangeNow(),x=ticks.get(base);
  if(!fresh(x?.t,20))return notice('최근 가격을 받으면 저장할 수 있습니다.');
  const text=[
   '# QuantDesk 1.6 · '+pair+' 시세 메모','',
   '바이낸스 '+marketName+'. 저장한 시각은 '+iso(now)+'이다.',
   '이 자료는 저장 당시의 관측치다. 미완성 봉은 확정 신호로 사용하지 말고 누락된 값은 추정하지 않는다.',
   '', '## 체결가와 최근 24시간 변화','',
   '| 종목 | 체결가 USDT | 변동률 | 거래소 시각 UTC | 경로 |','|---|---:|---:|---|---|'
  ];
  for(const s of keys){
   const a=ticks.get(s);
   text.push(fresh(a?.t,20)?'| '+s+'USDT | '+a.c+' | '+pct(a.ch,3)+' | '+iso(a.t)+' | '+(a.ws?'WS':'REST')+' |':'| '+s+'USDT | 수신 지연 | — | — | — |')
  }
  text.push('','## '+pair+' '+marketName,'',
   '- 24시간 고가 '+x.h+' USDT, 저가 '+x.l+' USDT, 거래대금 '+x.q+' USDT');
  if(!spot){
  if(fresh(mark?.t,20)){
   text.push('- '+iso(mark.t)+' 기준 표시가격 '+mark.price+', 지수가격 '+mark.index+' USDT',
    '- 거래소 표시 펀딩률 '+pct(mark.f,6)+' (소수율 '+mark.f+'). 변동 가능하며 다음 정산 예정 시각은 '+(mark.next>now?iso(mark.next):'확인 전')+'이다.');
  }else text.push('- 표시가격과 펀딩률 수신 지연');
  for(let [key,label] of [['sumOpenInterest','OI 수량'],['longAccount','전체 계정 롱 비중'],['longShortRatio','상위 트레이더 포지션 롱/숏']]){
   const z=metrics.get(key);
   text.push('- '+label+' '+(fresh(z?.t,900)?(key==='longAccount'?pct(z.v,3,false):z.v)+(key==='sumOpenInterest'?' '+base+' (4시간 변화율 '+pct(z.change,3)+')':'')+' · 5분 통계 '+iso(z.t):'결측 또는 지연'));
  }
  }
  let bar=charts.get(lastBarSeen);
  if(fresh(lastBarTime,25)&&openBar(bar,now)){
   text.push('- 진행 중인 '+tfName()+' 시작 '+iso(bar.t)+' · 미완성 OHLC '+[bar.o,bar.h,bar.l,bar.c].join(' / '),
    '- 진행 중인 봉의 테이커 매수 비중 '+(bar.v?pct(bar.b/bar.v,3,false):'결측')+' · '+iso(lastBarTime)+' 갱신');
  }else text.push('- 진행 중인 '+tfName()+' 정보 지연');
  text.push('','## Claude에게 요청할 내용','',
    '관측값과 가설을 구별하고 포지션 위험과 다음 확정 봉에서 확인할 조건을 한국어로 정리해 줘. 이 메모에는 실제 보유 포지션이나 봇 신호가 없어. 계정 롱 비중으로 개인투자자 비중을 단정하거나 가격과 OI만으로 강제청산을 확정하지 마.');
  save('QuantDesk_'+pair+'_'+iso(now).replace(/[:-]/g,'')+'.md',text.join('\n'));
 };
 const timer=setInterval(cycle,1000);
 stopLive=()=>{
  active=false;leave();clearInterval(timer);if(socket)socket.close();socket=null;
  for(let ctrl of pending.values())ctrl.abort()
 };
 syncClock().then(cycle);
 cycle()
}
window.addEventListener('pagehide',()=>{stopLive();stopBoard()});
window.addEventListener('pageshow',e=>{if(e.persisted)render()});
