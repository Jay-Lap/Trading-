"""Session-aware, public market data for the personal dashboard. GET only."""
import os,re,math,json,time,threading
from datetime import datetime,timedelta,timezone
from urllib.request import Request,build_opener,HTTPRedirectHandler
from intel import fetch

UTC=timezone.utc
KST=timezone(timedelta(hours=9))
KR=r'[0-9A-Z]{6}\.K[QS]'
US=r'[A-Z][A-Z0-9-]{0,11}'
stock=rf'(?:{KR}|{US})'
future=r'(?:ES|NQ|RTY|YM)=F'
coin=r'(?:BTC|ETH|SOL|BNB|DOGE|XRP)'
binopt=rf'{coin}-\d{{6}}-\d{{1,10}}(?:\.\d{{1,8}})?-[CP]'
usopt=r'[A-Z0-9]{1,6}\d{6}[CP]\d{8}'
frame=r'(?:1m|3m|5m|15m|30m|1h|2h|4h|1d|1w|1M)'
cache={}
lock=threading.Lock()
slots=threading.BoundedSemaphore(8)

def get(url):
    return json.loads(fetch(url))
def ms(dt):
    return int(dt.timestamp()*1000)
def num(x):
    try:
        value=float(str(x).strip().replace(',','').replace('$',''))
        if math.isfinite(value):return value
    except (TypeError,ValueError):pass
def positive(x):
    n=num(x)
    return n if n and n>0 else None
def et(dt):
    # US Eastern trading dates, 2007 onward. Also works without a local tzdata installation.
    march=datetime(dt.year,3,8)
    nov=datetime(dt.year,11,1)
    summer=march+timedelta(days=6-march.weekday(),hours=2)<=dt<nov+timedelta(days=6-nov.weekday(),hours=2)
    return dt.replace(tzinfo=timezone(timedelta(hours=-4 if summer else -5)))
def sale(x,source):
    if not x or not positive(x.get('lastSalePrice')):return None
    s=re.search(r'[A-Za-z]{3} \d{1,2}, \d{4} \d{1,2}:\d\d [AP]M',(x.get('lastTradeTimestamp') or ''))
    if not s:return None
    dt=datetime.strptime(s[0],'%b %d, %Y %I:%M %p')
    t=dt.hour*60+dt.minute
    label='프리마켓' if 240<=t<570 else '애프터마켓' if 960<t<=1200 else '야간' if t<240 or t>1200 else '정규장 체결'
    return dict(price=positive(x['lastSalePrice']),stamp=ms(et(dt)),label=label,source=source)
def nasdaq_close(ticker,asset):
    start=(datetime.now(UTC)-timedelta(days=10)).date().isoformat()
    data=get(f'https://api.nasdaq.com/api/quote/{ticker}/historical?assetclass={asset}&fromdate={start}&limit=5')['data']
    if data['symbol'].upper()!=ticker:raise ValueError()
    for row in data['tradesTable']['rows']:
        d=datetime.strptime(row['date'],'%m/%d/%Y')
        # Never treat a daytime provisional row as an exchange closing price.
        if et(d.replace(hour=16,minute=5))>datetime.now(UTC):continue
        if positive(row.get('close')):return [d.date().isoformat(),positive(row['close'])]
def quote(k,asset):
    prices=[]
    if re.fullmatch(KR,k):
        code=k.split('.')[0]
        r=get('https://polling.finance.naver.com/api/realtime/domestic/stock/'+code)['datas'][0]
        if r['itemCode']!=code:raise ValueError()
        ext=r.get('overMarketPriceInfo') or {}
        for obj,f,name in [(r,'closePrice','네이버 최근가'),(ext,'overPrice','NXT')]:
            if positive(obj.get(f)) and obj.get('localTradedAt'):
                label={'preMarket':'프리','afterMarket':'애프터','regularMarket':'정규장'}.get(r.get('marketSessionType'),'')
                if obj is ext:label={'PRE_MARKET':'프리','AFTER_MARKET':'애프터'}.get(obj.get('tradingSessionType'),'')
                prices.append(dict(price=positive(obj[f]),stamp=ms(datetime.fromisoformat(obj['localTradedAt'])),label=name+' '+label,source='Naver'))
    else:
        ticker=k.replace('-','.')
        try:official=cached('historical'+ticker+asset,300,lambda:nasdaq_close(ticker,asset))
        except Exception:official=None
        d=get(f'https://api.nasdaq.com/api/quote/{ticker}/info?assetclass={asset}')['data'] or {'symbol':ticker}
        if d['symbol'].upper()!=ticker:raise ValueError()
        for name in ['primaryData','secondaryData']:
            entry=sale(d.get(name),'Nasdaq')
            if entry:
                if entry['label']=='정규장 체결' and 'closed at' in (d[name].get('lastTradeTimestamp') or '').lower():
                    entry['label']='Nasdaq 마감 표시'
                prices.append(entry)
        if not prices and not official:raise ValueError()
        return dict(symbol=k,prices=prices,official=official)
    return dict(symbol=k,prices=prices)
