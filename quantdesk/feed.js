'use strict';
// Age is checked against the exchange clock. Network retry timers use the local monotonic clock.
const feedTimer=()=>performance.now();
let clockSync=null,timeSample=null,blockedUntil=0;
const exchangeNow=()=>Date.now()+(timeSample?.offset??0);
const fresh=(t,seconds)=>Number.isFinite(t)&&t>0&&exchangeNow()-t<=seconds*1000&&exchangeNow()-t>=-10000;
const waitLimit=()=>Math.max(0,Math.ceil((blockedUntil-feedTimer())/1000));
function networkReason(e){
 if(!navigator.onLine)return '인터넷 연결 끊김';
 if(waitLimit())return '바이낸스 요청 제한 · '+waitLimit()+'초 후 재시도';
 if(e?.name==='AbortError')return '바이낸스 응답 시간 초과';
 if(e?.status===451||e?.status===403)return '바이낸스가 요청을 거절했습니다 (HTTP '+e.status+'). 서비스 이용 가능 지역과 접속 환경을 확인하세요.';
 if(e?.status===502)return '시세 서버가 바이낸스 응답을 받지 못했습니다.';
 if(e?.status===400)return '잘못된 요청입니다. 종목 기호와 상장 여부를 확인하세요.';
 if(e?.status)return '바이낸스 HTTP '+e.status;
 if(e?.message==='stale')return '거래소 응답의 시세 시각이 오래되었습니다.';
 if(e?.message==='empty')return '유효한 시세가 없습니다.';
 return '시세 연결 실패 · GPT 파일 미리보기라면 개인 실행 링크 또는 다운로드한 HTML을 Chrome이나 Edge에서 열어 주세요.'
}
async function publicData(path,signal){
 if(waitLimit())throw new Error('waiting');
 const r=await fetch((path.startsWith('/api/v3/')?'https://api.binance.com':'https://fapi.binance.com')+path,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
 if(r.status===429||r.status===418)blockedUntil=Math.max(blockedUntil,feedTimer()+Math.max(60,+r.headers.get('retry-after')||0)*1000);
 if(!r.ok)throw Object.assign(Error('Binance'),{status:r.status});
 return r.json()
}
function syncClock(force=false){
 if(clockSync)return clockSync;
 if(!force&&timeSample&&feedTimer()-timeSample.checked<300000&&Math.abs(Date.now()-timeSample.wall-(feedTimer()-timeSample.checked))<1500)return Promise.resolve();
 const ctrl=new AbortController(),started=feedTimer(),timeout=setTimeout(()=>ctrl.abort(),3600);
 clockSync=publicData('/fapi/v1/time',ctrl.signal).then(r=>{
  const checked=feedTimer(),elapsed=checked-started,wall=Date.now();
  if(Number.isSafeInteger(r.serverTime)&&r.serverTime>1500000000000&&elapsed<=3600)
   timeSample={offset:r.serverTime+elapsed/2-wall,checked,wall}
 }).catch(()=>{}).finally(()=>{clearTimeout(timeout);clockSync=null});
 return clockSync
}
function clockLabel(){
 if(!timeSample)return '기기 시각 기준';
 return Math.abs(timeSample.offset)>3000?'서버 시각 보정 '+Math.round(timeSample.offset/1000)+'초':'서버 시각 동기화'
}
function resumeFeed(fn){
 const resume=()=>{if(!document.hidden)fn()};
 window.addEventListener('online',resume);document.addEventListener('visibilitychange',resume);
 return ()=>{window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume)}
}
