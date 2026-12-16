/** Invoked only after the existing dashboard's authentication & GET checks. */
import zlib from 'node:zlib';
let pageGz=null; // the page is static per companion process: compress once (5MB -> ~1MB)
const forbidden=new Set(['extra','api','health','classic','js','bapi','intel','stocks','market','profile','social','public','setup','robots.txt']);
function pathSetting(key, fallback){
 const v=process.env[key]||fallback;
 if(!v)return '';
 if(!/^\/[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(v)||forbidden.has(v.slice(1)))throw Error('Invalid dashboard slug');
 return v
}
const priceRequest=/^\/public\/(?:api\/v3\/(?:ticker\/24hr|klines)|fapi\/v1\/(?:time|exchangeInfo|ticker\/24hr|premiumIndex|klines)|futures\/data\/(?:openInterestHist|globalLongShortAccountRatio|topLongShortPositionRatio))$/;
const auxRequest=/^\/(?:extra\/(?:sentiment|scanner|truth|options\/(?:BTC|ETH)|barra\/(?:model|stress))|market\/(?:contracts|board\/[A-Za-z0-9.,:-]{1,600}|(?:chart|quote|crypto|chain|krx)\/[A-Za-z0-9._=-]{1,48}\/[A-Za-z0-9]{1,10})|intel\/(?:news|events|funds|world)|social|profile\/[a-zA-Z0-9_]{1,15}|stocks\/[A-Z0-9.-]{1,12}\/(?:1y|5d|5y))$/;
export async function routeQuantDesk(req,res,url,send,classic){
 if(process.env.QD_ENABLED!=='1'||req.method!=='GET')return false;
 const path=url.pathname;
 if(path==='/classic'){send(res,200,classic,'text/html; charset=utf-8');return true}
 const slug=pathSetting('QD_PATH','/quant'),prev=pathSetting('QD_OLD_PATH','');
 if(prev&&prev!==slug&&(path===prev||path===prev+'/')){
  send(res,302,'','text/plain',{Location:slug});return true
 }
 const isPage=path===slug||path===slug+'/'||(path==='/'&&process.env.QD_HOME==='1');
 const isData=priceRequest.test(path)||auxRequest.test(path);
 if(!isPage&&!isData)return false;
 if(isData&&req.headers['sec-fetch-site']==='cross-site'){send(res,403,'blocked');return true}
 if(isData&&(url.search.length>180||(!priceRequest.test(path)&&url.search))){send(res,400,'bad request');return true}
 try{
  const target='http://127.0.0.1:8765'+(isPage?'/':path+url.search);
  const response=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(35000)});
  let data=Buffer.from(await response.arrayBuffer());
  const extra={};
  if(/\bgzip\b/.test(req.headers['accept-encoding']||'')&&data.length>1024){
   if(isPage&&response.ok){if(!pageGz||pageGz.len!==data.length)pageGz={len:data.length,gz:zlib.gzipSync(data,{level:6})};data=pageGz.gz}
   else data=zlib.gzipSync(data,{level:4});
   extra['Content-Encoding']='gzip';extra['Vary']='Accept-Encoding'
  }
  if(response.headers.get('retry-after'))extra['Retry-After']=response.headers.get('retry-after');
  if(isPage)extra['Content-Security-Policy']="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; connect-src 'self' wss://fstream.binance.com wss://stream.binance.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
  send(res,response.status,data,isPage?'text/html; charset=utf-8':'application/json; charset=utf-8',extra)
 }catch{send(res,503,isPage?'QuantDesk unavailable. Open /classic to use the original dashboard.':'{}')}
 return true
}