def valid(b):
    return all(v is not None and math.isfinite(v) and v>0 for v in b[:5]) and b[3]<=min(b[1],b[4])<=max(b[1],b[4])<=b[2]
def add(bars,b):
    # Rows carry their session open. Collapse the closing auction into the final interval.
    if not valid(b) or (bars and b[0]<bars[-1][0]):return
    if bars and b[0]==bars[-1][0]:
        prev=bars[-1]
        prev[2]=max(prev[2],b[2]);prev[3]=min(prev[3],b[3]);prev[4]=b[4];prev[5]+=b[5]
    else:bars.append(b)
def korean_minutes(k,extended=False):
    now=datetime.now(KST)
    code='index/FUT' if k=='FUT' else 'item/'+k.split('.')[0]
    start=(now-timedelta(days=7)).strftime('%Y%m%d')+'0800'
    end=now.strftime('%Y%m%d%H%M')
    base='https://api.stock.naver.com/chart/domestic/'+code+'/minute?'
    try:
        rows=get(base+f'startDateTime={start}&endDateTime={end}')
        if not rows:raise ValueError()
    except Exception:rows=get(base+'periodType=day&count=500')
    bars=[];stamp=None;reference=None
    for row in rows:
        dt=datetime.strptime(row['localDateTime'],'%Y%m%d%H%M%S').replace(tzinfo=KST)
        anchor=dt.replace(hour=8 if k=='FUT' else 9,minute=45 if k=='FUT' else 0)
        close=dt.replace(hour=15,minute=45 if k=='FUT' else 30)
        in_regular=anchor<=dt<=close
        if not in_regular:
            if not extended or dt.hour<8 or dt.hour>=20:continue
            if dt<anchor:
                close=anchor;anchor=dt.replace(hour=8,minute=0)
            else:
                anchor=close;close=dt.replace(hour=20,minute=0)
        t=ms(min(dt,close-timedelta(minutes=1)))
        b=[t]+[num(row[x]) for x in ('openPrice','highPrice','lowPrice','currentPrice')]+[num(row.get('accumulatedTradingVolume')) or 0,ms(anchor)]
        if valid(b):
            b.append('정규장' if in_regular else '시간외')
            add(bars,b);stamp=ms(dt)
            if in_regular:reference=dict(price=b[4],stamp=stamp,source='Naver · 정규시간')
    return bars,stamp,reference
def kr_future(iv):
    if iv=='1m':bars,stamp,_=korean_minutes('FUT')
    else:
        period={'1d':'day','1w':'week','1M':'month'}[iv]
        raw=fetch('https://fchart.stock.naver.com/sise.nhn?symbol=FUT&timeframe='+period+'&count=500&requestType=0')
        bars=[]
        for row in re.findall(r'<item data="([^"]+)"',raw.decode('cp949','replace')):
            d,*values=row.split('|')
            add(bars,[ms(datetime.strptime(d,'%Y%m%d').replace(tzinfo=KST,hour=9))]+list(map(float,values[:5])))
        stamp=bars[-1][0]
    return dict(bars=bars,stamp=stamp,currency='pt',source='Naver · 코스피200 선물 대표월',dateOnly=iv!='1m')
