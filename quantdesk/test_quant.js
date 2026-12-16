const assert=require('node:assert/strict'),fs=require('node:fs');
const exchangeNow=()=>Date.now(),fresh=t=>Math.abs(t-exchangeNow())<120000;
const series=['BTC','ETH','SOL'].map(s=>parseMarket(fs.readFileSync('data/'+fs.readdirSync('data').find(f=>f.startsWith(s+'USDT_4h_')),'utf8')).slice(-600));
const o={s:'SOLUSDT',S:'SELL',l:'3',ap:'100.1',T:Date.now()};
assert.equal(forceEvent({e:'forceOrder',o}).dir,'롱');
assert.equal(forceEvent({e:'forceOrder',o:{...o,S:'BUY'}}).dir,'숏');
assert.equal(forceEvent({e:'forceOrder',o:{...o,T:1}}),null);
assert.equal(forceEvent({e:'forceOrder',o:{...o,s:'<script>'}}),null);
const r=series[2];
for(let plan of [0,1])for(let cap of [1/3,.5,1]){
 let w=allocation(series,cap,plan);
 assert(Math.abs(sum(w)-1)<1e-9);
 assert(w.every(x=>x>=0&&x<=cap))
}
assert.throws(()=>allocation(series,.3,0));
const p=performanceWindow(equityCsv('time_utc,equity\n2026-01-01T04:00:00Z,10000\n2026-01-01T08:00:00Z,8000\n2026-01-01T12:00:00Z,9000'));
assert(Math.abs(p.now+.1)<1e-9&&Math.abs(p.mdd+.2)<1e-9);
assert.throws(()=>equityCsv('time_utc,equity\n2026-01-01T04:00:00Z,10000\n2026-01-01T08:00:00Z,8000\n2026-01-01T16:00:00Z,9000'));
const m=directionModel(r);
assert(m.cut===431&&m.n===108&&m.score>0&&m.score<1);
assert.equal(directionModel(r.slice(-200)),null);
for(let dir of [-1,0,1]){
 let x=r.map((p,i)=>({c:900+i*dir,h:901+i*dir,l:899+i*dir}));
 assert.equal(analyseRegime(x).dir,dir)
}
console.log('QuantDesk 1.4 PASS')
