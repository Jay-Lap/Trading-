'use strict';
// Bloomberg-style command line: type a ticker or a function code and press Enter. '/' focuses it.
const CMD_FUNCS=[[/^(BOT|내봇|봇)$/,()=>go(9),'내 봇'],[/^(RISK|PORT|위험)$/,()=>go(2),'위험 분석'],[/^(FA|FAC|FACTOR|BARRA|팩터)$/,()=>{bx.mode=0;go(5)},'팩터 분석'],
 [/^(N|NEWS|ECO|뉴스|매크로)$/,()=>go(6),'뉴스·매크로'],[/^(BOARD|MKT|MOST|보드)$/,()=>go(4),'마켓 보드'],[/^(LAB|QUANT|퀀트)$/,()=>go(7),'퀀트 랩'],
 [/^(RADAR|OMON|DVOL|레이더|옵션)$/,()=>{qd.idx=4;go(7)},'파생 레이더'],[/^(BT|BACKTEST|TEST|검증)$/,()=>go(1),'전략 검증'],[/^(DATA|데이터)$/,()=>go(3),'데이터 관리'],
 [/^(GP|LIVE|CHART|차트|시장)$/,()=>go(0),'시장 분석'],[/^(EQS|STOCK|STOCKS|주식)$/,()=>go(8),'주식']];
const CMD_COINS=new Set(['BTC','ETH','SOL','BNB','XRP','DOGE','ADA','AVAX','LINK','DOT','TRX','LTC','BCH','SUI','TON','NEAR','APT','ARB','OP','PEPE','SHIB','WIF','HYPE','ENA','TAO','AAVE','UNI','FIL','ATOM','INJ','SEI','TIA','ZEC','ETC','XLM','HBAR','ONDO','WLD','JUP','FET']);
function runCommand(raw){
 let q=String(raw||'').trim().toUpperCase().replace(/\s*<?GO>?$/,'').replace(/USDT$/,'');
 if(!q)return false;
 let kind='';
 const m=q.match(/^(.+?)\s+(EQUITY|EQ|US|KS|KQ|주식|CRYPTO|CURNCY|C|코인)$/);
 if(m){q=m[1];kind=/^(CRYPTO|CURNCY|C|코인)$/.test(m[2])?'coin':'stock'}
 for(const [re,fn,label] of CMD_FUNCS)if(re.test(q)){fn();notice(label);return true}
 const stockKey=securityMap.has(q)?q:securityMap.has(q+'.KS')?q+'.KS':securityMap.has(q+'.KQ')?q+'.KQ':securityDB.rows.find(r=>r[1]===raw.trim())?.[0];
 const coinOk=/^[A-Z0-9]{2,12}$/.test(q)&&(CMD_COINS.has(q)||bx.model?.coins?.some(c=>c.s===q+'USDT'));
 if(kind!=='stock'&&(coinOk||(kind==='coin'&&/^[A-Z0-9]{2,12}$/.test(q)))){coinMarket=0;liveSymbol=q;go(0);notice(q+' 무기한 선물');return true}
 if(stockKey){stockState.symbol=stockKey;go(8);notice(isKR(stockKey)?securityMap.get(stockKey)[1]:stockKey);return true}
 notice('찾을 수 없는 명령입니다. 예: SOL, AAPL, 005930, 삼성전자, BOT, RISK, FA, NEWS, RADAR');return false
}
(function(){
 const line=document.querySelector('.rightline');if(!line)return;
 line.insertAdjacentHTML('afterbegin','<form id="cmdForm" class="cmd" role="search"><input id="cmd" autocomplete="off" spellcheck="false" placeholder="명령 · SOL · AAPL · RISK" aria-label="명령어 입력 (슬래시 키로 이동)"></form>');
 if(innerWidth<600)$('cmd').placeholder='명령 SOL·AAPL';
 $('cmdForm').onsubmit=e=>{e.preventDefault();if(runCommand($('cmd').value)){$('cmd').value='';$('cmd').blur()}};
 document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')){e.preventDefault();$('cmd').focus()}if(e.key==='Escape'&&document.activeElement===$('cmd'))$('cmd').blur()});
})();
