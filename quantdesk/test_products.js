// node test_products.js
const {sessionBars,quoteNumber}=require('node:vm').runInNewContext(
 require('node:fs').readFileSync(__dirname+'/products.js','utf8')+'\n;({sessionBars,quoteNumber})',
 {intervals:{}}
);
const assert=require('node:assert/strict');
let rawMinutes=[];
for(let start of [0,86400000]){
 for(let i=0;i<390;i++)rawMinutes.push([start+i*60000,10+i,13+i,9+i,11+i,1,start])
}
for(let length of [1,2,3,5,10,15,20,30,45,60,90,120,180,240]){
 const result=sessionBars(rawMinutes,length*60000);
 assert.equal(result.length,2*Math.ceil(390/length));
 assert.equal(result.reduce((s,b)=>s+b.v,0),780);
 assert.equal(result.at(-1).c,400);
 assert.equal(result[Math.ceil(390/length)].o,10);
 assert.equal(result[0].h,12+length);
 assert.equal(result[0].l,9)
}
assert.equal(quoteNumber(174000,'KRW'),'174,000');
assert.equal(quoteNumber(327.68,'USD'),'327.68');
assert.equal(quoteNumber(1.0123,'USD'),'1.0123');
console.log('14 intraday frames, OHLCV, session boundaries and quote precision OK');
