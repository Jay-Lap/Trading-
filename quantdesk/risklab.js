'use strict';
const lab={date:'',n:60,capital:10000,current:[3000,3000,3000],plan:[3000,3000,1500],shock:[-5,-3,-2],bench:'btc'};
function factorPage3(){
 const last=day(Math.min(refs.last,...core.map(s=>book.get(s).at(-1).t)));
 const first=day(Math.max(refs.first+180*H,...core.map(s=>book.get(s)[0].t)));
 if(!lab.date||lab.date>last)lab.date=last;
 $('toolbar').innerHTML=`<div class="flex"><h1>팩터 분석</h1><span class="tag">3요인 모형 · 과거 자료</span></div><div class="tools"><small>기준일 UTC</small><input type="date" id="factorDate" aria-label="팩터 기준일" value="${lab.date}" min="${first}" max="${last}">${selectBox('factorWindow',[14,30,60,90,180,365].map(n=>[n,n+'일 추정']),lab.n)}${button('export',icon(4)+'분석 CSV')}</div>`;
 $('view').innerHTML=`<div class="grid labLayout"><div class="panel labInputs">
 <div class="between"><h2>가상 포트폴리오</h2><span class="badge">USDT</span></div>
 <p class="sub">롱은 양수, 숏은 음수 · 주문 전송 없음</p>
 <div class="forms mt">${number('labCapital','순자산',lab.capital,1,1e9)}<label>비교 지수${selectBox('bench',[['btc','BTC 100%'],['equal','3종 동일 비중'],['cash','현금 100%']],lab.bench)}</label></div>
 <div class="positionGrid"><small>종목</small><small>기준 금액</small><small>변경 후</small>${core.map((s,i)=>`<div class="coin">${badge(s)}${s}</div>${['cur','plan'].map((id,j)=>`<input type="number" id="${id+i}" value="${(j?lab.plan:lab.current)[i]}" aria-label="${s} ${j?'변경 후':'기준 금액'}" step="any" required min="-1000000000" max="1000000000">`).join('')}`).join('')}</div>
 <div class="between">${button('copyLab','기준과 동일하게','link')}${button('readRisk','위험 분석 금액 가져오기','link')}</div>
 <button class="primary wide mt" id="hedge">변경안 BTC 시장 노출 중립화</button>
 <p class="hint mt">변경안의 BTC 금액을 조정해 추정한 시장 베타를 0에 가깝게 만듭니다. 총 명목금액과 잔여 위험도 확인하세요.</p>
 </div><div id="labSummary"></div></div>
 <div id="labDetail"></div>
 <section class="panel mt"><div class="between mb"><h2>팩터 충격 시뮬레이션</h2><div class="flex">${button('bear','동반 하락')}${button('unwind','모멘텀 반전')}${button('rally','반등')}</div></div>
 <div class="forms">${factorNames.slice(0,3).map((s,i)=>number('fs'+i,s+' 충격 %',lab.shock[i],-100,100)).join('')}</div>
 <div id="stressLab"></div></section>
 <section class="panel text mt"><h2>모형을 읽는 법</h2><p>4시간 로그수익률을 BTC 시장, 알트 공통, 모멘텀 순으로 분리한 독립 연구 모형입니다. BTC 요인을 먼저 설명하므로 요인의 순서를 바꾸면 기여율도 바뀝니다. 기여율은 전체 분산에서 차지하는 비중이며 예상 수익률을 뜻하지 않습니다.</p>
 <details><summary>비교군 · 모멘텀 · 추적오차 계산 방법</summary><p>비교군은 ${refs.keys.join(' · ')} 10개입니다. 알트 요인은 동일가중 평균에서 BTC 영향을 제거합니다. 직전 봉까지 30일 성과를 기준으로 상위 3개 평균에서 하위 3개 평균을 뺀 뒤 두 선행 요인을 제거한 값이 모멘텀입니다. 모든 회귀에는 상수항을 반영합니다.</p><p>자산별 잔차는 서로 무상관으로 가정합니다. 모형 일 변동성과 실제 표본 일 변동성의 차이는 이 가정의 영향입니다. 각 변동성은 4시간 기준에 √6을 곱합니다. 연 추적오차는 포트폴리오와 비교 지수의 비중 차이에 모형을 적용한 일 변동성 × √365입니다. 비교 지수는 순자산 기준입니다.</p><p>선택한 기간의 표본 추정치이며 비교군은 고정돼 있습니다. 충격 손익은 팩터 노출액과 가상 충격의 곱을 합한 선형 근사치입니다. 개별 종목 돌발 변동, 비용과 강제청산은 제외됩니다. MSCI의 공식 모델이나 라이선스 데이터는 사용하지 않았습니다.</p></details></section>`;
 let model=null,cacheKey='';
 function calculate(){
  $('export').disabled=true;$('hedge').disabled=true;
  try{
   if(!$('factorDate').value||!$('factorDate').checkValidity())throw Error('기준일과 자료 기간을 확인하세요.');
   for(let el of $('view').querySelectorAll('input'))if(!el.checkValidity())throw Error('금액과 충격률의 입력 범위를 확인하세요.');
   lab.n=+$('factorWindow').value;lab.date=$('factorDate').value;
   lab.capital=+$('labCapital').value;lab.bench=$('bench').value;
   lab.current=core.map((s,i)=>+$('cur'+i).value);lab.plan=core.map((s,i)=>+$('plan'+i).value);
   lab.shock=core.map((s,i)=>+$('fs'+i).value);
   let key=lab.n+'/'+lab.date;
   if(cacheKey!==key){model=factorFit(refs,book,Date.parse(lab.date)+DAY-H,lab.n*6);cacheKey=key}
   const [a,b]=[lab.current,lab.plan].map(pos=>riskCase(model,pos,lab.capital,lab.bench,lab.shock));
   const dollar=x=>fmt(Math.abs(x)<.5?0:x,0),percent=x=>pct(x,2,false),diff=(x,y)=>((y-x)>0?'+':'')+fmt(100*(y-x),2)+'%p';
   const card=(name,x,y,format,delta)=>`<div class="panel"><small>${name}</small><strong>${format(y)}</strong><small>기준 ${format(x)} &nbsp; <span class="blue">${delta}</span></small></div>`;
   const row=(name,x,y,f=dollar)=>tr([name,f(x),f(y)]);
   const total=pos=>sum(pos.map(Math.abs));
   let offset=0;
   const stops=b.shares.map((s,i)=>{let x=offset;offset+=100*(s??0);return colors[i]+' '+x+'% '+offset+'%'}).join(',');
   const ring=b.variance?`conic-gradient(${stops})`:'#25303e';
   const common=b.variance?1-b.shares[3]:null;
   $('labSummary').innerHTML=`<div class="stats">${card('변경 후 일 변동성',a.sig,b.sig,percent,diff(a.sig,b.sig))}${card('연 추적오차',a.te,b.te,percent,diff(a.te,b.te))}${card('BTC 환산 노출 · USDT',a.exp[0],b.exp[0],dollar,fmt(b.exp[0]-a.exp[0],0))}</div>
   <div class="panel mt"><div class="between"><h2>분산 기여도</h2><span class="tag">${model.n}개 수익률 · 4H</span></div>
   <div class="attribution"><div class="ring" style="background:${ring}"><div><small>변경 후 공통 요인</small><strong>${pct(common,1,false)}</strong></div></div>
   <div>${table(['요인','기준','변경 후','차이'],factorNames.map((f,i)=>tr([`<i class="pill" style="background:${colors[i]}"></i>${f}`,pct(a.shares[i],2,false),pct(b.shares[i],2,false),!a.variance||!b.variance?'—':diff(a.shares[i],b.shares[i])])).join(''))}</div></div>
   <div class="between"><small>변경 후 표본 일 변동성 ${percent(b.sample)}</small><small>총 명목 ${dollar(total(lab.current))} → ${dollar(total(lab.plan))} USDT</small></div></div>`;
   let rows=core.map((s,i)=>tr([s,...model.beta[i].map(x=>fmt(x,3)),pct(model.fit[i],1,false),pct(a.byAsset[i],1,false),pct(b.byAsset[i],1,false)])).join('');
   const bound=Math.max(1,...a.exp.map(Math.abs),...b.exp.map(Math.abs));
   const bar=v=>`<div class="expTrack"><b style="background:${v<0?red:mint};width:${Math.abs(v)/bound*50}%;left:${v<0?50+v/bound*50:50}%"></b></div>`;
   $('labDetail').innerHTML=`<div class="grid mt labTables"><section class="panel"><div class="between mb"><h2>종목별 민감도와 위험 기여율</h2><small>각 요인에 대한 회귀계수</small></div>
   ${table(['종목','시장 β','알트 β','모멘텀 β','설명력 R²','기준 기여','변경 기여'],rows)}
   <p class="hint mt">시장 β는 BTC 요인 1% 변동 시 종목의 예상 변동률을 나타냅니다. 기여율이 음수이면 전체 위험을 줄이는 방향입니다.</p></section>
   <section class="panel"><div class="between mb"><h2>요인 노출액</h2><small>USDT</small></div>${table(['요인','기준','변경 후'],factorNames.slice(0,3).map((f,i)=>tr([f,dollar(a.exp[i]),dollar(b.exp[i])+bar(b.exp[i])])).join(''))}</section></div>`;
   $('stressLab').innerHTML=`<div class="divider"></div><div class="between"><div class="lead"><small>기준 손익</small><strong class="${paint(a.pnl)}">${fmt(a.pnl)}</strong><small>→ 변경 후</small><strong class="${paint(b.pnl)}">${fmt(b.pnl)} USDT</strong></div><span>차이 &nbsp; ${fmt(b.pnl-a.pnl)} USDT</span></div>
   <p class="hint mt">변경 후 손익 분해 &nbsp; ${b.stress.map((x,i)=>factorNames[i]+' '+fmt(x)).join(' &nbsp; · &nbsp; ')} USDT &nbsp; / &nbsp; 종목 고유 충격 제외</p>`;
   $('hedge').disabled=false;$('export').disabled=false;
   $('export').onclick=()=>{
    const lines=[['date_utc','lookback_days','equity','benchmark','metric','before','after']];
    const add=(k,x,y)=>lines.push([lab.date,lab.n,lab.capital,lab.bench,k,x,y]);
    for(let key of ['sig','sample','te','annual','pnl'])add(key,a[key],b[key]);
    core.forEach((s,i)=>{
     add('position_'+s,lab.current[i],lab.plan[i]);add('variance_share_'+s,a.byAsset[i],b.byAsset[i]);
     add('R2_'+s,model.fit[i],model.fit[i]);model.beta[i].forEach((x,j)=>add('beta_'+s+'_'+j,x,x))
    });
    ['market','alt','momentum','specific'].forEach((f,i)=>{
     add(f+'_share',a.shares[i],b.shares[i]);if(i<3){add(f+'_exposure',a.exp[i],b.exp[i]);add(f+'_shock_pct',lab.shock[i],lab.shock[i]);add(f+'_pnl',a.stress[i],b.stress[i])}
    });
    save('factor_'+lab.date+'.csv',lines.map(r=>r.join(',')).join('\n'))
   }
  }catch(e){
   $('labSummary').innerHTML='<div class="notice failure"></div>';$('labSummary').firstChild.textContent=e.message;
   $('labDetail').innerHTML='';$('stressLab').innerHTML=''
  }
 }
 $('factorDate').onchange=$('factorWindow').onchange=calculate;
 $('view').oninput=calculate;
 $('copyLab').onclick=()=>{core.forEach((s,i)=>$('plan'+i).value=$('cur'+i).value);calculate()};
 $('readRisk').onclick=()=>{core.forEach((s,i)=>$('plan'+i).value=$('cur'+i).value=positions.get(s)||0);$('labCapital').value=riskCapital;calculate();notice('BTC·ETH·SOL 기준 금액과 순자산을 가져왔습니다.')};
 $('hedge').onclick=()=>{$('plan0').value=(-(lab.plan[1]*model.beta[1][0]+lab.plan[2]*model.beta[2][0])/model.beta[0][0]).toFixed(2);calculate()};
 for(let [id,x] of Object.entries({bear:[-5,-3,-2],unwind:[0,0,-8],rally:[5,3,2]}))$(id).onclick=()=>{x.forEach((v,i)=>$('fs'+i).value=v);calculate()};
 calculate()
}
