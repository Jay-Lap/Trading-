'use strict';
// All time stamps refer to bar open. Only completely observed returns up to the selected end.
const core=['BTC','ETH','SOL'],factorNames=['BTC 시장','알트 공통','모멘텀','종목 고유'];
const dot=(a,b)=>sum(a.map((v,i)=>v*b[i]));
function referencePanel(text){
 const lines=text.trim().split(/\r?\n/),keys=lines.shift().split(',').slice(1);
 const values=lines.map(s=>s.split(',').map(Number));
 if(keys.length<6||keys.some(s=>!/^[A-Z0-9]{2,18}$/.test(s))||new Set(keys).size!==keys.length||keys.some(k=>core.includes(k))||
    values.length<182||values.some(([t,...row],i)=>!Number.isSafeInteger(t)||t%H||(i&&values[i-1][0]+H!==t)||row.length!==keys.length||row.some(v=>!Number.isFinite(v)||v<=0)))throw Error('비교군의 종가와 4시간 간격을 확인하세요.');
 return {keys,values,first:values[0][0],last:values.at(-1)[0],at:t=>values[(t-values[0][0])/H]}
}
function factorFit(panel,history,end,n){
 if(n<42||!Number.isInteger(n)||end%H!==0)throw Error('최소 7일의 4시간 수익률이 필요합니다.');
 const start=end-n*H;
 if(start-180*H<panel.first||end>panel.last)throw Error('비교군 이력이 부족합니다. 기준일을 변경하거나 추정 기간을 줄여 주세요.');
 const groups=core.map(k=>history.get(k).filter(p=>p.t>=start&&p.t<=end));
 if(groups.some(a=>a.length!==n+1||a.some((p,i)=>p.t!==start+i*H)))throw Error('세 코인의 공통 이력이 부족합니다. 추정 기간을 줄이거나 기준일을 변경하세요.');
 const returns=groups.map(a=>a.slice(1).map((p,i)=>Math.log(p.c/a[i].c)));
 const raw=[returns[0],[],[]];
 for(let t=start+H;t<=end;t+=H){
  const c=panel.at(t),prev=panel.at(t-H),lag=panel.at(t-181*H);
  const rank=panel.keys.map((_,i)=>i+1).sort((i,j)=>prev[j]/lag[j]-prev[i]/lag[i]||i-j);
  const r=rank.map(j=>Math.log(c[j]/prev[j]));
  raw[1].push(avg(r));
  raw[2].push(avg(r.slice(0,3))-avg(r.slice(-3)));
 }
 // Sequentially orthogonalized, centered factors. Order is fixed.
 const factors=[],vars=[];
 for(let a of raw){
  let mu=avg(a),z=a.map(x=>x-mu);
  factors.forEach((f,j)=>{let b=cov(z,f)/vars[j];z=z.map((v,i)=>v-b*f[i])});
  let variance=cov(z,z);
  if(!Number.isFinite(variance)||variance<1e-16)throw Error('팩터 변동이 너무 작아 안정적으로 계산할 수 없습니다.');
  factors.push(z);vars.push(variance)
 }
 const beta=returns.map(r=>factors.map((f,j)=>cov(r,f)/vars[j]));
 beta[0]=[1,0,0];
 const total=returns.map(r=>cov(r,r)),specific=total.map((v,i)=>Math.max(0,v-sum(vars.map((x,j)=>x*beta[i][j]**2))));
 const fit=total.map((v,i)=>v?1-specific[i]/v:null);
 return {start,end,n,beta,vars,specific,fit,returns}
}
function attribute(model,pos,capital){
 const {vars,beta,specific,returns}=model;
 const exp=vars.map((_,j)=>dot(pos,beta.map(b=>b[j])));
 const pieces=vars.map((v,j)=>v*exp[j]**2);
 pieces.push(dot(specific,pos.map(p=>p*p)));
 const variance=sum(pieces),sig=Math.sqrt(variance*6)/capital;
 const shares=pieces.map(v=>variance>0?v/variance:null);
 const byAsset=pos.map((w,i)=>variance>0?w*(specific[i]*w+dot(beta[i],vars.map((v,j)=>v*exp[j])))/variance:null);
 const sample=sd(returns[0].map((_,t)=>dot(pos,returns.map(r=>r[t]))))*Math.sqrt(6)/capital;
 return {exp,shares,byAsset,sig,sample,variance,annual:sig*Math.sqrt(365)}
}
function riskCase(model,pos,capital,bench,shock){
 const result=attribute(model,pos,capital);
 const ref=bench==='btc'?[capital,0,0]:bench==='equal'?core.map(()=>capital/3):[0,0,0];
 const active=attribute(model,pos.map((x,i)=>x-ref[i]),capital);
 const stress=result.exp.map((v,i)=>v*shock[i]/100);
 return {...result,te:active.annual,stress,pnl:sum(stress),active}
}
