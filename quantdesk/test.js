const assert=require('node:assert/strict'),fs=require('node:fs');
function close(a,b,t=1e-8){assert.ok(Math.abs(a-b)<t,`${a} != ${b}`)}
const p={o:100,c:100,t:Date.UTC(2024,0,1),f:0.0005,settled:null,share:.70,doi:.02};
let cfg={cash:1000,size:100,fee:5,slip:0,policy:'entry',cap:75,block:10,reduce:5,oi:0};
const arr=[p,{...p,t:p.t+H,c:110,share:.8},{...p,t:p.t+2*H,o:110,c:110,settled:.001}];
let test=simulate(arr,[1,1,0],'C',cfg,0,2);
close(test.eq,1097.85);close(test.fund,-1.1);close(test.fees,1.05);close(test.gross,100);
close(simulate(arr,[1,1,0],'C',{...cfg,policy:'bar'},0,2).eq,999);
close(simulate(arr,[-1,-1,0],'A',cfg,0,2).eq,900.05);
assert.equal(screen(p,1,'D',cfg)[0],.5);
assert.equal(screen(p,-1,'D',cfg)[0],-1);
assert.equal(screen({...p,f:-.001},-1,'D',cfg)[0],0);
assert.equal(screen({...p,share:.75},-1,'E',cfg)[0],0);
assert.equal(screen({...p,doi:null},1,'B',cfg)[0],0);
assert.equal(screen({...p,doi:0},1,'B',cfg)[0],0);
const datasets=['BTC','ETH','SOL'].map(s=>parseMarket(fs.readFileSync('data/'+fs.readdirSync('data').find(f=>f.startsWith(s+'USDT_4h_')),'utf8')));
for(let a of datasets){
 assert.equal(a.length,6402);
 let dr=dirs(a,'mom',6);
 let index=300;
 let mod=a.map((x,i)=>i<index?x:{...x,c:x.c*9});
 assert.equal(dirs(mod,'mom',6)[index],dr[index]);
 assert.equal(dirs(mod,'ema',6)[index],dirs(a,'ema',6)[index]);
 for(let policy of ['entry','bar'])for(let k of 'ABCDE'){
  let v=simulate(a,dr,k,{...cfg,policy,size:50,slip:2,cash:10000},12,a.length-1);
  close(v.eq,v.initial+v.gross+v.fund-v.fees);
  assert(!v.broke&&v.log.every(x=>Number.isFinite(x[10])));
  if(policy==='entry'&&k==='E')console.log(a.at(-1).c, v.net,v.mdd,v.entries);
 }
}
let sol=datasets[2];
close(simulate(sol,dirs(sol,'mom',6),'E',{...cfg,size:50,slip:2,cash:10000},12,sol.length-1).net,-0.5134610898958154);
let risk=portfolio(datasets.map(a=>a.slice(-361)),[3000,3000,3000],10000);
close(sum(risk.rc),1);close(risk.beta[0],1);close(risk.var95,553.47,.01);
let hedge=portfolio([datasets[0].slice(-361),datasets[0].slice(-361)],[500,-500],10000);
close(hedge.vol,0);close(hedge.exposure,0);
assert.throws(()=>signals('time_utc,side\n2024-01-01T00:00:00Z,4',datasets[2]));
assert.throws(()=>parseMarket(header+'\n2024-01-01T00:00:00Z,,'));
console.log('PASS');