def yahoo(k,iv):
    extended=iv=='ext'
    if extended:iv='1m'
    suffix='&includePrePost=true' if extended else ''
    span={'1m':'5d','1d':'1y','1w':'5y','1M':'10y'}[iv]
    interval='1m' if iv=='1m' else '1d'
    result=get(f'https://query1.finance.yahoo.com/v8/finance/chart/{k}?interval={interval}&range={span}{suffix}')['chart']['result'][0]
    meta=result['meta']
    kr=bool(re.fullmatch(KR,k))
    fut=bool(re.fullmatch(future,k))
    if meta['symbol'].upper()!=k or meta.get('currency')!=('KRW' if kr else 'USD'):raise ValueError()
    q=result['indicators']['quote'][0]
    sessions=meta.get('tradingPeriods') or []
    if isinstance(sessions,list):sessions={'regular':sessions}
    periods=[(x['start'],x['end'],slot) for slot,groups in sessions.items() if extended or slot=='regular' for group in groups for x in group if isinstance(x,dict)]
    bars=[];stamp=None;repaired=False
    # Daily bars for US options are midnight ET, including DST.
    def local_day(ts):
        dt=datetime.fromtimestamp(ts,UTC)
        return dt.astimezone(KST).date() if kr else dt.astimezone(et(dt.replace(tzinfo=None)).tzinfo).date()
    ref=positive(meta.get('regularMarketPrice'))
    ref_time=meta.get('regularMarketTime')
    for ts,o,h,l,c,v in zip(result['timestamp'],q['open'],q['high'],q['low'],q['close'],q.get('volume') or [0]*len(result['timestamp'])):
        if c is None and interval=='1d' and ref and ref_time and None not in (o,h,l) and local_day(ts)==local_day(ref_time) and l<=ref<=h:
            c=ref;repaired=True
        if None in (o,h,l,c):continue
        b=[ts*1000]+[round(x,6) for x in (o,h,l,c)]+[max(v or 0,0)]
        if iv=='1m':
            period=next((p for p in periods if p[0]<=ts<p[1]),None) or next((p for p in periods if p[1]==ts),None)
            if not period:
                if fut or extended:continue
                dt=datetime.fromtimestamp(ts,UTC)
                day=datetime(dt.year,dt.month,dt.day)
                start=day.replace(hour=9,minute=0 if kr else 30)
                anchor=int((start.replace(tzinfo=KST) if kr else et(start)).timestamp())
                period=anchor,anchor+23400,'regular'
            a,z,slot=period
            if not a<=ts<=z:continue
            b[0]=min(ts-ts%60,z-60)*1000
            b.extend([a*1000,{'regular':'정규장','pre':'프리마켓','post':'애프터마켓'}.get(slot,'시간외')])
        if valid(b):add(bars,b);stamp=ts*1000
    if iv in ('1w','1M'):
        grouped=[];group=None
        for b in bars:
            d=local_day(b[0]/1000)
            key=d.isocalendar()[:2] if iv=='1w' else (d.year,d.month)
            if key==group:b[0]=grouped[-1][0]
            add(grouped,b);group=key
        bars=grouped
    data=dict(bars=bars,currency='pt' if fut else meta['currency'],source='Yahoo Finance',stamp=stamp,dateOnly=iv!='1m',repaired=repaired)
    if extended:data['source']+=' · 시간외 포함'
    if positive(meta.get('regularMarketPrice')) and meta.get('regularMarketTime'):
        data['reference']=dict(price=meta['regularMarketPrice'],stamp=meta['regularMarketTime']*1000,source='Yahoo Finance')
    return data
def contracts():
    data=get('https://fapi.binance.com/fapi/v1/exchangeInfo')
    return {s['symbol']:s['contractType'] for s in data['symbols'] if s['status']=='TRADING' and
        ((s.get('underlyingType')=='EQUITY' and s['contractType']=='TRADIFI_PERPETUAL') or
         (s['contractType'] in ('CURRENT_QUARTER','NEXT_QUARTER') and re.fullmatch(r'(BTC|ETH)USDT_\d{6}',s['symbol'])))}
def chart(k,iv):
    if k=='K200=F':data=kr_future(iv)
    elif re.fullmatch(binopt,k) or k.endswith('USDT') or '_' in k:
        opt=bool(re.fullmatch(binopt,k))
        if not opt and k not in cached('contracts',600,contracts):raise ValueError()
        api='eapi' if opt else 'fapi'
        rows=get(f'https://{api}.binance.com/{api}/v1/klines?symbol={k}&interval={iv}&limit=600')
        bars=[]
        for r in rows:add(bars,[int(r[0])]+list(map(float,r[1:6])))
        data=dict(bars=bars,stamp=bars[-1][0],source='Binance · '+('옵션' if opt else '선물'),currency='USDT')
    elif re.fullmatch(KR,k) and iv in ('1m','ext'):
        try:
            bars,stamp,ref=korean_minutes(k,iv=='ext')
            if not bars:raise ValueError()
            data=dict(bars=bars,stamp=stamp,currency='KRW',source='Naver · '+('시간외 포함' if iv=='ext' else '정규시간'),reference=ref)
        except Exception:
            if iv=='ext':raise
            data=yahoo(k,iv)
    else:data=yahoo(k,iv)
    if not data['bars']:raise ValueError()
    return dict(data,symbol=k,frame=iv)

