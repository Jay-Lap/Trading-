'use strict';
const productMode={stock:0,extended:0,frame:'5m',optFrame:'1d',cryptoFrame:'1h',limit:180,style:0};
const stockFrames={...Object.fromEntries([1,2,3,5,10,15,20,30,45,60,90,120,180,240].map(x=>[x+'m',x%60?x+'분':x/60+'시간'])),'1d':'일봉','1w':'주봉','1M':'월봉'};
const cryptoFrames=Object.fromEntries(['1m','3m','5m','15m','30m','1h','2h','4h','1d','1w','1M'].map(x=>[x,intervals[x]]));
function sessionBars(rows,step){
 const result=[];
 for(const [time,o,h,l,c,v,start,session] of rows){
  const t=step&&Number.isFinite(start)?start+Math.floor((time-start)/step)*step:time;
  let end=result.at(-1);
  if(end&&t===end.t&&start===end.start){
   end.h=Math.max(end.h,h);end.l=Math.min(end.l,l);end.c=c;end.v+=v
  }else result.push({t,o,h,l,c,v,start,session})
 }
 return result
}
function quoteNumber(n,currency){
 if(!Number.isFinite(n))return '—';
 let min=currency==='KRW'?0:2,max=currency==='KRW'?0:n<1?8:currency==='pt'?3:4;
 return n.toLocaleString('en-US',{minimumFractionDigits:min,maximumFractionDigits:max})
}
function productDesk(){
 let active=true,chartCycle,extraCycle,request=0,extraData=null,chartData=null,instrument=null,sourceState='',frame='',rawFrame='',key='';
 const ctl=new AbortController(),mode=productMode;
 const alive=()=>active;
 function state(label,pending=false){
  if(!active)return;
  $('status').className='status '+(pending?'wait':'off');
  $('status').innerHTML='<i></i>'+esc(label)
 }
 function fail(message){
  if(!active)return;
  state('자료 확인 필요');$('stockGraph').innerHTML='<p class="notice">'+esc(message)+'</p>'
 }
 async function load(path){
  if(!onlineDesk)throw Error();
  let req=new AbortController(),cancel=()=>req.abort(),timer=setTimeout(cancel,24000);
  ctl.signal.addEventListener('abort',cancel);
  try{
   const response=await fetch('/market/'+path,{credentials:'same-origin',cache:'no-store',signal:req.signal});
   if(!response.ok)throw Error();
   let x=await response.json();
   if(!active)throw Error();
   return x
  }finally{clearTimeout(timer);ctl.signal.removeEventListener('abort',cancel)}
 }
 function quotes(){
  if(!active||!instrument?.cash)return;
  const x=chartData,k=instrument.code,unit=isKR(k)?'KRW':'USD';
  const rows=extraData?.prices||[],fmtP=n=>quoteNumber(n,unit);
  let regular=x?.reference|| (x&&rawFrame!=='ext'?{price:x.bars.at(-1)[4],stamp:x.stamp,source:x.source,dateOnly:x.dateOnly}:null);
  let rest=rows.slice(),sale=rest.find(p=>p.label.startsWith('정규장'));
  if(sale&&(!regular||sale.stamp>regular.stamp+60000)){
   rest=rest.filter(p=>p!==sale);
   if(regular)rest.push({...regular,label:'차트 기준가'});
   regular=sale
  }
  if(sale&&regular&&sale.price===regular.price&&Math.abs(regular.stamp-sale.stamp)<120000)rest=rest.filter(p=>p!==sale);
  const daily=extraData?.official;
  const verified=daily&&regular&&day(regular.stamp-4*3600000)===daily[0]&&regular.price===daily[1];
  const closeNote=daily?'<p class="hint">Nasdaq 일별 종가 · 미국 거래일 '+esc(daily[0])+' · '+fmtP(daily[1])+' USD'+(verified?' · 정규장 기준가와 일치':'')+'</p>':'';
  const stamp=r=>r?.stamp?r.dateOnly?when(r.stamp).slice(0,10):when(r.stamp)+' KST':'시각 미제공';
  function tile(p,label){
   const old=p&&Date.now()-p.stamp>DAY;
   return `<div><small>${esc(label)}</small><strong>${p?fmtP(p.price):'—'} <em>${unit}</em></strong><small>${esc(p?.source||'')}${old?' · 과거값':''}</small><small>${stamp(p)}</small></div>`
  }
  if(verified)rest=rest.filter(p=>p.label!=='Nasdaq 마감 표시');
  if(rest.length>1&&rest[0].price===rest[1].price&&rest[1].label.startsWith('NXT'))rest.shift();
  // Show the freshest price first (pre-market / after-hours / NXT), like brokerage apps do, with its change vs the regular close.
  const fresh=rest.filter(p=>p&&p.price>0&&!p.dateOnly&&!/마감/.test(p.label||'')&&(!regular||p.stamp>regular.stamp+60000)&&Date.now()-p.stamp<6*3600000).sort((a,b)=>b.stamp-a.stamp)[0];
  const lead=fresh?`<div class="leadPrice"><small>지금 · ${esc(fresh.label)}</small><strong>${fmtP(fresh.price)} <em>${unit}</em></strong>${regular?`<small class="${paint(fresh.price/regular.price-1)}">정규장 종가 대비 ${pct(fresh.price/regular.price-1)} (${fresh.price>=regular.price?'+':'−'}${fmtP(Math.abs(fresh.price-regular.price))})</small>`:''}<small>${esc(fresh.source||'')} · ${stamp(fresh)}</small></div>`:'';
  $('stockQuotes').innerHTML=`<div class="priceStrip">${lead}${tile(regular,fresh?'정규장 종가':'정규장 기준가')}${rest.filter(p=>p!==fresh).map(p=>tile(p,p.label)).join('')||(fresh?'':tile(null,extraData?'기타 세션 미제공':'세션 조회 중'))}</div>`+
   closeNote+(sale&&regular&&sale.price!==regular.price?'<p class="hint">Nasdaq의 장중 체결가와 차트 공급처의 기준가가 다릅니다. 시각과 가격 기준을 확인하세요.</p>':'')+
   (extraData?.failed?'<p class="hint">추가 세션 시세를 받지 못했습니다.</p>':'')
 }
 async function pollExtra(k,asset){
  try{const x=await load('quote/'+k+'/'+asset);if(x.symbol!==k)throw Error();extraData=x}
  catch{extraData={failed:true}}
  if(!active)return;
  quotes();
  if(onlineDesk)extraCycle=setTimeout(()=>pollExtra(k,asset),document.hidden?30000:4000)
 }
 function draw(){
  const x=chartData;
  if(!active||!x)return;
  const local=!instrument.coin,fmtP=n=>quoteNumber(n,x.currency),step=['1m','ext'].includes(rawFrame)&&frame.endsWith('m')?parseInt(frame)*60000:0;
  let full=sessionBars(x.bars,step),a=full.slice(-mode.limit),last=a.at(-1);
  if(!last)return fail('유효한 봉이 없습니다.');
  const ret=last.c/a[0].c-1;
  const lines=mode.style?[{name:'종가',color:mint,v:a.map(p=>p.c),fill:true}]:[{name:'EMA 20',v:ema(full,20).slice(-a.length),color:gold},{name:'EMA 60',v:ema(full,60).slice(-a.length),color:blue}];
  const max=Math.max(...a.map(b=>b.h)),min=Math.min(...a.map(b=>b.l)),tz=local?'KST':'UTC';
  const time=x.dateOnly?when(x.stamp,local).slice(0,10):when(x.stamp,local)+' '+tz;
  if(rawFrame==='ext')for(let b of a)b.extended=b.session!=='정규장';
  const stale=Date.now()-x.stamp>DAY;
  const warn=x.repaired?'<small>당일 종가 결측을 같은 거래일의 정규장 기준가로 보완했습니다.</small>':x.reference&&x.reference.stamp-x.stamp>23*3600000?'<small>최근 정규장 기준가보다 차트가 늦습니다.</small>':'';
  $('stockGraph').innerHTML=`<div class="between mb"><div class="lead"><small>${rawFrame==='ext'?esc(last.session)+' · ':''}마지막 봉</small><strong>${fmtP(last.c)}</strong><b>${esc(x.currency)}</b>${badgeVal(ret,pct(ret))}<small>구간 수익률</small></div>${legend(lines)}</div>
  <div class="between"><small>${esc(x.source)} · ${x.dateOnly?'마지막 거래일':instrument.crypto?'봉 시작':'최종 자료'} ${time}${stale?' · 과거값':''}</small><small>${sourceState} · ${a.length}봉 · ${tz}</small></div>${chartBox()}
  <div class="between"><small>시 ${fmtP(last.o)}　 고 ${fmtP(last.h)}　 저 ${fmtP(last.l)}　 종 ${fmtP(last.c)}</small><small>${esc(instrument.code)} · ${esc((instrument.crypto?cryptoFrames:stockFrames)[frame]||frame)}${step>60000?' · 1분봉 집계':''}</small></div>`;
  if(warn)$('stockGraph').insertAdjacentHTML('beforeend',warn);
  $('stockMetrics').innerHTML=stat('구간 고가',fmtP(max),esc(x.currency))+stat('구간 저가',fmtP(min),esc(x.currency))+stat('고점 대비',pct(last.c/max-1),'마지막 봉 기준','neg')+stat('최근 봉 거래량',compact(last.v),'공급처 집계');
  plot(a,lines,!mode.style,!mode.style,false,local,fmtP);
  quotes()
 }
 function controls(){
  const frames=instrument.crypto?cryptoFrames:stockFrames;
  const quick=['1m','3m','5m','15m','30m',instrument.crypto?'1h':'60m','1d','1w'];
  $('stockTools').innerHTML=`<div class="flex mt mb">${segments('stockQuick',quick.map(s=>frames[s]),quick.indexOf(frame))}${selectBox('stockInterval',Object.entries(frames),frame)}${selectBox('stockRange',[60,180,360,600,50000].map(n=>[n,n===50000?'전체':n+'봉']),mode.limit)}${segments('stockStyle',['캔들','종가'],mode.style)}</div>`;
  if(instrument.cash&&frame.endsWith('m')){
   $('stockTools').insertAdjacentHTML('beforeend','<div class="flex mb">'+segments('stockSession',['정규장','시간외 포함'],mode.extended)+'<small>'+(mode.extended?'음영은 시간외 구간 · 거래가 없는 분은 생략될 수 있습니다.':'거래소 현지 개장 기준 · 표시 시각 KST')+'</small></div>');
   setSeg('stockSession',i=>{mode.extended=i;switchFrame(frame)})
  }
  $('stockInterval').setAttribute('aria-label','전체 봉 간격');
  $('stockRange').setAttribute('aria-label','표시 봉 수');
  $('stockRange').onchange=e=>{mode.limit=+e.target.value;draw()};
  setSeg('stockStyle',i=>{mode.style=i;controls();draw()});
  setSeg('stockQuick',i=>switchFrame(quick[i]));
  $('stockInterval').onchange=e=>switchFrame(e.target.value)
 }
 function switchFrame(next){
  const previous=rawFrame;
  mode[key]=frame=next;rawFrame=!instrument.crypto&&frame.endsWith('m')?(instrument.cash&&mode.extended?'ext':'1m'):frame;
  controls();
  if(previous===rawFrame&&chartData){draw();return}
  chartDraw=null;chartData=null;clearTimeout(chartCycle);
  $('stockGraph').innerHTML='<p class="hint mt">차트를 불러오는 중입니다.</p>';
  $('stockMetrics').innerHTML='';quotes();
  fetchGraph(++request)
 }
 async function fetchGraph(seq){
  const k=instrument.code,path=(instrument.crypto?'crypto/':'chart/')+k+'/'+rawFrame;
  const saved=stockState.cache.get(path)||(instrument.cash&&rawFrame==='1d'?securityDB.charts[k]:null);
  if(!chartData&&saved){chartData={dateOnly:rawFrame!=='1m',source:'Yahoo Finance',...saved};sourceState=onlineDesk?'저장본 · 갱신 중':'저장본';draw()}
  if(!onlineDesk){
   if(!saved)fail('새 시세와 분봉은 개인 링크나 PC 실행기로 볼 수 있습니다. 단독 HTML에서는 주요 종목의 저장된 일봉을 선택하세요.');
   else state('저장본');
   return
  }
  if(!chartData)state('차트 조회 중',true);
  try{
   const x=await load(path);
   if(!active||seq!==request)return;
   if(x.symbol!==k||x.frame!==rawFrame||!x.bars.length)throw Error();
   if(stockState.cache.size>=36)stockState.cache.delete(stockState.cache.keys().next().value);
   stockState.cache.set(path,x);
   chartData=x;sourceState='지연 가능';state(instrument.crypto?'주기 조회':'지연 시세');draw()
  }catch{
   if(!active||seq!==request)return;
   if(chartData){sourceState='저장본 · 재조회 실패';state('저장본');draw()}
   else fail(instrument.option?'이 옵션의 해당 봉을 받지 못했습니다. 다른 만기나 행사가 또는 일봉을 선택하세요.':'이 상품의 차트를 받지 못했습니다. 다른 간격을 선택하거나 다시 조회하세요.')
  }
  if(active&&seq===request)chartCycle=setTimeout(()=>fetchGraph(seq),['1m','ext'].includes(rawFrame)||instrument.crypto?6000:20000)
 }
 function clear(){
  request++;clearTimeout(chartCycle);chartDraw=null;chartData=null;rawFrame='';
  for(let id of ['stockQuotes','stockTools','stockGraph','stockMetrics'])$(id).innerHTML=''
 }
 function chart(item){
  if(!active)return;
  clear();instrument=item;
  key=item.crypto?'cryptoFrame':item.option?'optFrame':'frame';
  if(!onlineDesk&&item.cash)mode.frame='1d';
  switchFrame(mode[key]);
  if(item.cash)pollExtra(item.code,item.asset)
 }
 return {load,alive,chart,clear,state,fail,dispose(){active=false;ctl.abort();clearTimeout(chartCycle);clearTimeout(extraCycle)}}
}
function showStock(s,pin,refresh){
 const desk=productDesk(),k=s.symbol,row=securityMap.get(k),kr=isKR(k),asset=row[3]==='ETF'?'etf':'stocks',mode=productMode.stock;
 const url=kr?'https://m.stock.naver.com/domestic/stock/'+k.split('.')[0]+'/total':'https://www.nasdaq.com/market-activity/'+asset+'/'+k.replace('-','.').toLowerCase();
 $('stockHead').innerHTML=`<div class="between mb"><div class="flex"><h2>${esc(kr?row[1]:k)}</h2><span class="tag">${esc(row[2])}</span><button id="pinCurrent" class="pin gold" aria-label="관심 종목">${s.pins.has(k)?'★':'☆'}</button></div>
 <div class="flex">${segments('stockProduct',['현물','선물','옵션'],mode)}${button('stockRefresh','↻ 갱신')}</div></div>
 <div class="between mb"><small>${esc(k)} · ${esc(row[1])} · ${esc(row[3])}</small><small>${outgoing(url,'시세 출처')}　${outgoing('https://finance.yahoo.com/quote/'+k+'/','시세 대조')}</small></div>`;
 $('pinCurrent').onclick=pin;$('stockRefresh').onclick=refresh;
 setSeg('stockProduct',i=>{productMode.stock=i;refresh()});
 $('productTop').innerHTML='';desk.clear();
 if(!mode)desk.chart({code:k,asset,cash:true});
 else if(mode===1)stockFutures(desk,k);
 else if(kr)krContracts(desk,k,true);
 else optionDesk(desk,k,asset);
 return desk.dispose
}
async function stockFutures(desk,k){
 const kr=isKR(k);
 let choices=kr?[['K200=F','코스피200 선물 · 대표월'],['krx','국내 개별주식·지수 선물']]:[['ES=F','S&P 500 · E-mini'],['NQ=F','나스닥 100 · E-mini'],['YM=F','다우 30 · E-mini'],['RTY=F','러셀 2000 · E-mini']];
 desk.state('계약 조회 중',true);
 if(!kr){
  $('stockGraph').innerHTML='<p class="hint">주식 연동 선물 상장 여부를 확인합니다.</p>';
  try{
   const list=await desk.load('contracts');
   if(list[k+'USDT']==='TRADIFI_PERPETUAL')choices.unshift([k+'USDT',k+' 연동 무기한 · Binance'])
  }catch{}
 }
 if(!desk.alive())return;
 function choose(v){
  desk.clear();
  const linked=v.endsWith('USDT');
  $('productTop').innerHTML=`<div class="flex mb"><span class="tag">선물 계약</span>${selectBox('stockFuture',choices,v)}</div><div id="krContract"></div>`;
  $('stockFuture').onchange=e=>choose(e.target.value);
  if(v==='krx')return krContracts(desk,k,false);
  $('krContract').innerHTML=`<p class="hint mb">${linked?'USDT 결제 주식 연동 무기한 선물입니다. 기초주식의 장외 시간에도 거래될 수 있습니다.':`선택한 계약은 <b>${esc(choices.find(c=>c[0]===v)[1])}</b>입니다. 지수 선물 가격은 포인트 단위이며 월물 교체 시 차이가 생깁니다. ${esc(k)} 개별주식과 구분해 보세요.`}</p>`;
  desk.chart({code:v,crypto:linked})
 }
 choose(choices[0][0])
}
async function optionDesk(desk,k,asset){
 const coin=asset==='coin',unit=coin?'USDT':'USD',priceOf=n=>quoteNumber(n,unit);
 desk.state('옵션 조회 중',true);
 $('productTop').innerHTML=`<p class="hint mt">${esc(k)} 콜·풋 계약을 불러오는 중입니다.</p>`;
 let x;
 try{x=await desk.load('chain/'+k+'/'+asset);if(x.symbol!==k||!x.rows?.length)throw Error()}
 catch{
  if(!desk.alive())return;
  $('productTop').innerHTML='';
  return desk.fail(!onlineDesk?'옵션은 PC 실행기 또는 개인 링크에서 조회하세요.':'선택한 종목의 옵션 목록을 받지 못했습니다. 상장 여부와 데이터 제공 범위를 확인하세요.')
 }
 const days=[...new Set(x.rows.map(r=>r.date))],pairs=days.map(d=>[d,d]);
 let date=days[0],side='C',idx=0,list=[];
 function nearest(){
  list=x.rows.filter(r=>r.date===date);
  idx=x.ref?list.reduce((best,r,i)=>Math.abs(r.strike-x.ref)<Math.abs(list[best].strike-x.ref)?i:best,0):Math.floor(list.length/2)
 }
 function choose(){
  let r=list[idx];
  if(!r[side])side=r.C?'C':'P';
  const opt=r[side];
  const crossed=opt.bid!=null&&opt.ask!=null&&opt.bid>opt.ask;
  const cell=item=>item?`<button data-leg="${item.code}" class="${item===opt?'primary':''}">${priceOf(item.last)}</button>`:'—';
  const start=Math.max(0,Math.min(idx-3,list.length-7));
  $('productTop').innerHTML=`<div class="flex optpick mb"><label>만기 ${selectBox('expiry',pairs,date)}</label><label>행사가 ${selectBox('strike',list.map((r,i)=>[i,priceOf(r.strike)]),idx)}</label>${segments('optSide',['콜','풋'],side==='P'?1:0)}<span class="tag">${esc(x.source)} · ${unit}</span></div>
   <div class="optSummary"><div><small>${side==='C'?'콜':'풋'} 최근 체결가</small><strong>${priceOf(opt.last)}</strong></div><div><small>매수 / 매도</small><strong>${priceOf(opt.bid)} / ${priceOf(opt.ask)}</strong></div><div><small>거래량</small><strong>${compact(opt.volume)}</strong></div>${coin?`<div><small>표시가 · IV · 델타</small><strong>${priceOf(opt.mark)} · ${pct(opt.iv,1,false)} · ${fmt(opt.delta,3)}</strong></div>`:`<div><small>미결제약정</small><strong>${compact(opt.oi)}</strong></div>`}</div>
   <div class="between"><small>${esc(opt.code)} · ${coin?'옵션 호가 단위':'주당 프리미엄'} · ${when(x.at,!coin)} ${coin?'UTC':'KST'} 조회</small><small>${x.ref?'기초자산 참고가 '+priceOf(x.ref):''}</small></div>
   <details class="qdDetails mt" id="chainRows"><summary>인접 행사가별 콜·풋 보기</summary>${table(['콜 체결','콜 매수 / 매도','행사가','풋 매수 / 매도','풋 체결'],list.slice(start,start+7).map(z=>tr([cell(z.C),priceOf(z.C?.bid)+' / '+priceOf(z.C?.ask),'<b>'+priceOf(z.strike)+'</b>',priceOf(z.P?.bid)+' / '+priceOf(z.P?.ask),cell(z.P)])).join(''))}</details>
   <p class="hint mt">${crossed?'가격 출처의 매수 호가가 매도 호가보다 높습니다. 재조회 후 확인하세요. ':''}옵션 목록은 조회 시점의 스냅샷입니다. 다시 조회하려면 갱신을 누르세요. 체결가와 봉은 거래가 드물면 오래된 값일 수 있습니다. ${coin?'거래량 0인 봉은 직전 가격이 유지될 수 있습니다.':'시세가 지연될 수 있으며 조회 시각과 실제 체결 시각은 다릅니다.'}</p>`;
  $('expiry').onchange=e=>{date=e.target.value;nearest();choose()};
  $('strike').onchange=e=>{idx=+e.target.value;choose()};
  setSeg('optSide',i=>{side=i?'P':'C';choose()});
  $('chainRows').onclick=e=>{
   const code=e.target.closest('[data-leg]')?.dataset.leg;
   if(!code)return;
   idx=list.findIndex(r=>r.C?.code===code||r.P?.code===code);
   side=list[idx].C?.code===code?'C':'P';choose()
  };
  desk.chart({code:opt.code,option:true,crypto:coin,coin})
 }
 nearest();choose()
}
function coinProducts(){
 const option=coinMarket===3,desk=productDesk(),bases=option?['SOL','BTC','ETH','BNB','XRP','DOGE']:['BTC','ETH'];
 const base=bases.includes(liveSymbol)?liveSymbol:bases[0];
 $('toolbar').innerHTML=intro('시장 분석','Binance',coinMenus());
 bindCoin();
 $('view').innerHTML=`<section class="panel"><div class="between mb"><div class="flex"><h2>${base} · ${option?'옵션':'만기 선물'}</h2>${selectBox('underlying',bases.map(s=>[s,s]),base)}${button('coinReload','↻ 갱신')}</div><small>거래소 상장 계약 · UTC</small></div><div id="productTop"></div><div id="stockQuotes"></div><div id="stockTools"></div><div id="stockGraph"></div></section><div id="stockMetrics" class="stats mt"></div>`;
 stopLive=desk.dispose;
 $('underlying').onchange=e=>{liveSymbol=e.target.value;render()};
 $('coinReload').onclick=render;
 if(option)return optionDesk(desk,base,'coin');
 desk.state('계약 조회 중',true);
 desk.load('contracts').then(list=>{
  if(!desk.alive())return;
  const choices=Object.keys(list).filter(s=>s.startsWith(base+'USDT_')&&/^\w+_\d{6}$/.test(s)).sort().map(s=>[s,s+' · 20'+s.slice(-6,-4)+'-'+s.slice(-4,-2)+'-'+s.slice(-2)]);
  if(!choices.length)throw Error();
  $('productTop').innerHTML=`<div class="flex"><small>만기</small>${selectBox('delivery',choices,choices[0][0])}<small>USDⓈ-M · 만기일별 선물</small></div>`;
  const select=()=>desk.chart({code:$('delivery').value,crypto:true,coin:true});
  $('delivery').onchange=select;select()
 }).catch(()=>desk.fail('상장 만기 선물을 조회할 수 없습니다. 개인 링크나 PC 실행기에서 다시 확인하세요.'))
}
function krContracts(desk,k,option){
 const root=option?'productTop':'krContract',code=(k.endsWith('KQ')?'kq':'ks')+(option?'o':'f'),choices=[[code,'개별주식 · '+(code.startsWith('ks')?'코스피':'코스닥')],['idx'+(option?'o':'f'),'지수 등 전체']];
 const today=when(Date.now()).slice(0,10),title=option?'옵션':'선물';
 $(root).innerHTML=`<div class="flex mb">${selectBox('krSeries',choices,code)}<input id="krDate" aria-label="기준일" type="date" value="${today}" max="${today}"><button id="krRequest">일별 체결 조회</button></div>
 <div id="krResult" class="hint"></div><details class="qdDetails mt"><summary>내 ${title} 계약 CSV로 차트 열기</summary><p class="hint">한 계약의 OHLCV를 시간순으로 준비하세요. 첫 줄은 time_utc,open,high,low,close,volume 이며 시간은 2026-01-02T01:00:00Z 형태입니다. 파일은 브라우저에만 남습니다.</p><div class="flex"><input id="krUpload" type="file" accept=".csv" aria-label="봉 CSV">${selectBox('krUnit',[['KRW','원'],['pt','포인트']],'KRW')}</div></details>`;
 let seq=0;
 async function read(){
  const n=++seq,area=$('krResult'),series=$('krSeries').value,d=$('krDate').value.replaceAll('-','');
  area.textContent='KRX 일별 계약 자료를 확인합니다.';desk.state('KRX 조회 중',true);
  try{
   const x=await desk.load('krx/'+series+'/'+d);
   if(n!==seq||!area.isConnected)return;
   if(x.missing){
    area.innerHTML=`국내 ${title} 일별 시세 조회에는 ${outgoing('https://openapi.krx.co.kr/','KRX OPEN API')} 이용 승인과 서버 환경변수 QD_KRX_KEY가 필요합니다. 직접 보유한 계약별 CSV로도 아래에서 차트를 볼 수 있습니다.`;desk.state('KRX 키 필요');return
   }
   desk.state('KRX 일별 자료');
   area.innerHTML=`<input id="krSearch" aria-label="계약 검색" placeholder="계약명 또는 기호"><div id="krRows"></div>`;
   const q=$('krSearch');q.value=series.startsWith('idx')?'':securityMap.get(k)[1];
   q.oninput=()=>{
    let rows=x.rows.filter(r=>stockSearch(r.slice(0,2).join(' ')).includes(stockSearch(q.value)));
    $('krRows').innerHTML=`<p>${esc(d)} · ${fmt(rows.length,0)}계약 · 최대 100건 표시</p>`+(rows.length?table(['계약','코드','시가','고가','저가','종가','거래량','OI'],rows.slice(0,100).map(r=>tr([...r.slice(0,2).map(v=>esc(v||'—')),...r.slice(2).map(v=>quoteNumber(v,'pt'))])).join('')):'날짜와 검색어를 확인하세요.')
   };q.oninput()
  }catch{
   if(!desk.alive()||!area.isConnected||seq!==n)return;
   area.textContent='일별 자료를 받지 못했습니다. 실행기, 이용 승인과 기준일을 확인하세요.';desk.state('조회 실패')
  }
 }
 $('krRequest').onclick=read;$('krSeries').onchange=read;$('krDate').onchange=read;read();
 const upload=$('krUpload');
 async function importBars(){
  const file=upload.files?.[0];if(!file)return;
  desk.clear();
  try{
   if(file.size>5000000)throw Error();
   let rows=(await file.text()).trim().split(/\r?\n/);
   if(rows.shift()!=='time_utc,open,high,low,close,volume'||rows.length<2||rows.length>50000)throw Error();
   let last=0;
   const bars=rows.map(line=>{
    const [stamp,...xs]=line.split(','),t=Date.parse(stamp),[o,h,l,c,v]=xs.map(Number);
    if(xs.length!==5||xs.some(n=>!n.trim()||!Number.isFinite(+n))||!Number.isFinite(t)||iso(t)!==stamp||t<=last||t>Date.now()||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||v<0)throw Error();
    last=t;return {t,o,h,l,c,v}
   }).slice(-600);
   if(!desk.alive()||!upload.isConnected)return;
   const unit=$('krUnit').value;
   $('stockGraph').innerHTML=`<div class="between mt"><b>${esc(file.name)} · ${unit}</b><small>개인 CSV · ${bars.length}봉 · ${when(last)} KST</small></div>${chartBox()}`;
   plot(bars,[],true,true,false,true,n=>quoteNumber(n,unit));desk.state('개인 CSV')
  }catch{if(upload.isConnected)desk.fail('CSV 열 순서와 시간, 가격, 거래량을 확인하세요. 최대 5 MB, 2~50,000행을 지원합니다.')}
 }
 upload.onchange=importBars;$('krUnit').onchange=importBars
}
