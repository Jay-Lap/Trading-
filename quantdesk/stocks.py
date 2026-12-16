"""Read-only Korean/US security master & delayed charts. No order endpoints."""
import re, io, json, csv, html, math, time, threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from intel import fetch, clean

ROOT=Path(__file__).parent
SNAPSHOT=ROOT/'securities.json'
POPULAR='005930.KS 000660.KS 005380.KS 035420.KS 035720.KS 247540.KQ 086520.KQ 068270.KS AAPL MSFT NVDA TSLA AMZN GOOGL META AMD MSTR COIN SPY QQQ'.split()
def korea():
    rows=[]
    text=fetch('https://kind.krx.co.kr/corpgeneral/corpList.do?method=download').decode('cp949','replace')
    for row in re.split('</tr>',text,flags=re.I):
        cells=[clean(v) for v in re.findall(r'<td\b[^>]*>(.*?)</td>',row,re.I|re.S)]
        if len(cells)<4:continue
        name,market,code,sector=cells[:4]
        if market not in ('유가','코스닥') or not re.fullmatch('[0-9A-Z]{6}',code):continue
        suffix,label=('.KS','KOSPI') if market=='유가' else ('.KQ','KOSDAQ')
        rows.append([code+suffix,name,label,sector[:56]])
    for code,name in [('005935','삼성전자우'),('069500','KODEX 200'),('360750','TIGER 미국S&P500'),('133690','TIGER 미국나스닥100')]:
        rows.append([code+'.KS',name,'KOSPI','우선주' if code=='005935' else 'ETF'])
    if len(rows)<1500:raise ValueError('KIND')
    return rows
def usa(nasdaq):
    file='nasdaqlisted' if nasdaq else 'otherlisted'
    data=fetch('https://www.nasdaqtrader.com/dynamic/SymDir/'+file+'.txt').decode('utf-8-sig','replace')
    rows=[]
    for r in csv.DictReader(io.StringIO(data),delimiter='|'):
        if r.get('Test Issue')!='N':continue
        sym=(r.get('Symbol') or r.get('ACT Symbol') or '').strip().replace('.','-')
        if not re.fullmatch('[A-Z][A-Z0-9-]{0,11}',sym):continue
        market='NASDAQ' if nasdaq else {'N':'NYSE','A':'NYSE American','P':'NYSE Arca','Z':'Cboe','V':'IEX'}.get(r['Exchange'],'미국 기타')
        rows.append([sym,clean(r['Security Name'])[:100],market,'ETF' if r['ETF']=='Y' else '미국 상장'])
    if len(rows)<1000:raise ValueError(file)
    return rows

def directory():
    allrows=korea()+usa(True)+usa(False)
    unique={r[0]:r for r in allrows}
    return sorted(unique.values(),key=lambda r:(POPULAR.index(r[0]) if r[0] in POPULAR else 999,r[0]))

def quote(symbol,period):
    from markets import chart
    iv={'5d':'1m','1y':'1d','5y':'1w'}[period]
    data=chart(symbol,iv)
    if period=='5d':
        from markets import add
        grouped=[]
        for t,o,h,l,c,v,a,*_ in data['bars']:
            add(grouped,[a+((t-a)//300000)*300000,o,h,l,c,v])
        data['bars']=grouped
        data['frame']='5m'
    return dict(data,period=period,at=int(time.time()*1000))

cache={}
lock=threading.Lock()
slots=threading.BoundedSemaphore(4)
last_full=0
def read_stock(symbol,period):
    global last_full
    if not re.fullmatch(r'(?:[A-Z][A-Z0-9-]{0,11}|[0-9A-Z]{6}\.K[QS])',symbol) or period not in ('1y','5d','5y'):return None
    key=(symbol,period)
    with lock:
        old=cache.get(key)
        if old and time.time()-old['at']/1000 < (60 if period=='5d' else 300):return old
        if time.time()<last_full:return None
    if not slots.acquire(timeout=1):return None
    try:
        value=quote(symbol,period)
        with lock:
            if len(cache)>=160:cache.pop(next(iter(cache)))
            cache[key]=value
        return value
    except Exception as ex:
        if getattr(ex,'code',0)==429:last_full=time.time()+120
        return None
    finally:slots.release()

def build():
    rows=directory()
    out=dict(rows=rows,asof=datetime.now(timezone.utc).date().isoformat(),charts={})
    def one(s):
        try:return s,quote(s,'1y')
        except Exception:return s,None
    with ThreadPoolExecutor(3) as pool:
        for name,value in pool.map(one,POPULAR):
            if value:out['charts'][name]=value
    SNAPSHOT.write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')
    print('KR',sum(r[2] in ('KOSPI','KOSDAQ') for r in rows),'all',len(rows),'charts',len(out['charts']))
if __name__=='__main__':build()