def options(k,asset):
    pairs={};ref=None
    if asset=='coin':
        rows=cached('binopts',30,lambda:get('https://eapi.binance.com/eapi/v1/ticker'))
        try:marks=cached('marks',30,lambda:{x['symbol']:x for x in get('https://eapi.binance.com/eapi/v1/mark')})
        except Exception:marks={}
        for r in rows:
            code=r['symbol']
            if not code.startswith(k+'-') or not re.fullmatch(binopt,code):continue
            _,expiry,strike,side=code.split('-')
            if ms(datetime.strptime(expiry,'%y%m%d').replace(hour=8,tzinfo=UTC))<=time.time()*1000:continue
            ref=positive(r.get('exercisePrice')) or ref
            mark=marks.get(code,{})
            pairs.setdefault((expiry,float(strike)),{})[side]=dict(code=code,last=positive(r['lastPrice']),bid=positive(r['bidPrice']),ask=positive(r['askPrice']),volume=num(r.get('volume')),iv=positive(mark.get('markIV')),delta=num(mark.get('delta')),mark=positive(mark.get('markPrice')),stamp=num(r.get('closeTime')))
    else:
        ticker=k.replace('-','.')
        base=f'https://api.nasdaq.com/api/quote/{ticker}/option-chain?assetclass={asset}'
        data=get(base)['data']
        if not data or not (data.get('table') or {}).get('rows'):
            data=get(base+'&limit=5000')['data']
        if not data:raise ValueError()
        m=re.search(r'\$([\d,.]+)',data.get('lastTrade') or '')
        if m:ref=num(m[1])
        expiry=None
        for r in data['table']['rows']:
            if r.get('expirygroup'):
                d=datetime.strptime(r['expirygroup'],'%B %d, %Y')
                expiry=d.strftime('%y%m%d') if ms(et(d.replace(hour=16,minute=15)))>time.time()*1000 else None
                continue
            strike=positive(r.get('strike'))
            if not expiry or strike is None:continue
            m=re.search(r'/([a-z0-9]+)-*(\d{6})c(\d{8})$',r.get('drillDownURL') or '',re.I)
            if not m or m[2]!=expiry or int(m[3])!=round(strike*1000):continue
            for side in ('C','P'):
                code=m[1].upper()+expiry+side+m[3]
                if not re.fullmatch(usopt,code):continue
                last,bid,ask,vol,oi=[num(r.get(side.lower()+'_'+field)) for field in ('Last','Bid','Ask','Volume','Openinterest')]
                pairs.setdefault((expiry,strike),{})[side]=dict(code=code,last=last,bid=bid,ask=ask,volume=vol,oi=oi)
    if not pairs:raise ValueError()
    return dict(symbol=k,ref=ref,source='Binance' if asset=='coin' else 'Nasdaq',rows=[dict(date='20'+d[:2]+'-'+d[2:4]+'-'+d[4:],strike=s,**v) for (d,s),v in sorted(pairs.items())])
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kw):return None
def krx(market,date):
    key=os.getenv('QD_KRX_KEY')
    if not key:return {'missing':True}
    name={'ksf':'eqsfu_stk_bydd_trd','kqf':'eqkfu_ksq_bydd_trd','kso':'eqsop_bydd_trd','kqo':'eqkop_bydd_trd','idxo':'opt_bydd_trd','idxf':'fut_bydd_trd'}[market]
    dt=datetime.strptime(date,'%Y%m%d')
    if dt.year<2010 or dt.date()>datetime.now(KST).date():raise ValueError()
    req=Request('https://data-dbg.krx.co.kr/svc/apis/drv/'+name+'?basDd='+date,headers={'AUTH_KEY':key})
    with build_opener(NoRedirect).open(req,timeout=12) as r:
        data=json.loads(r.read(18000000))['OutBlock_1']
    rows=[]
    for r in data:
        if r.get('BAS_DD',date).replace('/','').replace('-','')!=date:continue
        rows.append([r.get('ISU_NM') or r.get('PROD_NM'),r.get('ISU_CD')]+[num(r.get(x)) for x in ('TDD_OPNPRC','TDD_HGPRC','TDD_LWPRC','TDD_CLSPRC','ACC_TRDVOL','OPNINT_QTY')])
    return dict(date=date,rows=rows)
def cached(key,ttl,loader):
    with lock:
        old=cache.get(key)
        if old and time.monotonic()-old[0]<ttl:return old[1]
    value=loader()
    if isinstance(value,dict) and key not in ('marks','contracts'):value['at']=int(time.time()*1000)
    with lock:
        if len(cache)>=90:cache.pop(next(iter(cache)))
        cache[key]=time.monotonic(),value
    return value
