const fs=require('fs'), assert=require('assert/strict');
const reference=referencePanel(fs.readFileSync('reference.csv','utf8'));
const books=new Map(core.map(s=>[s,parseMarket(fs.readFileSync('data/'+fs.readdirSync('data').find(f=>f.startsWith(s+'USDT_4h_')),'utf8'))]));
let end=Date.parse('2026-11-30T20:00:00Z');
let m=factorFit(reference,books,end,360);
const initial=[3000,3000,3000],plan=[3000,3000,1500];
let pre=riskCase(m,initial,10000,'btc',[-5,-3,-2]),post=riskCase(m,plan,10000,'btc',[-5,-3,-2]);
const close=(x,y)=>assert(Math.abs(x-y)<1e-9,[x,y]);
for(let w of [pre,post]){close(sum(w.shares),1);close(sum(w.byAsset),1)}
close(m.beta[0][0],1);close(m.beta[0][1],0);close(m.beta[0][2],0);
close(riskCase(m,[10000,0,0],10000,'btc',[1,2,3]).te,0)
close(attribute(m,[0,0,0],10000).sig,0)
close(attribute(m,[plan[0]-post.exp[0],3000,1500],10000).exp[0],0);
for(let days of [14,30,60,90,180,365]){
 let model=factorFit(reference,books,end,days*6)
 let a=attribute(model,[-2000,3000,4000],12000)
 close(sum(a.shares),1);close(sum(a.byAsset),1);
}
assert.throws(()=>factorFit(reference,books,end+H,360))
assert.throws(()=>factorFit(reference,books,end,30))
console.log(JSON.stringify({beta:m.beta,spec:m.specific,vars:m.vars,pre,post}))
