const $=id=>document.getElementById(id),raw=JSON.parse($('data').textContent),book=new Map(Object.entries(raw).map(([s,t])=>[s,parseMarket(t)])),custom=new Map();
let tab=6,symbol='SOL',asOf=day(book.get(symbol).at(-1).t),period=30,kind=0,chartDraw=null,selected='E',lineMode=0,backStart='2024-01-01',days=60,riskCapital=10000,positions=new Map([['BTC',3000],['ETH',3000],['SOL',3000]]),shocks=new Map([['BTC',-5],['ETH',-8],['SOL',-12]]);
const cfg={cash:10000,size:50,policy:'entry',mode:'mom',n:6,fee:5,slip:2,oi:0,cap:75,reduce:5,block:10};
const colors=['#55e2bd','#7aaaff','#edb86b','#b49aff','#ff7886'],[mint,blue,gold,purple,red]=colors,muted='#95a6ba';
const parts=['시장 분석','전략 검증','위험 분석','데이터 관리','마켓 보드','팩터 분석','뉴스·매크로','퀀트 랩','주식','내 봇'];
const paths=['M5 3v18M2 7h6v8H2zM18 2v18M15 5h6v6h-6zM11 13v8','M3 3v18h18M6 15l5-6 4 3 6-8','M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6','M3 6a9 4 0 1 1 18 0 9 4 0 1 1-18 0v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0','M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6','M3 12h18m-7-7 7 7-7 7'];
paths.push('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z','M3 20h18M6 16V9M12 16V3M18 16v-5');
paths.push('M5 5h16v14H5zM2 8v11h4M9 9h8M9 12h8M9 15h4','M9 3h6M10 3v7L4 20h16l-6-10V3M8 14h8');
paths.push('M3 19h18M5 16l5-6 3 3 7-9M15 4h5v5','M4 7h16v13H4zM12 3v4M8 13h1M15 13h1M9 17h6');
const refs=referencePanel(JSON.parse($('refs').textContent));
const icon=i=>`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`;
const fmt=(v,n=2)=>v==null||!Number.isFinite(v)?'—':(Object.is(v,-0)?0:v).toLocaleString('en-US',{maximumFractionDigits:n,minimumFractionDigits:n}),pct=(v,n=2,s=true)=>v==null?'—':(v>0&&s?'+':'')+fmt(v*100,n)+'%',paint=x=>x>0?'pos':x<0?'neg':'muted',price=x=>fmt(x,Math.abs(x)<0.1?8:Math.abs(x)<10?4:2);
const compact=x=>x==null?'—':x>=1e9?fmt(x/1e9)+'B':x>=1e6?fmt(x/1e6)+'M':x>=1000?fmt(x/1e3)+'K':fmt(x);
const syms=()=>[...book.keys()],bars=()=>book.get(symbol),until=()=>Date.parse(asOf)+DAY,visible=s=>book.get(s).filter(p=>p.t<until());
const button=(id,lab,cl='')=>`<button id="${id}" class="${cl}">${lab}</button>`,segments=(id,values,i)=>`<div class="segments" id="${id}">${values.map((v,j)=>`<button class="${j===i?'on':''}" data-idx="${j}">${v}</button>`).join('')}</div>`;
const setSeg=(id,cb)=>$(id).onclick=e=>{let b=e.target.closest('button');if(b)cb(+b.dataset.idx)};
function selectBox(id,options,value){return `<select id="${id}" aria-label="${id}">${options.map(([v,t])=>`<option value="${v}" ${v===value?'selected':''}>${t}</option>`).join('')}</select>`}
function number(id,label,x,min=-1e8,max=1e8,step='any'){return `<label>${label}<input id="${id}" type="number" value="${x}" min="${min}" max="${max}" step="${step}" required></label>`}
function read(id){if(!$(id).checkValidity()){$(id).reportValidity();throw Error('입력값의 범위를 확인해 주세요.')}return +$(id).value}
const stat=(label,value,note,cl='')=>`<div class="panel"><small>${label}</small><strong class="${cl}">${value}</strong><small>${note}</small></div>`;
function table(head,body,cl=''){return `<div class="scroll"><table class="${cl}"><thead><tr>${head.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`}
const tr=row=>`<tr>${row.map(x=>`<td>${x}</td>`).join('')}</tr>`;
const metricRow=(k,v)=>`<div class="minirow"><span class="muted">${k}</span><b>${v}</b></div>`;
function badge(s){
 let logo=s==='SOL'?'<svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 3h17l-4 4H1zM1 10h17l4 4H5zM5 17h17l-4 4H1z" fill="#66f1c1"/></svg>':s==='BTC'?'₿':s==='ETH'?'♦':s[0];
 return `<span class="asset" style="background:${s==='BTC'?'#ee921f':s==='ETH'?'#627eea':'#070e16'}">${logo}</span>`
}
function spark(a,color){
 let good=a.filter(v=>v!=null);if(!good.length)return '';
 let min=Math.min(...good),span=Math.max(...good)-min||1;
 let d=a.map((v,i)=>v==null?'':`${i===0||a[i-1]==null?'M':'L'}${(118*i/(a.length-1||1)+1).toFixed(2)} ${(37-33*(v-min)/span).toFixed(2)}`).join(' ');
 return `<svg class="spark" viewBox="0 0 120 42" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round"/></svg>`
}
let timer;
function notice(s){clearTimeout(timer);$('notice').textContent=s;$('notice').style.display='block';timer=setTimeout(()=>$('notice').style.display='none',4800)}
function save(name,s){let u=URL.createObjectURL(new Blob(['\ufeff',s],{type:name.endsWith('.md')?'text/markdown;charset=utf-8':'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),5000)}
function switchCoin(s){symbol=s;if(asOf<day(bars()[59].t)||asOf>day(bars().at(-1).t))asOf=day(bars().at(-1).t);if(cfg.mode==='custom'&&!custom.has(s))cfg.mode='mom';render()}
function go(i){tab=i;render();window.scrollTo(0,0)}
function render(){
 stopLive();stopBoard();stopDesk();document.getElementById('view').oninput=null;
 chartDraw=null;
 $('status').className='status off';
 $('status').innerHTML='<i></i>로컬 자료';
 $('nav').innerHTML=[4,0,8,6,9,7,1,2,5,3].map(i=>`<button data-idx="${i}" class="${tab===i?'on':''}">${icon(i>=4?i+2:i)}${parts[i]}</button>`).join('');
 setSeg('nav',go);
 if(tab===8){stockPage();return}
 if(tab===9){botPage();return}
 if(tab===6){deskPage();return}
 if(tab===7){quantPage();return}
 if(tab===4){board();return}
 if(tab===5){factorPage();return}
 if(tab===0&&showLive){startLive();return}
 let data=tab===2?book.get('BTC'):bars();
 let min=day(data[59].t),max=day(data.at(-1).t);
 if(tab!==3&&(asOf<min||asOf>max))asOf=max;
 $('toolbar').innerHTML=`<div class="flex"><h1>${parts[tab]}</h1><span class="tag">${['USDⓈ-M  ·  4H','4H  ·  시뮬레이션','USDT  ·  공통 위험','CSV  ·  로컬'][tab]}</span></div><div class="tools">${tab===1?selectBox('coinpick',syms().map(s=>[s,s+'USDT']),symbol):''}${tab===3?'':`<small>기준일</small><input aria-label="기준일 UTC" type="date" id="asof" value="${asOf}" min="${min}" max="${max}">`}${button('export',icon(4)+['시세 CSV','결과 CSV','위험 CSV','시세 CSV'][tab])}</div>`;
 if(tab===0){
  $('toolbar').firstElementChild.insertAdjacentHTML('beforeend',segments('marketMode',['실시간','과거 자료'],1));
  setSeg('marketMode',i=>{if(!i){coinMarket=0;showLive=true;liveSymbol=symbol;render()}});
 }
 if($('coinpick'))$('coinpick').onchange=e=>switchCoin(e.target.value);
 if($('asof'))$('asof').onchange=e=>{if(e.target.value&&e.target.checkValidity()){asOf=e.target.value;render()}else e.target.reportValidity()};
 $('export').onclick=()=>save(`${symbol}USDT_4h_${tab===3?'all':asOf}.csv`,tab===3?raw[symbol]:raw[symbol].trim().split('\n').slice(0,visible(symbol).length+1).join('\n'));
 try{[market,backtest,risk,manage][tab]()}catch(e){$('view').innerHTML='<div class="notice failure"></div>';$('view').firstChild.textContent=e.message;$('export').disabled=true;console.error(e)}
}
// plotIn draws into a given .chart element instead of the page's single #graph (several charts on one page)
let plotHost=null;const zoomMemo={};
function plotIn(host,...args){plotHost=host;try{plot(...args)}finally{plotHost=null}}
function plot(a,lines,candles=false,volume=false,percent=false,local=false,format=price){
 let canvas=plotHost?plotHost.querySelector('canvas'):$('graph'),box=canvas.parentElement,tip=plotHost?plotHost.querySelector('.tip'):$('tip'),ctx=canvas.getContext('2d'),n=a.length;
 // zoom / pan: the view is the last `span` points ending `back` points before the newest one
 const full=a,fullLines=lines,N=full.length,MIN=Math.min(N,12);
 const last=full.at(-1),ref=Math.abs(last?.c??fullLines[0]?.v?.at(-1)??1)||1;
 const sig=[N>1?full[1].t-full[0].t:0,candles,fullLines.length,Math.round(Math.log10(ref))].join('|');
 let z=canvas.zoom||(canvas.id!=='graph'?zoomMemo[canvas.id]:null);
 if(!z||z.sig!==sig||Math.abs(N-z.n)>5||last?.t<z.last)z={sig,span:N,back:0,n:N,last:last?.t};
 else{if(z.back>0)z.back+=N-z.n;z.n=N;z.last=last?.t}
 canvas.zoom=z;if(canvas.id!=='graph')zoomMemo[canvas.id]=z;
 const clampZ=()=>{z.span=Math.round(Math.min(N,Math.max(MIN,z.span)));z.back=Math.round(Math.min(N-z.span,Math.max(0,z.back)))};
 clampZ();
 let geo={left:3,right:100};
 let index=canvas.hoverAt==null?-1:Math.min(z.span-1,canvas.hoverAt);
 function draw(){
  clampZ();
  {const f=N-z.back-z.span,t=N-z.back;a=full.slice(f,t);lines=fullLines.map(s=>({...s,v:s.v.slice(f,t)}));n=a.length}
  if(index>=n)index=n-1;
  const zb=box.querySelector('.zoomBar');if(zb)zb.classList.toggle('zoomed',z.span<N);
  let w=box.clientWidth,h=box.clientHeight,dpr=window.devicePixelRatio||1;
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  let left=3,right=w-(w>430?78:64),top=11,bt=h-27,low=volume?bt-h*.20:bt-4;
  let vals=lines.flatMap(s=>s.v).filter(Number.isFinite);
  if(candles)vals.push(...a.flatMap(p=>[p.h,p.l]));
  let min=Infinity,max=-Infinity;for(let v of vals){min=Math.min(min,v);max=Math.max(max,v)}
  let gap=(max-min||1)*.07;min-=gap;max+=gap;
  let dx=(right-left)/n,x=i=>left+(i+.5)*dx,y=v=>top+(low-top)*(max-v)/(max-min);geo={left,right,dx};
  let rule=(x1,y1,x2,y2,color)=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.stroke()};
  ctx.font='11px Arial';ctx.fillStyle=muted;ctx.textBaseline='middle';
  if(a.some(p=>p.extended)){
   ctx.fillStyle='#20334b75';
   a.forEach((p,i)=>{if(p.extended)ctx.fillRect(x(i)-dx/2,top,dx,bt-top)});
   ctx.fillStyle=muted
  }
  for(let j=0;j<6;j++){
   let val=min+(max-min)*j/5;rule(left,y(val),right,y(val),'#232d39');if(!volume||Math.abs(y(val)-y(a.at(-1).c))>16)ctx.fillText(percent?pct(val,1,false):format(val),right+8,y(val))
  }
  let count=w>640?6:w>410?4:3;
  for(let j=0;j<count;j++){
   let i=Math.round((n-1)*j/(count-1));
   ctx.textAlign=j===0?'left':j===count-1?'right':'center';let clock=a[i].t+(local?32400000:0),date=day(clock);
   let span=a[n-1].t-a[0].t,dt=iso(clock);
   let label=span<DAY?dt.slice(11,16):span<3*DAY?dt.slice(5,10)+' '+dt.slice(11,16):span>365*DAY?dt.slice(0,7):date.slice(5).replace('-','/');
   ctx.fillText(label,x(i),h-8)
  }
  ctx.textAlign='left';
  if(percent&&min<0&&max>0)rule(left,y(0),right,y(0),'#536276');
  let highVol=Math.max(...a.map(p=>p.v))||1;
  if(volume||candles)a.forEach((p,i)=>{
   let col=p.c>=p.o?mint:red,sw=Math.max(1,dx*.71);
   if(volume){let v=p.v/highVol*(bt-low-8);ctx.fillStyle=col+'63';ctx.fillRect(x(i)-sw/2,bt-v,sw/1,Math.max(1,v))}
   if(candles){rule(x(i),y(p.h),x(i),y(p.l),col);ctx.fillStyle=col;ctx.fillRect(x(i)-sw/2,Math.min(y(p.c),y(p.o)),sw,Math.max(1,Math.abs(y(p.c)-y(p.o))))}
  });
  for(let s of lines){
   ctx.beginPath();ctx.strokeStyle=s.color;ctx.lineWidth=s.width||1.5;ctx.setLineDash(s.dash||[]);
   s.v.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));ctx.stroke();ctx.setLineDash([]);
   if(s.fill){
    let gradient=ctx.createLinearGradient(0,top,0,low);gradient.addColorStop(0,s.color+'38');gradient.addColorStop(1,s.color+'00');ctx.fillStyle=gradient;ctx.lineTo(x(s.v.length-1),low);ctx.lineTo(x(0),low);ctx.closePath();ctx.fill()
   }
  }
  ctx.lineWidth=1;
  if(volume){
   let p=a.at(-1),col=p.c>=p.o?mint:red;
   ctx.setLineDash([4,4]);rule(left,y(p.c),right,y(p.c),col+'90');ctx.setLineDash([]);
   ctx.fillStyle=col;ctx.fillRect(right,y(p.c)-10,w-right,20);ctx.fillStyle='#0a1018';ctx.font='bold 11px Arial';ctx.fillText(format(p.c),right+5,y(p.c))
  }
  if(index>=0){
   let i=index,p=a[i];ctx.setLineDash([4,3]);rule(x(i),top,x(i),bt,muted);ctx.setLineDash([]);
   tip.innerHTML=`<b>${when(p.t,local)} ${local?'KST':'UTC'}${p.extended?' · 시간외':''}</b><br>`+(volume?`시 ${format(p.o)} · 고 ${format(p.h)}<br>저 ${format(p.l)} · 종 ${format(p.c)}<br>거래량 ${compact(p.v)}<br>`:'')+lines.filter(s=>!s.noTip).map(s=>`<span style="color:${s.color}">${s.name} ${percent?pct(s.v[i]):format(s.v[i])}</span>`).join('<br>');
   tip.style.display='block';tip.style.top='6px';tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(i)>w*.5?x(i)-tip.offsetWidth-13:x(i)+13))+'px'
  }else tip.style.display='none';
  }
 // zoom so the point under `px` (canvas x) stays put; factor > 1 shows more points
 function zoomAt(factor,px){
  const r=Math.min(1,Math.max(0,(px-geo.left)/(geo.right-geo.left))),f=N-z.back-z.span,c=f+r*z.span;
  const span=Math.min(N,Math.max(MIN,z.span*factor)),nf=c-r*span;
  z.span=span;z.back=N-(nf+span);clampZ();draw()
 }
 const pts=new Map();let drag=null,pinch=null,moved=false,lastTap=0;
 const hover=e=>{let i=Math.min(n-1,Math.max(0,Math.floor((e.clientX-canvas.getBoundingClientRect().left-geo.left)/geo.dx)));if(index!==i){index=i;canvas.hoverAt=i;draw()}};
 canvas.onwheel=e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoomAt(Math.pow(1.0015,e.deltaY||0),e.clientX-r.left)};
 canvas.onpointerdown=e=>{
  pts.set(e.pointerId,e.clientX);moved=false;
  if(pts.size===2){const [x1,x2]=[...pts.values()];pinch={d:Math.abs(x1-x2)||1,span:z.span,mid:(x1+x2)/2-canvas.getBoundingClientRect().left};drag=null}
  else drag={x:e.clientX,back:z.back};
  if(e.pointerType==='mouse')canvas.setPointerCapture?.(e.pointerId)
 };
 canvas.onpointermove=e=>{
  if(pts.has(e.pointerId))pts.set(e.pointerId,e.clientX);
  if(pinch&&pts.size>=2){const [x1,x2]=[...pts.values()];const d=Math.abs(x1-x2)||1;zoomAt(pinch.span*pinch.d/d/z.span,pinch.mid);moved=true;return}
  if(drag&&(e.pointerType!=='mouse'||e.buttons&1)){
   const dxp=e.clientX-drag.x;
   if(Math.abs(dxp)>4){moved=true;z.back=drag.back+dxp/geo.dx;index=-1;canvas.hoverAt=null;clampZ();draw();return}
  }
  if(e.pointerType==='mouse'&&!(e.buttons&1))hover(e)
 };
 const up=e=>{
  pts.delete(e.pointerId);if(pts.size<2)pinch=null;
  if(e.type==='pointerup'&&!moved&&e.pointerType!=='mouse'){
   const now=Date.now();if(now-lastTap<320){z.span=N;z.back=0;index=-1;canvas.hoverAt=null;draw()}else hover(e);lastTap=now
  }
  if(!pts.size)drag=null
 };
 canvas.onpointerup=up;canvas.onpointercancel=up;
 canvas.onpointerleave=e=>{if(e.pointerType==='mouse'&&!(e.buttons&1)){index=-1;canvas.hoverAt=null;draw()}};
 canvas.ondblclick=()=>{z.span=N;z.back=0;draw()};
 const bar=box.querySelector('.zoomBar');
 if(bar)bar.onclick=e=>{const b=e.target.closest('[data-z]');if(!b)return;const k=b.dataset.z;
  if(k==='reset'){z.span=N;z.back=0;draw()}else zoomAt(k==='in'?0.6:1/0.6,geo.right)};
 canvas.redraw=draw;if(!plotHost)chartDraw=draw;draw()
}
window.addEventListener('resize',()=>{chartDraw?.();document.querySelectorAll('.chart canvas:not(#graph)').forEach(c=>c.isConnected&&c.redraw?.())});
const chartBox=(sm=false,id='')=>`<div class="chart ${sm?'smallchart':''}"${id?` id="${id}"`:''}><canvas id="${id?id+'C':'graph'}" aria-label="시계열 차트 · 휠·두 손가락으로 확대, 끌어서 이동, 두 번 눌러 전체 보기"></canvas><div class="tip"${id?'':' id="tip"'}></div><div class="zoomBar"><button type="button" data-z="in" aria-label="확대">+</button><button type="button" data-z="out" aria-label="축소">−</button><button type="button" data-z="reset" class="zReset">전체</button></div></div>`;
const legend=series=>`<div class="legend">${series.map(s=>`<span style="color:${s.color}"><i></i>${s.name}</span>`).join('')}</div>`;
function market(){
 let all=visible(symbol),a=all.slice(-6*period),p=a.at(-1),last=all.slice(-6),change=p.c/all.at(-7).c-1;
 const ranges=[7,30,90,365],trend=n=>ema(all,n).slice(-a.length);
 let series=[{name:'EMA 20',v:trend(20),color:gold},{name:'EMA 60',v:trend(60),color:purple}];
 if(kind===1)series.unshift({name:'종가',v:a.map(x=>x.c),color:mint,fill:true});
 let cards=syms().map(s=>{
  let x=visible(s),q=x.at(-1);
  if(!q||q.t!==p.t||x.length<7)return `<button class="ticker" data-sym="${s}">${s} · 기준일 변경</button>`;
  let ch=q.c/x.at(-7).c-1;
  return `<button class="ticker ${s===symbol?'chosen':''}" data-sym="${s}" title="${s} 선택 · 미니 차트는 최근 7일"><div><div class="coin">${badge(s)}${s}<small>/ USDT</small></div><strong>${price(q.c)}</strong><span class="delta ${paint(ch)}">${pct(ch)}</span></div>${spark(x.slice(-42).map(z=>z.c),ch>0?mint:red)}</button>`
 }).join('');
 function meter(key,title,number,detail,color){
  return `<div class="metric"><div><small>${title}</small><strong>${number}</strong>${detail||''}</div>${spark(all.slice(-42).map(z=>z[key]),color)}</div>`
 }
 let d=dirs(all,cfg.mode,cfg.n,custom.get(symbol)).at(-1),[ratio,why]=screen(p,d,'E',cfg);
 let metrics=meter('oi','미결제약정 · '+symbol,compact(p.oi),`<span class="delta ${paint(p.doi)}">${pct(p.doi)} 4h</span>`,blue)
  +meter('share','전체 계정 롱 비중',pct(p.share,2,false),'',purple)
  +meter('top','상위 포지션 롱 / 숏',fmt(p.top,3),'',gold)
  +meter('buy','직전 4시간 테이커 매수 비중',pct(p.buy,2,false),'',mint)
  +meter('f','최근 확정 펀딩 · 8h 환산',pct(p.f,4),'',p.f>=0?mint:red);
 let details=last.slice().reverse().map(q=>tr([iso(q.t).slice(11,16),price(q.o),price(q.h),price(q.l),price(q.c),compact(q.v),`<span class="${paint(q.c-q.o)}">${pct(q.c/q.o-1)}</span>`])).join('');
 $('view').innerHTML=`<div class="tickers">${cards}</div>
 <div class="grid"><section class="panel">
 <div class="between"><div class="flex"><h2>${symbol}USDT</h2><span class="tag">무기한</span></div><div class="flex">${segments('kind',['캔들','라인'],kind)}${segments('range',['7일','30일','90일','1년'],ranges.indexOf(period))}</div></div>
 <div class="legend"><span>24h 고가 &nbsp;<b>${price(Math.max(...last.map(z=>z.h)))}</b></span><span>저가 &nbsp;<b>${price(Math.min(...last.map(z=>z.l)))}</b></span><span>거래대금 &nbsp;<b>${compact(sum(last.map(z=>z.q)))} USDT</b></span></div>
 ${chartBox()}<div class="between">${legend(series)}<small>거래량 · ${symbol} &nbsp; / &nbsp; UTC</small></div></section>
 <section class="panel"><div class="between"><h2>파생 지표</h2><span class="tag">최근 7일</span></div><p class="sub">${iso(p.t).slice(0,16).replace('T',' ')} UTC 봉 진입 전 기준</p>${metrics}</section></div>
 <div class="grid mt"><section class="panel"><div class="between"><h2>최근 24시간</h2><span class="hint">봉 시작 시각 · UTC</span></div>${table(['시각','시가','고가','저가','종가','거래량','변동률'],details)}</section>
 <section class="panel"><div class="between"><h2>필터 판정 기록</h2>${button('run','전략 검증 '+icon(5),'link')}</div>
 <p class="sub">마지막 봉 시작 시점 · 신규 진입 가정 E</p>
 ${metricRow('기준 신호',({mom:'모멘텀',ema:'EMA',hold:'롱 유지',custom:'내 신호'})[cfg.mode]+' · '+(d>0?'롱':d<0?'숏':'중립'))}
 ${metricRow('판정 사유',why)}${metricRow('목표 규모',fmt(Math.abs(ratio)*cfg.size,1)+'%')}
 <p class="hint mt">해당 시각 이전에 이용 가능한 값으로 계산한 모의 판정입니다. 기존 보유 포지션은 고려하지 않습니다. 실시간 주문 신호로 사용하지 마세요.</p></section></div>`;
 document.querySelectorAll('.ticker').forEach(b=>b.onclick=()=>switchCoin(b.dataset.sym));
 setSeg('kind',i=>{kind=i;market()});setSeg('range',i=>{period=ranges[i];market()});
 $('run').onclick=()=>go(1);plot(a,series,kind===0,true)
}
const names={A:'기준 전략',B:'OI 증가',C:'계정 쏠림',D:'펀딩 부담',E:'세 조건 결합'};
function backtest(){
 let a=visible(symbol),min=day(a[0].t),hi=a.length-1;
 if(backStart>asOf||backStart<min)backStart=min;
 let lo=a.findIndex(p=>p.t>=Date.parse(backStart)),directions=dirs(a,cfg.mode,cfg.n,custom.get(symbol));
 let results=Object.keys(names).map(k=>simulate(a,directions,k,cfg,lo,hi));
 let r=results.find(x=>x.k===selected),base=results[0],sample=a.slice(lo);
 let field=lineMode?'losses':'curve',series=selected==='A'?[]:[{name:'A 기준 전략',color:'#8396af',v:base[field]}];
 series.push({name:r.k+' '+names[r.k],color:mint,v:r[field],fill:true,width:1.8});
 let choices=[['mom','모멘텀'],['ema','EMA 추세'],['hold','롱 유지']];
 if(custom.has(symbol))choices.push(['custom','내 신호 CSV']);
 let comparisons=syms().map(s=>{
  let history=visible(s);
  if(!history.length||history[0].t>sample[0].t||history.at(-1).t!==sample.at(-1).t||(cfg.mode==='custom'&&!custom.has(s)))return tr([s,'자료 부족','—','—','—','—','—']);
  let dr=dirs(history,cfg.mode,cfg.n,custom.get(s));
  let start=history.length-sample.length,end=history.length-1;
  if(cfg.mode==='custom'&&!history.slice(start).some(p=>custom.get(s).has(p.t)))return tr([s,'신호 없음','—','—','—','—','—']);
  let x=s===symbol?r:simulate(history,dr,selected,cfg,start,end);
  let baseline=s===symbol?base:simulate(history,dr,'A',cfg,start,end);
  return tr([s+(x.broke?' · 중단':''),pct(baseline.net),`<span class="${paint(x.net)}">${pct(x.net)}</span>`,fmt(100*(x.net-baseline.net))+'%p',pct(x.mdd),fmt(x.sharpe),x.entries])
 }).join('');
 let form=`<section class="panel"><form id="params">
 <div class="forms"><label>시작일 UTC<input id="start" type="date" min="${min}" max="${asOf}" value="${backStart}" required></label>
 <label>필터 적용${selectBox('policy',[['entry','신규 진입만'],['bar','매 봉 재판정']],cfg.policy)}</label>
 <label>신호 방식${selectBox('mode',choices,cfg.mode)}</label>${number('n','기준 봉 수',cfg.n,1,300,1)}
 ${number('cash','초기 자산 USDT',cfg.cash,1,1e9)}${number('size','목표 비중 %',cfg.size,0,100)}
 ${number('fee','편도 수수료 bp',cfg.fee,0,500)}${number('slip','편도 슬리피지 bp',cfg.slip,0,500)}
 <button class="primary" type="submit">다시 계산</button></div>
 <details><summary>필터 기준 조정 · OI &gt; ${cfg.oi}% &nbsp; / &nbsp; 롱 비중 &lt; ${cfg.cap}% &nbsp; / &nbsp; 지급 펀딩 ${cfg.reduce} · ${cfg.block}bp</summary>
 <div class="forms">${number('oi','OI 변화율 초과 %',cfg.oi,-99,500)}${number('cap','롱 비중 보류 %',cfg.cap,0,100)}${number('reduce','절반 축소 bp',cfg.reduce,0,1000)}${number('block','진입 보류 bp',cfg.block,0,1000)}</div>
 <p class="hint mt">모멘텀은 직전 확정 종가와 N봉 전 종가를 비교합니다. EMA는 N봉과 3N봉 지수평균을 비교합니다. 롱 유지와 직접 입력한 신호는 N을 사용하지 않습니다. 1bp = 0.01%.</p></details>
 </form></section>`;
 let rows=results.map(x=>`<tr class="click ${x.k===selected?'sel':''}" data-k="${x.k}"><td><button class="link">${x.k} &nbsp; ${names[x.k]}</button>${x.broke?' · 중단':''}</td><td class="${paint(x.net)}">${pct(x.net)}</td><td>${fmt(x.mdd*100)}%</td><td>${fmt(x.sharpe)}</td><td>${x.entries}</td><td>${pct(x.exposure,1,false)}</td><td>${fmt(x.fees)}</td><td>${fmt(x.fund)}</td><td>${x.miss}</td></tr>`).join('');
 let monthRows=[...new Set(Object.keys(r.months).map(m=>m.slice(0,4)))].map(y=>`<tr><td>${y}</td>`+Array.from({length:12},(_,i)=>{let v=r.months[y+'-'+String(i+1).padStart(2,'0')];return v==null?'<td>—</td>':heat(v-1,fmt((v-1)*100,1),.12)}).join('')+'</tr>').join('');
 let noCustom=cfg.mode==='custom'&&!sample.some(p=>custom.get(symbol).has(p.t));
 $('view').innerHTML=form+(r.broke||noCustom?`<div class="notice failure mt">${noCustom?'선택한 기간에 불러온 신호가 없습니다.':'자산이 소진돼 모의를 중단했습니다.'}</div>`:'')+
 `<div class="stats mt">${stat('순수익률 · '+selected,pct(r.net),fmt(r.eq)+' USDT',paint(r.net))}${stat('최대 낙폭',pct(r.mdd),'4시간 종가 기준','neg')}${stat('연환산 샤프',fmt(r.sharpe),'무위험 수익률 0%')}${stat('진입 횟수',fmt(r.entries,0),'노출 '+pct(r.exposure,1,false))}${stat('기준 대비',fmt((r.net-base.net)*100)+'%p','순수익률 차이',paint(r.net-base.net))}</div>
 <div class="grid mt"><section class="panel"><div class="between"><h2>성과 추이</h2>${segments('lineMode',['누적 수익률','낙폭'],lineMode)}</div>${legend(series)}${chartBox(true)}</section>
 <section class="panel"><div class="between"><h2>손익 분해</h2><span class="badge">${r.k} · ${names[r.k]}</span></div><p class="sub">단위 USDT · ${fmt(r.log.length,0)}개 봉</p>
 ${metricRow('가격 손익',fmt(r.gross))}${metricRow('수수료 + 슬리피지','−'+fmt(r.fees))}${metricRow('펀딩 손익',fmt(r.fund))}${metricRow('순손익',`<span class="${paint(r.net)}">${fmt(r.eq-r.initial)}</span>`)}
 <p class="hint mt">${cfg.policy==='entry'?'신규 진입만 판정합니다. 보유 중에는 같은 방향의 포지션을 유지하고, 진입을 보류하면 다음 봉에 다시 확인합니다.':'봉마다 목표를 다시 판정합니다. 기각되면 기존 포지션도 닫습니다.'}</p></section></div>
 <section class="panel mt"><div class="between mb"><h2>전략별 비교</h2><small>행을 눌러 그래프와 내역 전환 · 비용 단위 USDT</small></div>${table(['전략','순수익률','MDD','샤프','진입','노출','매매비용','펀딩손익','결측 보류'],rows)}
 <div class="hint mt">${backStart} ~ ${asOf} UTC · 이전 봉 신호 → 다음 시가 체결 가정 · 모의 결과이며 강제청산과 시장 충격은 반영하지 않습니다.</div></section>
 <section class="panel mt"><div class="between mb"><h2>코인별 동일 전략 비교 · ${selected}</h2><small>종목마다 같은 초기 자산으로 별도 계산</small></div>${table(['종목','기준 A','선택 '+selected,'기준 대비','MDD','샤프','진입'],comparisons)}
 <p class="hint mt">각 종목에서 독립적으로 계산한 결과입니다. 포트폴리오 수익률로 더할 수 없습니다. 직접 입력한 신호는 해당 코인의 파일이 있어야 합니다.</p></section>
 <section class="panel mt"><div class="between mb"><h2>월별 수익률 · ${selected}</h2><small>단위 % · 부분 월 포함</small></div>${table(['연도',...Array.from({length:12},(_,i)=>(i+1)+'월')],monthRows,'heat')}</section>
 <section class="panel mt"><h2>최근 판정 내역</h2>${table(['봉 시작 UTC','신호','목표 배수','판정','가격 손익','펀딩','비용','자산'],r.log.slice(-8).reverse().map(v=>tr([v[0].slice(0,16).replace('T',' '),v[1],v[2],v[3],...[7,8,9,10].map(i=>fmt(v[i]))])).join(''))}</section>`;
 $('params').onsubmit=e=>{e.preventDefault();let vals={mode:$('mode').value,policy:$('policy').value};for(let k of Object.keys(cfg))if(!(k in vals))vals[k]=read(k);if(vals.block<=vals.reduce)return notice('보류 기준을 축소 기준보다 크게 설정하세요.');Object.assign(cfg,vals);backStart=$('start').value;backtest()};
 document.querySelectorAll('[data-k]').forEach(el=>el.onclick=()=>{selected=el.dataset.k;backtest()});
 setSeg('lineMode',i=>{lineMode=i;backtest()});plot(sample,series,false,false,true);
 $('export').onclick=()=>save(`${symbol}_${selected}_${backStart}_${asOf}.csv`,['time_utc,side,target,reason,open,close,qty_during_bar,price_pnl,funding_pnl,fees_and_slip,equity,drawdown,'+Object.keys(cfg).join(','),...r.log.map(v=>[...v,...Object.values(cfg)].join(','))].join('\n'))
}
function heat(v,text,scale=1){
 return `<td style="background:rgba(${v<0?'238,87,113':'43,197,154'},${.04+Math.min(1,Math.abs(v/scale))*.43})">${text}</td>`
}
function risk(){
 let keys=['BTC',...syms().filter(s=>s!=='BTC')],a=keys.map(s=>visible(s).slice(-days*6-1));
 let entry=keys.map(s=>number('w'+s,s+' 명목금액',positions.get(s)??0)).join('');
 $('view').innerHTML=`<section class="panel"><div class="between mb"><h2>보유 포지션</h2><small>가상 예시 · USDT 단위 · 롱은 양수, 숏은 음수, 미보유는 0</small></div>
 <form id="riskForm"><div class="forms">${number('capital','계좌 순자산',riskCapital,1,1e9)}${entry}<label>분석 기간${selectBox('days',[7,30,60,90,180,365].map(i=>[i,i+'일']),days)}</label>
 <button type="submit" class="primary">위험 계산</button></div></form></section><div id="results"></div>`;
 $('riskForm').onsubmit=e=>{e.preventDefault();riskCapital=read('capital');days=+$('days').value;keys.forEach(s=>positions.set(s,read('w'+s)));risk()};
 $('export').disabled=true;
 let active=keys.filter((s,i)=>a[i].length===days*6+1&&a[i].at(-1).t===until()-H);
 let missing=keys.filter(s=>!active.includes(s));
 if(!active.includes('BTC')||missing.some(s=>positions.get(s))){
  $('results').innerHTML=`<div class="notice failure mt">${missing.join(', ')}의 공통 이력이 부족합니다. 기간을 줄이거나 기준일을 변경하세요. BTC가 아닌 종목은 명목금액을 0으로 바꿔 제외할 수 있습니다.</div>`;return
 }
 let weights=active.map(s=>positions.get(s)??0),gross=sum(weights.map(Math.abs)),v;
 try{v=portfolio(active.map(s=>a[keys.indexOf(s)]),weights,riskCapital)}catch(e){$('results').innerHTML=`<div class="notice failure mt">${e.message}</div>`;return}
 let matrix=active.map((s,i)=>`<tr><td>${s}</td>${v.corr[i].map(x=>heat(x,fmt(x))).join('')}</tr>`).join('');
 let detail=active.map((s,i)=>tr([s,fmt(weights[i],0),fmt(v.beta[i]),pct(v.assetVol[i],2,false),`<span class="progress"><b style="background:${colors[i%5]};width:${Math.min(100,100*Math.abs(v.rc[i]??0))}%"></b></span>${pct(v.rc[i],1,false)}`])).join('');
 let stress=sum(active.map((s,i)=>(shocks.get(s)??-10)*weights[i]/100));
 $('results').innerHTML=`<div class="stats mt">${stat('총 명목 노출',fmt(gross,0),fmt(gross/riskCapital)+' × 순자산')}${stat('BTC 환산 노출',fmt(v.exposure,0),'부호 포함 · USDT')}${stat('일간 변동성',pct(v.vol,2,false),'4h 공분산 기반')}${stat('1일 VaR 95%',fmt(v.var95),'과거 손실 · USDT')}${stat('하위 5% 평균 손실',fmt(v.es),'최악 '+Math.ceil(days*.05)+'일 평균')}</div>
 <div class="grid mt"><section class="panel"><div class="between mb"><h2>종목별 위험 기여도</h2>${button('iv','변동성 역수로 배분','link')}</div>${table(['종목','명목 USDT','BTC 베타','일 변동성','분산 기여율'],detail)}
 <p class="hint mt">버튼을 누르면 보유 종목의 방향과 총 명목금액을 유지하며 변동성이 큰 종목의 비중을 줄입니다. 음수 기여율은 헤지 효과를 뜻합니다.</p></section>
 <section class="panel"><h2 class="mb">수익률 상관관계</h2>${table(['',...active],matrix,'heat')}<p class="hint mt">${days*6}개 4시간 로그수익률 · +1에 가까울수록 같은 방향</p></section></div>
 <section class="panel mt"><div class="between mb"><h2>동시 가격 충격</h2><div class="flex">${button('down','동반 하락')}${button('up','동반 상승')}</div></div><div class="forms">${active.map(s=>number('shock'+s,s+' 변동률 %',shocks.get(s)??-10,-100,1000)).join('')}</div>
 <div class="divider"></div><div class="between"><div class="lead"><small>가상 손익</small><strong id="stressMoney"></strong><span id="stressPct"></span></div><span id="stressLeft"></span></div></section>
 <div class="notice mt">VaR는 현재 명목금액에 과거 UTC 일별 단순수익률을 적용한 손실 순위입니다. 짧은 기간일수록 추정이 불안정합니다. 음수 손실은 이익을 뜻합니다. 수수료·펀딩·장중 강제청산을 반영하지 않습니다. ${missing.length?'이력 부족으로 제외한 미보유 종목은 '+missing.join(', ')+'입니다.':''}</div>`;
 function stressUpdate(){
  for(let s of active){let input=$('shock'+s);if(!input.checkValidity()){input.reportValidity();$('stressMoney').textContent='—';$('stressLeft').textContent='';$('stressPct').textContent='';$('export').disabled=true;return}}
  active.forEach(s=>shocks.set(s,+$('shock'+s).value));stress=sum(active.map((s,i)=>shocks.get(s)*weights[i]/100));
  $('stressMoney').textContent=fmt(stress)+' USDT';$('stressMoney').className=paint(stress);$('stressPct').textContent=pct(stress/riskCapital);$('stressLeft').textContent='충격 후 순자산  '+fmt(stress+riskCapital)+' USDT';$('export').disabled=false
 }
 stressUpdate();
 active.forEach(s=>$('shock'+s).oninput=stressUpdate);
 for(let id of ['up','down'])$(id).onclick=()=>{active.forEach(s=>$('shock'+s).value=(id==='up'?1:-1)*(s==='BTC'?5:s==='ETH'?8:s==='SOL'?12:10));stressUpdate()};
 $('iv').onclick=()=>{if(!gross)return notice('보유 종목이 없습니다.');let inv=weights.map((w,i)=>Math.sign(w)/v.assetVol[i]),total=sum(inv.map(Math.abs));active.forEach((s,i)=>positions.set(s,+(gross*inv[i]/total).toFixed(2)));risk()};
 $('export').onclick=()=>save('risk_'+asOf+'.csv',['date_utc,days,equity,symbol,notional,beta_to_btc,daily_vol,variance_share,shock_pct,pnl,portfolio_vol,btc_exposure,var95,es95,'+active.map(s=>'corr_'+s).join(','),...active.map((s,i)=>[asOf,days,riskCapital,s,weights[i],v.beta[i],v.assetVol[i],v.rc[i],shocks.get(s),weights[i]*shocks.get(s)/100,v.vol,v.exposure,v.var95,v.es,...v.corr[i]].join(','))].join('\n'))
}
function manage(){
 let items=syms().map(s=>{let b=book.get(s);return tr([`<button data-open="${s}" class="link">${badge(s)} ${s}USDT</button>`,day(b[0].t),day(b.at(-1).t),fmt(b.length,0),b.filter(p=>p.oi==null).length,b.filter(p=>p.f==null).length,custom.has(s)?custom.get(s).size:'—',`<button data-save="${s}">${icon(4)} CSV</button>`])}).join('');
 $('view').innerHTML=`<section class="panel"><div class="between mb"><h2>4시간봉 데이터</h2><span class="badge">현재 선택 · ${symbol}</span></div>${table(['종목','시작 UTC','종료 UTC','봉 수','OI 결측','펀딩 입력 결측','내 신호 수','저장'],items)}<p class="hint mt">내장 자료는 바이낸스 USDⓈ-M 공개 아카이브에 기반합니다. 불러온 자료는 현재 탭의 메모리에서만 사용하며 새로고침하면 초기 상태로 돌아갑니다.</p></section>
 <div class="row2 mt"><section class="panel text"><h2>코인 추가 · 시세 교체</h2><p>다른 코인은 종목 기호를 입력하고 동일 형식의 전체 이력 CSV를 불러오세요. 같은 기호의 자료를 바꾸면 기존 신호도 초기화됩니다.</p>
 <form id="importMarket"><div class="controls"><label>기호 · USDT 제외<input id="sym" maxlength="18" pattern="[a-zA-Z0-9]{2,18}" required placeholder="예시  XRP"></label><label style="flex:2">시세 CSV<input id="marketfile" type="file" accept=".csv" required></label></div><button class="primary mt">시세 불러오기</button></form></section>
 <section class="panel text"><h2>내 봇의 목표 방향 불러오기</h2><p>각 봉 시작 시각의 목표 방향을 입력하세요. 1은 롱, −1은 숏, 0은 관망입니다. 보유 중이면 매 봉 방향을 반복합니다. 누락 시각은 0입니다.</p>
 <form id="importSignal"><div class="controls"><label>종목${selectBox('forCoin',syms().map(s=>[s,s]),symbol)}</label><label style="flex:2">신호 CSV<input type="file" accept=".csv" id="signals" required></label></div><div class="flex mt"><button class="primary">신호 적용</button><button type="button" id="example">신호 양식 저장</button></div></form></section></div>
 <section class="panel text mt"><h2>파일 형식</h2><p><code>${header}</code></p>
 <p>UTF-8, 쉼표 구분, 따옴표 없는 숫자, UTC 예시 <code>2025-01-01T00:00:00Z</code>. 과거부터 4시간 간격으로 정렬하며 최소 60개 봉이 필요합니다. 시가·고가·저가·종가·기초자산 거래량·USDT 거래대금·테이커 매수 수량은 해당 봉의 실현값입니다.</p>
 <p>OI 수량, 전체 롱 계정 비중(0~1), 상위 포지션 롱/숏 배수는 봉 시작 5분 전 관측값입니다. funding_8h는 그때까지 확정된 최근 8시간 환산율입니다. settled는 봉 시작 시각의 실제 정산률입니다. 0.01%는 0.0001로 씁니다. 미정산 봉은 settled를 비우며, 정산 누락과 구별할 수 없으므로 주의하세요. 누락된 파생 입력값은 공란으로 둡니다.</p>
 <p>신호 파일은 <code>time_utc,side</code> 두 열입니다. 양식은 전부 관망으로 저장됩니다. 각 시각 이후에 확정된 값으로 신호를 만들면 성과가 왜곡됩니다.</p></section>`;
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{tab=0;showLive=false;switchCoin(b.dataset.open)});
 document.querySelectorAll('[data-save]').forEach(b=>b.onclick=()=>{let s=b.dataset.save;save(s+'USDT_4h_all.csv',raw[s])});
 $('example').onclick=()=>{let s=$('forCoin').value;save(s+'_signals.csv',['time_utc,side',...book.get(s).map(p=>iso(p.t)+',0')].join('\n'))};
 async function load(id){let f=$(id).files[0];if(!f||f.size>16000000)throw Error('16MB 이하의 CSV를 선택해 주세요.');return await f.text()}
 $('importMarket').onsubmit=async e=>{e.preventDefault();try{
  let s=$('sym').value.toUpperCase().replace(/USDT$/,'');if(!/^[A-Z0-9]{2,18}$/.test(s))throw Error('기호는 영문과 숫자 2~18자로 입력하세요.');
  let text=(await load('marketfile')).replace(/^\uFEFF/,'').trim(),b=parseMarket(text);
  if(book.has(s)&&!confirm(s+' 자료를 현재 탭에서 교체할까요?'))return;
  raw[s]=text;book.set(s,b);custom.delete(s);positions.set(s,0);shocks.set(s,-10);asOf=day(b.at(-1).t);tab=0;showLive=false;switchCoin(s);notice(s+' 시세를 불러왔습니다.')
 }catch(e){notice(e.message)}};
 $('importSignal').onsubmit=async e=>{e.preventDefault();try{
  let s=$('forCoin').value,arr=signals(await load('signals'),book.get(s));custom.set(s,arr);cfg.mode='custom';backStart=day(Math.min(...arr.keys()));asOf=day(Math.max(...arr.keys()));selected='A';tab=1;switchCoin(s);notice('목표 방향을 적용했습니다. 누락된 시각은 관망입니다.')
 }catch(e){notice(e.message)}}
}
$('help').onclick=()=>{
 $('guide').innerHTML=`<div class="gHdr"><div class="between gTop"><h2>사용 설명서</h2>${button('dismiss','닫기')}</div>${guideJump()}</div><div class="text gBody">${beginnerGuide()}<details class="gTech"><summary>자세한 기술 설명 (화면별 계산 방법)</summary>
 <h3>주식 · X 인물 · 내 봇</h3><p>주식은 정규장 차트와 시간외 최근가의 출처와 시각을 따로 봅니다. 시장 분석에서 현물·무기한·만기 선물·옵션을 선택합니다. 주식과 옵션에는 지연과 결측이 있을 수 있습니다. 뉴스·매크로의 X 인물에서는 관련 보도와 직접 게시물을 구분합니다. 직접 스트림은 별도 X API 권한이 필요합니다. 내 봇은 기존 인증 대시보드에서만 자동 연결되며 이 검토판에서는 가린 기록을 선택해 볼 수 있습니다.</p><h3>뉴스·매크로</h3><p>뉴스 헤드라인을 누르면 원문이 열립니다. 경제 일정은 한국 시각으로 표시되며 FOMC 발표 시각은 추정입니다. 자산별 기준일과 출처를 확인하세요. PC 실행기 및 개인 링크에서 갱신되고, 단독 HTML에는 저장된 자료가 표시됩니다.</p>
 <h3>퀀트 랩</h3><p>국면과 보고서는 확정 4시간봉으로 계산합니다. 청산은 해당 화면을 연 동안 수신한 표본입니다. 최적화는 모의 배분만 바꾸며 성과 추적에 순자산 CSV를 넣으면 브라우저에서 분석합니다. 실제 주문은 없습니다.</p>
 <h3>마켓 보드 · 선물 검색</h3><p>실시간 탐색은 60초 간격으로 바이낸스 공개 통계를 조회합니다. 별표로 관심 종목을 고르고 종목명을 누르면 실시간 차트로 이동합니다. 기간 비교는 내장 종가로 최대 5개 종목의 상대 성과를 표시합니다. 실시간 자료와 기준일이 다릅니다.</p>
 <h3>팩터 분석 · 가상 변경</h3><p>기준과 변경 후의 부호 있는 USDT 금액을 입력하세요. BTC 시장 노출 중립 버튼은 변경안의 BTC 금액만 조정합니다. 모형의 추정 기준일, 비교 지수와 추정 기간을 함께 확인하세요. 선택한 거래는 실행되지 않습니다.</p>
 <h3>01 &nbsp; 시장 분석</h3><p>실시간 화면에서 위쪽 종목을 선택하고 간격 메뉴에서 1분~1개월 중 하나를 고르세요. 1m은 1분, 1M은 1개월입니다. 표시 봉 수는 별도로 바꿉니다. 실시간 테이커 비율은 선택한 봉을 따르고 OI 변화율과 과거 전략 검증은 4시간 기준입니다. ‘시세 메모’로 관측 시각과 지표를 클로드에 첨부할 수 있는 Markdown 파일에 저장합니다. 현재가와 표시가격은 서로 다를 수 있습니다. 시세는 WebSocket 우선이며 지연 시 REST로 조회합니다. 시각은 UTC이고 시스템 시계가 부정확하면 지연으로 표시될 수 있습니다. 과거 자료를 누르면 시세 연결을 끊고 기준일을 변경할 수 있습니다. 날짜는 UTC 마지막 봉까지 포함합니다. 종목 카드의 가격은 그날 종가, 등락률은 24시간 기준입니다. 과거 자료의 작은 그래프는 7일입니다. 파생 지표와 필터 판정은 마지막 봉의 시작을 기준으로 하므로 종가 시각보다 4시간 앞섭니다.</p>
 <h3>02 &nbsp; 전략 검증</h3><p>직전 N봉 모멘텀, EMA, 롱 유지 또는 직접 입력한 신호를 고릅니다. EMA는 3N개 봉 이후, 모멘텀은 N+1개 봉 이후부터 판정합니다. 설정을 바꾸면 ‘다시 계산’을 누르세요. A는 필터 없음, B는 OI 증가, C는 전체 계정 롱 쏠림 제한, D는 지급 방향 펀딩 부담, E는 B·C·D 결합입니다. 행을 눌러 전략별 결과를 확인합니다. 모든 기준값은 연구용 예시입니다.</p>
 <p>기본 설정은 신규 진입에만 필터를 적용합니다. 같은 방향 보유 중에는 수량을 유지하고, 방향이 바뀌면 기존 포지션을 청산합니다. 진입을 거른 뒤에는 다음 봉에서 다시 판단합니다. 매 봉 재판정 방식은 기각 시 보유 물량도 정리합니다. 시가에 목표가 바뀌면 직전 수량을 조정합니다. 변경 시점 순자산 × 목표 비중 × 방향 배수로 명목금액을 정합니다. 목표가 같으면 수량을 유지합니다. 정산 시각에 기존 수량 × 시가 × 실제 펀딩률을 차감하고 이후 재조정합니다. 마지막 봉 종가에 전량 정리합니다. 거래 비용은 매수·매도 명목금액에 각각 적용합니다. 진입 횟수는 무포지션에서 진입하거나 방향이 뒤집힌 횟수입니다.</p>
 <p>이전 연구의 한 봉 평균과 이 프로그램의 누적 손익은 계산 방식이 다릅니다. 설정을 고정한 뒤 2024~2025년과 2026년을 분리해 비교하세요. 2025-12-31을 먼저 기준일로 지정하고 이후 2026년을 볼 때 기준일을 복원한 다음 시작일을 2026-01-01로 바꾸세요. 연환산 샤프는 봉 수익률 평균 / 표준편차 × √2190입니다.</p>
 <h3>03 &nbsp; 위험 분석</h3><p>BTC 베타는 4시간 공분산을 BTC 분산으로 나눈 값입니다. 분산 기여율은 각 종목 가중치 × 공분산행렬과 가중치 곱의 해당 성분 / 전체 분산입니다. 일 변동성은 4시간 변동성에 √6을 곱한 근사값입니다. 시나리오는 자산별 충격률과 부호 있는 명목금액의 곱을 합산합니다.</p>
 <h3>04 &nbsp; 데이터와 보안</h3><p>자료는 컴퓨터 안에서 처리합니다. API 키나 계정 정보는 필요하지 않습니다. 파일 복사본을 가진 사람도 내장 자료를 볼 수 있습니다. CSV는 데이터 관리에서 불러오세요. 실시간 탭은 바이낸스 공개 시세에만 접속합니다. 시장 분석 실시간 또는 마켓 보드 실시간 탐색을 벗어나면 해당 연결을 중단합니다. 거래소 주문 기능은 없습니다.</p>
 <h3>참고한 공개 기능</h3><p>LSEG Workspace의 시세와 차트, QuantConnect의 성과 보고서, MSCI Barra PortfolioManager의 위험 기여도, BlackRock Aladdin Risk의 스트레스 분석을 참고했습니다. 이 프로그램은 독립 구현이며 해당 회사의 모델이나 유료 데이터는 포함하지 않습니다.</p></details></div>`;
 $('dismiss').onclick=()=>$('manual').close();
 document.querySelectorAll('#guide .gJump a').forEach(a=>a.onclick=e=>{e.preventDefault();$('g-'+a.dataset.g)?.scrollIntoView({behavior:'smooth',block:'start'})});
 $('manual').showModal();$('manual').scrollTop=0
};
render()
scheduleReports();