# Market board: many quotes in one call. Korea from Naver (one batched request), U.S. from Nasdaq
# (one request each, the same source as the stock page). Any symbol that fails is simply left out.
def pct_num(s):
    try:return float(str(s).replace('%','').replace(',','').replace('+',''))
    except (TypeError,ValueError):return None
def board_kr(codes):
    out=[]
    for i in range(0,len(codes),20):
        part=codes[i:i+20]
        rows=get('https://polling.finance.naver.com/api/realtime/domestic/stock/'+','.join(c.split('.')[0] for c in part))['datas']
        byc={r.get('itemCode'):r for r in rows}
        for k in part:
            r=byc.get(k.split('.')[0])
            if not r or not positive(r.get('closePrice')):continue
            ext=r.get('overMarketPriceInfo') or {}
            e=None
            if positive(ext.get('overPrice')) and ext.get('localTradedAt'):
                e=dict(price=positive(ext['overPrice']),ch=pct_num(ext.get('fluctuationsRatio')),label={'PRE_MARKET':'NXT 프리','AFTER_MARKET':'NXT 애프터'}.get(ext.get('tradingSessionType'),'NXT'),
                       stamp=ms(datetime.fromisoformat(ext['localTradedAt'])))
            out.append(dict(k=k,price=positive(r['closePrice']),ch=pct_num(r.get('fluctuationsRatio')),cur='KRW',
                            status='장중' if r.get('marketStatus')=='OPEN' else '마감',stamp=ms(datetime.fromisoformat(r['localTradedAt'])) if r.get('localTradedAt') else None,ext=e))
    return out
def board_us(k,asset):
    d=get(f"https://api.nasdaq.com/api/quote/{k.replace('-','.')}/info?assetclass={asset}")['data'] or {}
    if (d.get('symbol') or '').upper()!=k.replace('-','.'):return None
    p=d.get('primaryData') or {}
    price=positive(str(p.get('lastSalePrice','')).replace('$','').replace(',',''))
    if not price:return None
    st=(d.get('marketStatus') or '').lower()
    # Nasdaq says e.g. 'Pre-Market', 'U.S. Trading Session', 'After-Hours', 'Market Closed'
    status='프리마켓' if 'pre' in st else '애프터마켓' if 'after' in st else '마감' if 'close' in st or not st else '장중'
    return dict(k=k,price=price,ch=pct_num(p.get('percentageChange')),cur='USD',status=status,stamp=int(time.time()*1000),ext=None,note=(p.get('lastTradeTimestamp') or '')[:40])
def board(spec):
    items=[x for x in spec.split(',') if x][:40]
    kr=[x for x in items if re.fullmatch(KR,x)]
    us=[(x[:-2],'etf' if x.endswith(':e') else 'stocks') for x in items if re.fullmatch(rf'{US}:[se]',x)]
    rows=[]
    if kr:
        try:rows+=board_kr(kr)
        except Exception:pass
    if us:
        from concurrent.futures import ThreadPoolExecutor
        def one(a):
            try:return board_us(*a)
            except Exception:return None
        with ThreadPoolExecutor(max_workers=6) as pool:
            rows+=[r for r in pool.map(one,us) if r]
    if not rows:raise ValueError('empty')
    return dict(rows=rows,source='Naver 실시간 · Nasdaq')

def serve(path):
    routes=[
        (rf'board/((?:(?:{KR}|{US}:[se]),){{0,39}}(?:{KR}|{US}:[se]))',10,lambda spec:board(spec)),
        (rf'quote/({stock})/(stocks|etf)',3,quote),
        (rf'chart/({stock})/(ext)',6,chart),
        (rf'chart/({stock}|K200=F|{future}|{usopt})/(1m|1d|1w|1M)',6,chart),
        (rf'crypto/({binopt}|[A-Z0-9]{{1,16}}USDT(?:_\d{{6}})?)/({frame})',4,chart),
        (rf'chain/({US})/(stocks|etf)',60,options),(rf'chain/({coin})/(coin)',15,options),
        (r'krx/(ksf|kqf|kso|kqo|idxo|idxf)/(\d{8})',300,krx),
        (r'contracts',600,contracts)]
    for regex,ttl,func in routes:
        m=re.fullmatch(regex,path,re.ASCII)
        if not m:continue
        if not slots.acquire(timeout=1):return {},503
        try:
            return cached(path,ttl,lambda:func(*m.groups())),200
        except Exception:return {},502
        finally:slots.release()
    return {},404

