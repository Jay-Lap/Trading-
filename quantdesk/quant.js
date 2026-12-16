'use strict';
const qd={idx:0,coin:'SOL',useAll:true,plan:0,cap:50,budget:9000,window:60,watch:30,limit:10,equity:null,
 reports:[],busy:false,auto:true,next:0,reportCoin:'SOL',tape:[],heartbeat:0};
function quantPage(){
 $('toolbar').innerHTML=intro('퀀트 랩','4H',segments('quantNav',['국면·청산','비중 최적화','성과 추적','AI 보고서','파생 레이더'],qd.idx));
 setSeg('quantNav',i=>{qd.idx=i;go(7)});
 const epoch=++deskEpoch;
 stopDesk=()=>{deskEpoch++};
 [regimePage,optPage,watchPage,briefPage,radarPage][qd.idx](epoch)
}
const qdPicker=(id,s)=>selectBox(id,syms().map(v=>[v,v+'USDT']),s);
function analyseRegime(a){
 const fast=ema(a,20),slow=ema(a,60),c=a.at(-1).c,base=a.at(-7).c;
 const gap=fast.at(-1)/slow.at(-1)-1,slope=slow.at(-1)/slow.at(-7)-1;
 const atr=avg(a.slice(-14).map((p,i)=>Math.max(p.h,a.at(i-15).c)-Math.min(p.l,a.at(i-15).c)))/c;
 const dir=Math.abs(gap)>.5*atr&&gap*slope>0?Math.sign(gap):0;
 return {fast,slow,c,gap,slope,atr,dir,ret:c/base-1,label:dir===1?'상승 추세':dir===-1?'하락 추세':'횡보 · 혼조'}
}
const qdRequests=new Map();
async function closedData(s){
 if(qdRequests.has(s))return qdRequests.get(s);
 const work=(async()=>{
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12500);
  try{
   await syncClock();
   const pair=s+'USDT',get=p=>publicData(p,ctrl.signal).catch(()=>null);
   const [rows,oi,mark,accounts,top]=await Promise.all([get('/fapi/v1/klines?symbol='+pair+'&interval=4h&limit=600'),...['openInterestHist','premiumIndex','globalLongShortAccountRatio','topLongShortPositionRatio'].map(k=>get(k==='premiumIndex'?'/fapi/v1/premiumIndex?symbol='+pair:`/futures/data/${k}?symbol=${pair}&period=5m&limit=49`))]);
   let now=exchangeNow();
   if(!Array.isArray(rows))throw Error('no bars');
   const a=rows.filter(r=>+r[6]<now).map(r=>({t:+r[0],o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5],b:+r[9]}));
   if(a.length<80||a.some((p,i)=>p.t%H||!(p.c>0&&p.h>=p.c&&p.l<=p.c&&p.v>0)||(i&&p.t-a[i-1].t!==H))||a.at(-1).t+H!==Math.floor(now/H)*H)throw Error('old');
   const last=b=>b?.at(-1)?.symbol===pair&&fresh(+b.at(-1).timestamp,900)?b.at(-1):null;
   const o=last(oi),prev=o&&oi.find(r=>+r.timestamp===+o.timestamp-H);
   const t=+o?.timestamp,doi=prev&&+prev.sumOpenInterest>0?+o.sumOpenInterest/+prev.sumOpenInterest-1:null;
   let ret=null;
   if(doi!=null){
    const f=await get('/fapi/v1/klines?symbol='+pair+'&interval=5m&limit=600');
    let p=f?.find(r=>+r[0]===t),old=f?.find(r=>+r[0]===t-H);
    if(p&&old)ret=+p[1]/+old[1]-1
   }
   const ac=last(accounts),hi=last(top);
   return {a,s,live:true,t,doi,ret,share:ac?+ac.longAccount:null,top:hi?+hi.longShortRatio:null,
    f:mark&&fresh(+mark.time,120)?+mark.lastFundingRate:null,at:now}
  }catch{
   const a=book.get(s).slice(-600),p=a.at(-1);
   return {a,s,live:false,t:p.t,doi:p.doi,ret:p.o/a.at(-2).o-1,share:p.share,top:p.top,f:p.f,at:p.t}
  }finally{clearTimeout(timeout)}
 })();
 qdRequests.set(s,work);
 try{return await work}finally{qdRequests.delete(s)}
}
function structureText(d){
 if(d.doi==null||d.ret==null)return '동일 시각의 OI·가격 확보 전';
 if(!d.ret||!d.doi)return '변화 없음 · 판정 유보';
 return d.doi<0?(d.ret>0?'숏 청산·숏 커버 가능성':'롱 청산·보유 축소 가능성'):(d.ret>0?'상승과 신규 계약 증가 동반':'하락과 신규 계약 증가 동반')
}
function showStructure(d){
 let a=d.a,r=analyseRegime(a),n=Math.min(120,a.length),end=a.at(-1).t+H;
 const lines=[{name:'EMA 20',color:gold,v:r.fast.slice(-n)},{name:'EMA 60',color:blue,v:r.slow.slice(-n)}];
 $('phase').innerHTML=`<div class="stats mb">${stat(d.s+' · 4시간 국면',r.label,'EMA 20 / 60 + 변동폭',paint(r.dir))}${stat('확정 종가',price(r.c),when(end,false)+' UTC')}${stat('24시간 등락',pct(r.ret),'확정봉 6개',paint(r.ret))}${stat('평균 진폭률',pct(r.atr,2,false),'단순 TR 14봉 / 종가')}</div>
 <div class="grid"><section class="panel"><div class="between"><h2>${d.s}USDT · 4H</h2>${legend(lines)}</div>${chartBox(true)}
 <p class="hint mt">두 EMA 간격률의 절댓값이 평균 진폭률의 절반보다 크고, 60 EMA의 하루 기울기가 간격과 같은 방향이면 추세로 분류합니다. 그 외에는 횡보·혼조입니다.</p></section>
 <section class="panel"><h2>가격과 미결제약정</h2><p class="gold mt">${structureText(d)}</p>
 ${metricRow('가격 · 4H',badgeVal(d.ret,pct(d.ret)))}${metricRow('OI 수량 · 4H',badgeVal(d.doi,pct(d.doi)))}${metricRow('롱 계정 비중',pct(d.share,1,false))}${metricRow('상위 포지션 롱 / 숏',fmt(d.top))}${metricRow(d.live?'최근 펀딩률':'저장 펀딩률 · 8h',pct(d.f,4))}${metricRow('테이커 매수 비중 · 확정봉',pct(a.at(-1).b/a.at(-1).v,1,false))}
 <p class="hint mt">OI 기준 ${d.t?when(d.t,false)+' UTC':'확인 불가'} · ${d.live?'계정·포지션은 최근 5분 통계':'과거 봉 시작 자료'}입니다. 청산 원인이나 개인 투자자 여부는 확인할 수 없습니다.</p></section></div>`;
 plot(a.slice(-n),lines,true);
 $('phaseSource').textContent=d.live?'바이낸스 확정봉 · 5분마다 점검':'최신 봉 확인 실패 · 로컬 이력 사용';
 $('phaseSource').className=d.live?'hint':'gold'
}
function forceEvent(data){
 const o=data?.o;
 if(data?.e!=='forceOrder'||!o||!['BUY','SELL'].includes(o.S)||!/^[A-Z0-9]{2,18}USDT$/.test(o.s)||!(+o.l>0&&+o.ap>0)||!fresh(+o.T,120))return null;
 return {s:o.s,t:+o.T,dir:o.S==='SELL'?'롱':'숏',size:+o.l*+o.ap,price:+o.ap}
}
function regimePage(epoch){
 let ws,retry,heartbeat,refresh,attempt=0,connected=0,last=0,phaseBusy=false;
 const active=()=>epoch===deskEpoch;qd.tape=[];
 $('view').innerHTML=`<div class="between mb"><div class="flex">${qdPicker('phaseCoin',qd.coin)}<small id="phaseSource">확정봉 조회 중</small></div>${button('refreshPhase','↻  지금 조회')}</div>
 <div id="phase" class="hint">시장 국면 계산 중…</div>
 <section class="panel mt"><div class="between mb"><div class="flex"><h2>실시간 청산</h2><span id="forceState" class="tag"></span></div>${segments('forceFilter',['USDT 전체',qd.coin],qd.useAll?0:1)}</div><div id="qdTape"></div>
 <p class="hint mt">바이낸스가 종목별로 최대 초당 한 건 전송하는 스냅숏입니다. 최근 수신 500건 중 15분 이내 표본만 계산합니다. 관측액은 직전 체결량 × 주문 평균 체결가로 근사하며 매도 청산은 롱, 매수 청산은 숏으로 해석합니다. 탭을 떠나거나 재연결하면 초기화됩니다.</p></section>`;
 $('phaseCoin').onchange=e=>{qd.coin=e.target.value;qd.reportCoin=qd.coin;render()};
 setSeg('forceFilter',i=>{qd.useAll=!i;document.querySelectorAll('#forceFilter button').forEach((el,j)=>el.classList.toggle('on',i===j));tape()});
 function tape(){
  if(!active())return;
  let rows=qd.tape.filter(x=>fresh(x.t,900)&&(qd.useAll||x.s===qd.coin+'USDT')),long=sum(rows.filter(r=>r.dir==='롱').map(r=>r.size)),short=sum(rows.filter(r=>r.dir==='숏').map(r=>r.size));
  let ok=connected&&fresh(last,10),label=ok?'WS 수신 중':connected?'시세 확인 중':'재연결 대기';
  $('status').className='status '+(ok?'ok':'wait');$('status').innerHTML='<i></i>청산 · '+label;
  $('forceState').textContent=connected?'연결 '+when(connected).slice(11)+' KST · '+label:label;
  $('qdTape').innerHTML=`<div class="stats mb">${stat('롱 청산 관측액',long?compact(long):'—','USDT','neg')}${stat('숏 청산 관측액',short?compact(short):'—','USDT','pos')}${stat('관측 건수',fmt(rows.length,0),'연결 이후 · 최대 15분')}${stat('숏 청산 비중',rows.length?pct(short/(long+short),1,false):'—','관측액 기준')}</div>`+
   (rows.length?table(['체결 시각 KST','계약','청산 방향','평균 체결가','관측액 USDT'],rows.slice(0,12).map(r=>tr([iso(r.t+32400000).slice(11,19),r.s,`<span class="${r.dir==='롱'?'neg':'pos'}">${r.dir} 청산</span>`,price(r.price),fmt(r.size)])).join('')):'<p class="hint">선택 범위에서 수신한 청산이 없습니다. 실제 시장 전체 청산액은 알 수 없습니다.</p>')
 }
 function connect(){
  if(!active())return;
  connected=last=0;qd.tape=[];tape();
  try{ws=new WebSocket('wss://fstream.binance.com/market/stream?streams=!forceOrder@arr/btcusdt@markPrice@1s')}
  catch{retry=setTimeout(connect,10000);return}
  ws.onopen=()=>{connected=exchangeNow();tape()};
  ws.onmessage=e=>{
   if(!active())return;
   try{
    const data=JSON.parse(e.data).data;
    if(data.e==='markPriceUpdate'&&fresh(+data.E,10)){last=+data.E;attempt=0;return}
    const r=forceEvent(data);
    if(!r||qd.tape.slice(0,20).some(p=>p.s===r.s&&p.t===r.t&&p.size===r.size&&p.dir===r.dir))return;
    qd.tape.unshift(r);qd.tape.length=Math.min(qd.tape.length,500)
   }catch{}
  };
  ws.onclose=()=>{connected=0;if(active()){tape();retry=setTimeout(connect,Math.min(30000,1800*2**attempt++))}}
 }
 async function update(){
  if(phaseBusy||!active())return;
  phaseBusy=true;$('refreshPhase').disabled=true;
  const data=await closedData(qd.coin);
  if(!active())return;
  showStructure(data);phaseBusy=false;$('refreshPhase').disabled=false
 }
 $('refreshPhase').onclick=update;
 update();connect();
 heartbeat=setInterval(()=>{if(connected&&exchangeNow()-(last||connected)>20000)ws.close();tape()},1500);
 refresh=setInterval(update,300000);
 stopDesk=()=>{deskEpoch++;clearInterval(heartbeat);clearInterval(refresh);clearTimeout(retry);ws?.close();qd.tape=[]}
}
function capProject(v,cap){
 if(cap*v.length<1-1e-10)throw Error('상한이 너무 낮습니다. 종목 수 × 상한이 100% 이상이어야 합니다.');
 let lo=Math.min(...v)-cap,hi=Math.max(...v);
 const bound=z=>Math.max(0,Math.min(z,cap));
 for(let k=0;k<65;k++){
  const mid=(lo+hi)/2;
  if(sum(v.map(x=>bound(x-mid)))>1)lo=mid;else hi=mid
 }
 return v.map(x=>bound(x-hi))
}
function allocation(a,cap,plan){
 const r=a.map(row=>row.slice(1).map((p,i)=>Math.log(p.c/row[i].c)));
 const V=r.map((x,i)=>r.map((y,j)=>cov(x,y)*(i===j?1:.8)));
 const n=V.length,rate=1/Math.max(...V.map(row=>sum(row.map(Math.abs))));
 let w=V.map(()=>1/n);
 if(plan===1){
  const inv=V.map((row,i)=>1/Math.sqrt(row[i]));
  return capProject(inv.map(v=>v/sum(inv)),cap)
 }
 for(let k=0;k<800;k++){
  const z=capProject(w.map((v,i)=>v-rate*sum(V[i].map((x,j)=>x*w[j]))),cap);
  const diff=Math.max(...z.map((v,i)=>Math.abs(v-w[i])));
  w=z;if(diff<1e-10)break
 }
 return w
}
function optPage(){
 const order=['BTC',...syms().filter(s=>s!=='BTC')];
 $('view').innerHTML=`<section class="panel"><div class="between mb"><h2>자동 비중 계산</h2><small>롱 전용 · 가상 배분 · 주문 없음</small></div>
 <form id="optForm"><div class="forms"><label>방법${selectBox('optPlan',[[0,'최소 분산'],[1,'변동성 역수']],qd.plan)}</label>
 <label>기준일 UTC<input type="date" id="optAsOf" value="${asOf}" max="${day(book.get('BTC').at(-1).t)}" required></label>
 <label>기간${selectBox('optDays',[7,30,60,90,180,365].map(v=>[v,v+'일']),qd.window)}</label>
 ${number('optCap','종목별 상한 %',qd.cap,1,100)}${number('optAmount','가상 예산 USDT',qd.budget,1,1e8)}
 <button class="primary" type="submit">다시 계산</button></div></form></section><div id="allocation"></div>`;
 $('optForm').onsubmit=e=>{e.preventDefault();Object.assign(qd,{plan:+$('optPlan').value,window:+$('optDays').value,cap:read('optCap'),budget:read('optAmount')});asOf=$('optAsOf').value;optPage()};
 try{
  const rows=order.map(s=>visible(s).slice(-6*qd.window-1)),keys=order.filter((s,i)=>rows[i].length===6*qd.window+1&&rows[i].at(-1)?.t===until()-H);
  if(!keys.includes('BTC')||keys.length<2)throw Error('분석에 필요한 공통 구간이 없습니다. 기간을 줄이거나 기준일을 바꿔 주세요.');
  let a=keys.map(k=>rows[order.indexOf(k)]),base=portfolio(a,keys.map(()=>qd.budget/keys.length),qd.budget);
  const w=allocation(a,qd.cap/100,qd.plan),amount=w.map(x=>x*qd.budget),fit=portfolio(a,amount,qd.budget);
  const tv=sum(w.map(v=>Math.abs(v-1/w.length)))/2;
  $('allocation').innerHTML=`<div class="stats mt">${stat('균등 배분 변동성',pct(base.vol,2,false),'일 환산 · 예산 기준')}${stat('계산안 변동성',pct(fit.vol,2,false),'같은 표본에서 측정',paint(base.vol-fit.vol))}${stat('BTC 환산 베타',fmt(fit.exposure/qd.budget),'균등 배분 '+fmt(base.exposure/qd.budget))}${stat('편도 교체 비중',pct(tv,1,false),'균등 배분에서 이동')}</div>
   <section class="panel mt"><div class="between mb"><h2>가상 배분안</h2><div class="tools">${button('allocCsv',icon(4)+'CSV')}${button('applyRisk','위험 분석에서 검토 →','primary')}</div></div>
   ${table(['계약','배분 비중','목표 USDT','균등 대비 USDT','분산 기여율','BTC 베타'],keys.map((s,i)=>tr([`<span class="coin">${badge(s)}${s}</span>`,`<span class="progress"><b style="width:${w[i]*100}%;background:${colors[i%5]}"></b></span> ${pct(w[i],2,false)}`,fmt(amount[i]),numberSign(amount[i]-qd.budget/keys.length,2),pct(fit.rc[i],1,false),fmt(fit.beta[i])])).join(''))}
   <p class="hint mt">공통 4시간 이력이 있는 종목을 모두 사용합니다. ${order.length>keys.length?'제외 '+order.filter(s=>!keys.includes(s)).join(', ')+' · ':''}위험 분석에서 검토를 누르면 기존 모의 금액이 교체되고 순자산은 가상 예산으로 설정됩니다.</p></section>
   <div class="notice mt">최소 분산은 공분산의 비대각 원소를 20% 줄인 뒤 상한과 합계 100%를 적용합니다. 변동성 역수 방식은 같은 제약 안에서 원래 비중과 가장 가까운 값을 찾습니다. 비교 지표는 원자료로 계산합니다. 기대 수익·거래 비용·최소 주문 수량은 고려하지 않습니다.</div>`;
  $('allocCsv').onclick=()=>save('allocation_'+asOf+'.csv',['date_utc,symbol,weight,usdt,variance_share',...keys.map((s,i)=>[asOf,s,w[i],amount[i],fit.rc[i]].join(','))].join('\n'));
  $('applyRisk').onclick=()=>{positions=new Map(keys.map((s,i)=>[s,amount[i]]));riskCapital=qd.budget;days=qd.window;go(2)}
 }catch(e){$('allocation').innerHTML=`<p class="notice mt">${esc(e.message)}</p>`}
}
function equityCsv(text){
 const rows=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(rows.shift()!=='time_utc,equity'||rows.length<3||rows.length>50000)throw Error('time_utc,equity 헤더와 3~50,000개 행이 필요합니다.');
 let prev=null;
 return rows.map((row,i)=>{
  const [d,x,...extra]=row.trim().split(','),t=Date.parse(d);
  if(extra.length||!Number.isFinite(t)||t>exchangeNow()||t<Date.UTC(2017,0,1)||t%H||d!==iso(t)||prev&&t!==prev+H||!(/^\d+(\.\d+)?$/.test(x)&&+x>0&&Number.isFinite(+x)))throw Error(`${i+2}행을 확인하세요. UTC 4시간 간격과 양수 순자산이 필요합니다.`);
  prev=t;return {t,v:+x}
 })
}
function performanceWindow(a){
 let peak=a[0].v,dd=a.map(p=>{peak=Math.max(peak,p.v);return p.v/peak-1}),ret=a.slice(1).map((p,i)=>p.v/a[i].v-1);
 return {net:a.at(-1).v/a[0].v-1,sharpe:sd(ret)>1e-12?avg(ret)/sd(ret)*Math.sqrt(2190):null,mdd:Math.min(...dd),now:dd.at(-1),dd}
}
function watchPage(){
 let label=qd.equity?'내 순자산 CSV':`${symbol} · ${selected} · 전략 검증 모의 자산`;
 $('view').innerHTML=`<section class="panel" id="qdMonitor"><div class="between mb"><div class="flex"><h2>전략 성과 추적</h2><span class="tag">${label}</span></div>${button('toBack',qd.equity?'모의 자산으로 복귀':'검증 조건 변경 →')}</div>
 <div class="forms"><label>4시간 순자산 CSV<input type="file" id="equityFile" accept=".csv,text/csv"></label><label>비교 기간${selectBox('watchPeriod',[7,14,30,60,90].map(i=>[i,i+'일']),qd.watch)}</label>${number('ddWatch','현재 낙폭 경고 %',qd.limit,0.1,100,0.1)}${button('runWatch','점검','primary')}</div>
 <p class="hint mt">헤더 time_utc,equity · 예시 2026-01-01T04:00:00Z,10000 · 입출금을 보정한 비용 차감 후 자산을 4시간 간격으로 넣으세요. 브라우저 안에서만 처리합니다. 새 기록은 CSV를 다시 선택하세요.</p></section><div id="health"></div>`;
 $('toBack').onclick=()=>{if(qd.equity){qd.equity=null;watchPage()}else go(1)};
 $('equityFile').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  const epoch=deskEpoch;
  try{
   if(f.size>5e6)throw Error('파일 크기를 5MB 이하로 줄여 주세요.');
   const rows=equityCsv(await f.text());if(epoch!==deskEpoch)return;
   qd.equity=rows;watchPage()
  }catch(err){notice(err.message);e.target.value=''}
 };
 $('runWatch').onclick=()=>{if(!$('ddWatch').reportValidity())return;qd.limit=read('ddWatch');qd.watch=+$('watchPeriod').value;watchPage()};
 let a=qd.equity;
 if(!a){
  const b=visible(symbol),lo=b.findIndex(p=>day(p.t)>=backStart);
  if(lo<0||b.length-lo<3)return $('health').innerHTML='<p class="notice mt">전략 검증 기간을 늘려 주세요.</p>';
  const sim=simulate(b,dirs(b,cfg.mode,cfg.n,custom.get(symbol)),selected,cfg,lo,b.length-1);
  if(sim.broke)return $('health').innerHTML='<p class="notice mt">모의 자산 소진 · 검증 설정을 확인하세요.</p>';
  a=[{t:b[lo].t,v:cfg.cash},...sim.log.map((r,i)=>({t:b[lo+i].t+H,v:r[10]}))]
 }
 const n=qd.watch*6,full=performanceWindow(a),cur=a.length>=n+1?performanceWindow(a.slice(-n-1)):null,prev=a.length>=2*n+1?performanceWindow(a.slice(-2*n-1,-n)):null;
 const warn=[];
 if(full.now<=-qd.limit/100)warn.push('현재 낙폭이 경고 기준에 도달했습니다.');
 if(cur&&prev&&cur.net<0&&cur.net<prev.net)warn.push('최근 수익률이 음수이며 직전 구간보다 낮습니다.');
 if(cur?.sharpe!=null&&prev?.sharpe!=null&&prev.sharpe-cur.sharpe>=1)warn.push('구간 샤프가 1 이상 낮아졌습니다.');
 const change=cur&&prev?cur.net-prev.net:null;
 const sample=a.slice(-Math.min(a.length,n*2+1)),lines=[{name:'구간 누적 수익률',color:mint,v:sample.map(p=>p.v/sample[0].v-1)},{name:'전체 고점 대비 낙폭',color:red,v:full.dd.slice(-sample.length)}];
 const fields=(title,w)=>tr([title,w?badgeVal(w.net,pct(w.net)):'—',fmt(w?.sharpe),pct(w?.mdd)]);
 $('health').innerHTML=`<div class="stats mt">${stat('최근 '+qd.watch+'일',pct(cur?.net),'직전 '+pct(prev?.net),paint(cur?.net))}${stat('수익률 변화',change==null?'—':numberSign(change*100,2)+'%p','동일 길이 · 비중첩',paint(change))}${stat('현재 낙폭',pct(full.now),'전체 고점 기준',paint(full.now))}${stat('점검 경고',warn.length+'건',prev?'구간 비교 가능':'이력 부족',warn.length?'gold':'')}</div>
 <div class="grid mt"><section class="panel"><div class="between"><h2>자산 흐름</h2><small>${when(a.at(-1).t,false)} UTC까지</small></div>${legend(lines)}${chartBox(true)}</section>
 <section class="panel"><h2 class="mb">구간 비교</h2>${table(['구간','수익률','샤프','최대 낙폭'],fields('최근',cur)+fields('직전',prev)+fields('전체',full))}<p class="mt gold">${warn.join(' ')||(prev?'현재 설정의 경고 없음':'두 기간 비교에 '+(n*2+1)+'개 시점이 필요합니다.')}</p><p class="hint mt">샤프는 무위험수익률 0, 연 2,190봉 가정입니다. 짧은 기간의 변화는 전략 고장이나 통계적 유의성을 증명하지 않습니다.</p></section></div>`;
 plot(sample,lines,false,false,true)
}
// Feature i uses only closes up to i. Holdout labels never enter feature scaling or training.
function directionModel(a){
 if(a.length<240)return null;
 let features=[],labels=[],slow=ema(a,60),fast=ema(a,20);
 for(let i=60;i<a.length;i++){
  const p=a[i];
  features.push([p.c/a[i-1].c-1,p.c/a[i-6].c-1,fast[i]/slow[i]-1,sd(a.slice(i-11,i+1).map((x,k)=>x.c/a[i-12+k].c-1)),p.b/p.v-.5]);
  if(i<a.length-1)labels.push(+(a[i+1].c>p.c))
 }
 const cut=Math.floor(labels.length*.8),train=features.slice(0,cut);
 let means=train[0].map((_,j)=>avg(train.map(x=>x[j]))),scales=means.map((_,j)=>sd(train.map(x=>x[j]))||1);
 let X=features.map(row=>[1,...row.map((x,j)=>Math.max(-5,Math.min(5,(x-means[j])/scales[j])))]);
 let w=X[0].map(()=>0),estimate=x=>1/(1+Math.exp(-sum(x.map((v,j)=>v*w[j]))));
 for(let t=0;t<115;t++){
  let delta=w.map(()=>0);
  for(let i=0;i<cut;i++){
   let err=estimate(X[i])-labels[i];
   for(let j=0;j<w.length;j++)delta[j]+=X[i][j]*err
  }
  w=w.map((v,j)=>v-.25*(delta[j]/cut+(j ? .07 : 0)*v))
 }
 let actual=labels.slice(cut),majority=+(avg(labels.slice(0,cut))>=.5);
 let correct=avg(actual.map((y,j)=>+((estimate(X[cut+j])>=.5)===!!y))),base=avg(actual.map(y=>+(y===majority)));
 return {score:estimate(X.at(-1)),cut,n:actual.length,correct,base}
}
function composeBrief(d){
 const a=d.a,phase=analyseRegime(a),model=directionModel(a),t=a.at(-1).t+H,buy=a.at(-1).b/a.at(-1).v;
 const items=[
  ['확정봉 요약',`${d.s}USDT는 ${when(t,false)} UTC 마감 기준 ${price(phase.c)} USDT입니다. 최근 24시간 변화는 ${pct(phase.ret)}이며 4시간봉은 ${phase.label}로 분류됩니다. EMA 간격률은 ${pct(phase.gap)}, 14봉 평균 진폭률은 ${pct(phase.atr,2,false)}입니다.`],
  ['파생시장 점검',`OI 기준 ${d.t?when(d.t,false)+' UTC':'미확인'} · 직전 4시간 가격 ${pct(d.ret)}, OI 수량 ${pct(d.doi)}. ${structureText(d)}. 이 조합만으로 강제 청산 여부를 확정할 수 없습니다.\n${d.live?'조회 시점':'저장봉 시작 시점'}의 롱 계정 비중 ${pct(d.share,1,false)}, 상위 포지션 롱/숏 ${fmt(d.top)}, 펀딩률 ${pct(d.f,4)}. 확정봉 테이커 매수 비중 ${pct(buy,1,false)}. ${d.share>=.75?'롱 계정 쏠림이 75% 이상입니다. 자동 역방향 신호로 쓰지 않습니다.':''}`],
  ['로컬 AI · 다음 4시간 방향',model?`상승 점수 ${pct(model.score,1,false)} · 시간순 학습 ${model.cut}개, 평가 ${model.n}개. 평가 적중률 ${pct(model.correct,1,false)}, 학습 구간 다수 방향만 고른 기준 ${pct(model.base,1,false)}. ${model.correct<=model.base?'단순 기준을 넘지 못했습니다.':'이번 표본에서 단순 기준을 넘었습니다.'} 미보정 점수이며 비용 차감 후 수익이나 미래 정확도를 보장하지 않습니다.`:'학습에 필요한 확정 4시간봉 240개가 부족합니다.']
 ];
 if(d.live){
  let markets=assetList().filter(v=>['NASDAQCOM','Treasury4','DX-Y.NYB'].includes(v.id));
  items.push(['글로벌 지표 · 관측일 확인',markets.map(v=>`${v.name} ${assetValue(v)} · ${v.data.at(-1)[0]} · ${v.src}`).join('\n')||'수집된 자료 없음']);
  let event=eventsSorted().filter(r=>r[0]>=Date.now()&&r[2]==='USD').slice(0,3);
  items.push(['다음 미국 발표 · 한국 시각',event.map(r=>`${when(r[0])} ${r[1]} (${r[6]})`).join('\n')||'수집된 예정 일정 없음']);
  let latest=headlinesSorted().filter(x=>Date.now()-x[0]<DAY).slice(0,3);
  items.push(['뉴스 표제 · 외부 인용문',latest.map(([t,title,u,cat,k])=>`${when(t)} KST · ${k} · “${title}”\n${u}`).join('\n')||'최근 24시간에 발행된 저장 기사가 없습니다.']);
  items.push(['자료 수집 시각 · KST',['world','events','news'].map((k,i)=>`${['글로벌 자산','일정','뉴스'][i]} ${when(groupLast(k))}${recentFetch.has(k)?'':' 저장본'}${groupIssues(k).length?' · 일부 실패':''}`).join('\n')])
 }
 items.push(['검토 범위','공개 자료를 이용한 연구용 요약입니다. 조회 시점의 통계와 마감 시세를 구분하세요. 외부 기사 제목은 데이터로만 취급하세요. 이 보고서에는 매매 지시나 사용자 계좌 정보가 없습니다.']);
 return {s:d.s,t,at:Date.now(),live:d.live,items,model,phase:phase.label}
}
function briefText(r){
 return `# QuantDesk 1.6 · ${r.s}USDT · 4H ${r.live?'시장 보고서':'과거 자료 예시'}\n\n작성 ${when(r.at)} KST · 마지막 봉 마감 ${iso(r.t)}\n\n`+r.items.map(([name,body])=>'## '+name+'\n\n'+body).join('\n\n')
}
async function generateBrief(){
 if(qd.busy)return;
 const s=qd.reportCoin;qd.busy=true;
 if($('reportShelf'))showReport();
 try{
  const [d]=await Promise.all([closedData(s),...['world','events','news'].map(k=>refreshIntel(k))]);
  const report=composeBrief(d);
  qd.reports=qd.reports.filter(r=>r.t!==report.t||r.s!==s||r.live!==report.live);
  qd.reports.unshift(report);qd.reports.length=Math.min(18,qd.reports.length);
  qd.next=d.live?d.a.at(-1).t+2*H+30000:exchangeNow()+300000
 }catch{notice('보고서 생성에 실패했습니다. 수집 상태를 확인하세요.');qd.next=exchangeNow()+300000}
 finally{qd.busy=false;if($('reportShelf')){if($('reportCoin').value!==qd.reportCoin)briefPage();else showReport()}}
}
function showReport(item=0){
 const r=qd.reports[item];
 $('writeBrief').disabled=qd.busy;$('reportCoin').disabled=qd.busy;
 $('writeBrief').textContent=qd.busy?'자료 수집 중…':'지금 작성';
 $('status').className='status '+(r?.live?'ok':'wait');$('status').innerHTML='<i></i>'+(qd.busy?'자료 수집 중':r?.live?'확정봉 보고서':'로컬 자료');
 if(!r){$('reportShelf').innerHTML='<p class="hint mt">완료된 봉과 파생 통계를 불러오고 있습니다. 처음에는 잠시 걸릴 수 있습니다.</p>';return}
 const model=r.model;
 $('reportShelf').innerHTML=`<div class="between mt"><h2>${r.s}USDT · ${r.live?'시장 보고서':'최신 봉 확인 실패 · 과거 예시'}</h2><div class="tools">${selectBox('reportArchive',qd.reports.map((v,i)=>[i,`${v.s} · ${when(v.t,false)} UTC${v.live?'':' 예시'}`]),item)}${button('exportReport',icon(4)+'보고서 MD')}</div></div>
 <div class="stats mt">${stat('시장 국면',r.phase,when(r.t,false)+' UTC 마감')}${stat('상승 점수',pct(model?.score,1,false),'로지스틱 회귀 · 미보정','blue')}${stat('평가 적중률',pct(model?.correct,1,false),'시간순 평가 '+(model?.n||0)+'개')}${stat('단순 기준',pct(model?.base,1,false),'학습 구간 다수 방향')}</div>
 <div class="grid mt"><section class="panel qdBrief">${r.items.map(([title,v])=>`<h3>${esc(title)}</h3><p>${v.split('\n').map(l=>/^https?:\/\//.test(l)?outgoing(l,'원문 보기'):esc(l)).join('<br>')}</p>`).join('')}</section>
 <div><section class="panel qdBrief"><h2>보고서 관리</h2><p>작성 ${when(r.at)} KST</p><p>${qd.auto?'다음 점검 '+when(qd.next)+' KST · '+qd.reportCoin:'자동 작성 중지'}</p><p>페이지가 실행 중일 때만 마감 후 작성합니다. 절전 중에는 지연될 수 있습니다. 같은 종목·봉은 최신 작성본으로 교체하며 18개까지 메모리에 보관합니다. 새로고침 전에 MD 파일을 저장하세요.</p></section>
 <section class="panel mt qdBrief"><h2>모델이 읽는 값</h2><p>4시간·24시간 수익률, EMA 간격, 12봉 변동성, 테이커 매수 비중을 사용합니다. 앞 80%로 모델을 학습하고 뒤 20%에서 평가합니다.</p><p>이 브라우저에서 모델을 계산하고 정해진 한국어 문장으로 요약합니다. 외부 생성형 AI나 유료 API를 호출하지 않습니다.</p></section></div></div>`;
 $('exportReport').onclick=()=>save(`QuantDesk_${r.s}_${r.t}.md`,briefText(r));
 $('reportArchive').onchange=e=>showReport(+e.target.value)
}
function briefPage(){
 $('view').innerHTML=`<section class="panel between"><div><h2>4시간 시장 보고서</h2><small>기기 내 분석 · 활성 세션에서만 자동 작성</small></div><div class="tools">${qdPicker('reportCoin',qd.reportCoin)}${segments('autoWrite',['자동 켬','끔'],qd.auto?0:1)}${button('writeBrief','지금 작성','primary')}</div></section><div id="reportShelf"></div>`;
 $('reportCoin').onchange=e=>{qd.reportCoin=e.target.value;generateBrief()};
 setSeg('autoWrite',i=>{qd.auto=!i;briefPage()});
 $('writeBrief').onclick=generateBrief;
 let idx=qd.reports.findIndex(x=>x.s===qd.reportCoin);
 if(idx<0&&!qd.busy)generateBrief();else showReport(Math.max(idx,0))
}
function scheduleReports(){
 qd.next=(Math.floor(exchangeNow()/H)+1)*H+30000;
 const check=()=>{if(qd.auto&&!qd.busy&&exchangeNow()>=qd.next)generateBrief()};
 setInterval(check,30000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
}
