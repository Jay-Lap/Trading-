// node -e "...vm.runInThisContext(radar.js + test_radar.js)" (see test/quantdesk.test.js)
const assert=require('node:assert/strict');
const H4=14400000,rows=n=>Array.from({length:n},(_,i)=>[i*H4,0,0,0,String(100*Math.exp(0.01*Math.sin(i)+0.001*i))]);
const a=logReturns(rows(200));
assert.equal(a.size,199);
const twice=new Map([...a].map(([k,v])=>[k,2*v]));
const p=pairStats(a,twice,180);
assert.ok(Math.abs(p.rho-1)<1e-12&&Math.abs(p.beta-2)<1e-12&&p.n===180);
const neg=new Map([...a].map(([k,v])=>[k,-v]));
assert.ok(Math.abs(pairStats(a,neg,600).rho+1)<1e-12);
assert.equal(pairStats(a,new Map([...a].slice(0,10)),180),null); // too few shared points
assert.equal(heatColor(null),'transparent');
console.log('radar PASS');
