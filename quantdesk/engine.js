"use strict";
const H=14400000,DAY=6*H, header='time_utc,open,high,low,close,volume,quote_volume,taker_buy,oi_qty,long_share,top_ls,funding_8h,settled';
const sum=a=>a.reduce((s,v)=>s+v,0),avg=a=>sum(a)/a.length;
function cov(x,y){let a=avg(x),b=avg(y);return sum(x.map((v,i)=>(v-a)*(y[i]-b)))/(x.length-1)}
const sd=x=>Math.sqrt(cov(x,x)),iso=t=>new Date(t).toISOString().slice(0,19)+'Z',day=t=>iso(t).slice(0,10);
function rowsOf(text,head){
 let lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(lines.shift()!==head)throw Error('CSV의 헤더와 열 순서를 확인해 주세요.');
 if(!lines.length||lines.length>50000)throw Error('행 수는 1~50,000 사이여야 합니다.');
 return lines.map((l,i)=>{
  let a=l.split(',').map(x=>x.trim()),t=Date.parse(a[0]);
  if(a.length!==head.split(',').length||!Number.isFinite(t)||t%H||iso(t)!==a[0]||t<Date.UTC(2017,0,1)||t+H>Date.now())throw Error(`${i+2}행 UTC 시각, 열 수 또는 미완성 봉을 확인하세요.`);
  return [t,...a.slice(1).map(s=>{if(s==='')return null; if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)||!Number.isFinite(+s))throw Error(`${i+2}행 숫자 오류`);return +s})]
 })
}
function parseMarket(text){
 let a=rowsOf(text,header),prev;
 if(a.length<60)throw Error('최소 60개 봉이 필요합니다.');
 return a.map(([t,o,h,l,c,v,q,b,oi,share,top,f,settled],i)=>{
  if((i&&t!==prev.t+H)||!(l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&v>0&&q>0&&b!=null&&b>=0&&b<=v)||[oi,top].some(x=>x!=null&&x<=0)||(share!=null&&(share<0||share>1))||[f,settled].some(x=>x!=null&&Math.abs(x)>1))throw Error(`${i+2}행 가격·수량·비율 또는 4시간 간격 오류`);
  let p={t,o,h,l,c,v,q,b,oi,share,top,f,settled,buy:prev?prev.b/prev.v:null,doi:prev?.oi&&oi?oi/prev.oi-1:null};
  prev=p;return p
 })
}
function signals(text,bars){
 let map=new Map(bars.map(p=>[p.t,true])),s=new Map();
 for(let [t,d] of rowsOf(text,'time_utc,side')){
  if(s.has(t)||!map.has(t)||![-1,0,1].includes(d))throw Error('잘못된 시각, 중복 또는 신호입니다. −1, 0, 1을 사용하세요.');
  s.set(t,d)
 }
 return s
}
function ema(a,n){let v=a[0].c;return a.map(p=>(v+=(p.c-v)*2/(n+1)))}
function dirs(a,mode,n,custom){
 if(mode==='custom')return a.map(p=>custom?.get(p.t)??0);
 if(mode==='ema'){let m=ema(a,n),b=ema(a,n*3);return a.map((p,i)=>i>=3*n?Math.sign(m[i-1]-b[i-1]):0)}
 if(mode==='hold')return a.map(()=>1);
 return a.map((p,i)=>i>n?Math.sign(a[i-1].c-a[i-1-n].c):0)
}
function screen(p,d,k,cfg){
 if(!d)return [0,'신호 없음'];
 if(k==='B'||k==='E'){
  if(p.doi==null)return [0,'OI 결측'];
  if(p.doi<=cfg.oi/100)return [0,'OI 조건']
 }
 if(k==='C'||k==='E'){
  if(p.share==null)return [0,'계정 결측'];
  if(p.share>=cfg.cap/100)return [0,'계정 쏠림']
 }
 if(k==='D'||k==='E'){
  if(p.f==null)return [0,'펀딩 결측'];
  if(d*p.f>=cfg.block/1e4)return [0,'펀딩 보류'];
  if(d*p.f>=cfg.reduce/1e4)return [d/2,'펀딩 축소']
 }
 return [d,'통과']
}
// Constant quantity between target changes. Funding paid before each rebalance.
function simulate(a,directions,k,cfg,lo,hi){
 let initial=cfg.cash,eq=initial,peak=eq,mdd=0,qty=0,target=0,fees=0,fund=0,gross=0,entries=0,actions=0,exposed=0,miss=0,curve=[],losses=[],ret=[],log=[],broke=false,months={};
 let cost=(cfg.fee+cfg.slip)/1e4;
 for(let i=lo;i<=hi;i++){
  let p=a[i],start=eq,side=directions[i],[next,why]=screen(p,side,k,cfg);
  if(cfg.policy==='entry' && target && Math.sign(target)===side){
   next=target;why='보유 유지'
  }
  if(why.includes('결측'))miss++;
  let gap=qty?(p.o-a[i-1].c)*qty:0, funding=-qty*p.o*(p.settled??0);
  let before=eq+gap+funding;
  if(before<=0){broke=true; next=0}
  let newq=next===target?qty:next*cfg.size/100*Math.max(0,before)/p.o;
  if(next!==target)actions++;
  if(next&&Math.sign(next)!==Math.sign(target))entries++;
  if(next)exposed++;
  let turn=Math.abs(newq-qty)*p.o;
  if(i===hi&&newq!==0){turn+=Math.abs(newq)*p.c;actions++}
  let fee=turn*cost,pnl=gap+newq*(p.c-p.o);
  gross+=pnl;fund+=funding;fees+=fee;
  eq+=pnl+funding-fee;
  qty=newq;target=next;
  peak=Math.max(peak,eq);
  let dd=eq/peak-1; mdd=Math.min(mdd,dd);
  curve.push(eq/initial-1);losses.push(dd);ret.push(eq/start-1);
  let m=day(p.t).slice(0,7);months[m]=(months[m]??1)*(eq/start);
  log.push([iso(p.t),side,target,why,p.o,p.c,newq,pnl,funding,fee,eq,dd]);
  if(eq<=0||broke){broke=true;break}
 }
 let vol=ret.length>1?sd(ret):0;
 return {k,initial,eq,gross,fees,fund,entries,actions,miss,curve,losses,log,months,mdd,broke,net:eq/initial-1,exposure:exposed/ret.length,sharpe:vol>1e-12?avg(ret)/vol*Math.sqrt(365*6):null}
}
function portfolio(series,positions,equity){
 let n=series[0].length-1;
 if(n<12||n%6||series.some(s=>s.length!==n+1||s.some((v,i)=>v.t!==series[0][i].t)))throw Error('같은 시각의 4시간봉이 부족합니다. 기준일이나 기간을 조정하세요.');
 let r=series.map(a=>a.slice(1).map((p,i)=>Math.log(p.c/a[i].c)));
 let V=r.map(x=>r.map(y=>cov(x,y)));
 if(V.some((v,i)=>v[i]<=0))throw Error('가격 변동이 없는 종목이 있습니다.');
 let corr=V.map((v,i)=>v.map((c,j)=>c/Math.sqrt(V[i][i]*V[j][j])));
 let beta=V.map(v=>v[0]/V[0][0]);
 let part=V.map((v,i)=>positions[i]*sum(v.map((x,j)=>x*positions[j]))),variance=Math.max(0,sum(part));
 let pnl=[];
 for(let i=6;i<=n;i+=6)pnl.push(sum(series.map((a,j)=>positions[j]*(a[i].c/a[i-6].c-1))));
 pnl.sort((a,b)=>a-b);
 let cut=Math.ceil(pnl.length*0.05);
 return {corr,beta,rc:part.map(x=>variance?x/variance:null),exposure:sum(positions.map((x,i)=>x*beta[i])),vol:Math.sqrt(variance*6)/equity,assetVol:V.map((v,i)=>Math.sqrt(v[i]*6)),var95:-pnl[cut-1],es:-avg(pnl.slice(0,cut)),days:pnl.length}
}
