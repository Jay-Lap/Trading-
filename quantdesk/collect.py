"""QuantDesk · Binance USD-M public archives → 4h CSV. Python 3.10+."""
import argparse, csv, re, io, time, zipfile, math, calendar, bisect
from datetime import datetime, timedelta, timezone
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen
from urllib.error import HTTPError

UTC = timezone.utc
BASE = 'https://data.binance.vision/data/futures/um/'
FIELDS = 'time_utc,open,high,low,close,volume,quote_volume,taker_buy,oi_qty,long_share,top_ls,funding_8h,settled'.split(',')

def archive(path, cache):
    dest = cache / (path.split('/')[-1] + '.zip')
    for attempt in range(3):
        try:
            if not zipfile.is_zipfile(dest):
                with urlopen(BASE + path + '.zip',timeout=30) as f:
                    data = f.read(12000000)
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    if z.testzip(): raise ValueError('CRC mismatch')
                dest.write_bytes(data)
            with zipfile.ZipFile(dest) as z:
                if len(z.infolist()) != 1 or z.infolist()[0].file_size > 24000000:
                    raise ValueError('Unexpected archive')
                return list(csv.DictReader(io.StringIO(z.read(z.namelist()[0]).decode('utf-8-sig'))))
        except HTTPError as e:
            if e.code in (403,404): raise
            if attempt==2: raise
        except (OSError,zipfile.BadZipFile):
            if attempt==2: raise
        time.sleep(1+attempt)

def num(v):
    if v in (None,''): return None
    n=float(v)
    return n if math.isfinite(n) else None

def collect(sym,start,end,cache,dest):
    # Calendar dates are UTC, start inclusive and end exclusive.
    days = [start+timedelta(days=i) for i in range(-1,(end-start).days)]
    months=sorted({d.strftime('%Y-%m') for d in days})
    bars, funding, metrics = {}, {}, {}
    for m in months:
        if m >= start.strftime('%Y-%m'):
            for r in archive(f'monthly/klines/{sym}/4h/{sym}-4h-{m}',cache):
                bars[int(r['open_time'])//1000] = r
        for r in archive(f'monthly/fundingRate/{sym}/{sym}-fundingRate-{m}',cache):
            t=int(r['calc_time'])/1000
            if t%14400>60 or int(r['funding_interval_hours']) not in (4,8):
                raise ValueError('Only 4h or 8h settlements aligned to 4h bars are supported.')
            funding[t]=(float(r['last_funding_rate']),int(r['funding_interval_hours']))
    def read_metrics(d):
        try:
            return archive(f'daily/metrics/{sym}/{sym}-metrics-{d:%Y-%m-%d}',cache)
        except HTTPError as e:
            if e.code!=404: raise
            print(f'{d:%Y-%m-%d} 지표 누락')
            return []
    with ThreadPoolExecutor(5) as pool:
        for i,rows in enumerate(pool.map(read_metrics,days)):
            if i%100==0: print(sym,'지표',i,'/',len(days),flush=True)
            for r in rows:
                if r['create_time'][11:16] in ('03:55','07:55','11:55','15:55','19:55','23:55'):
                    t=int(datetime.fromisoformat(r['create_time']).replace(tzinfo=UTC).timestamp())
                    metrics[t]=r
    times=sorted(funding)
    events={int(t//14400)*14400:funding[t][0] for t in times}
    if len(events)!=len(funding): raise ValueError('Duplicate funding event')
    for a,b in zip(times,times[1:]):
        if b-a>28860: raise ValueError(f'Funding gap after {a}')
    if not times or times[-1]<end.timestamp()-28800: raise ValueError('Missing last funding')
    rows=[]
    for t in range(int(start.timestamp()),int(end.timestamp()),14400):
        if t not in bars: raise ValueError(f'No price for {sym} {datetime.fromtimestamp(t,UTC)}. Check listing date.')
        b=bars[t]
        m=metrics.get(t-300,{})
        oi=num(m.get('sum_open_interest'))
        r=num(m.get('count_long_short_ratio'))
        top=num(m.get('sum_toptrader_long_short_ratio'))
        j=bisect.bisect_right(times,t-300)-1
        if j<0 or t-times[j]>32400: raise ValueError('No previous funding rate')
        rate,h=funding[times[j]]
        stamp=datetime.fromtimestamp(t,UTC).strftime('%Y-%m-%dT%H:%M:%SZ')
        rows.append([stamp]+[float(b[k]) for k in ('open','high','low','close','volume','quote_volume','taker_buy_volume')]+[
            oi if oi and oi>0 else None, round(r/(1+r),9) if r is not None and r>=0 else None,
            top if top and top>0 else None, round(rate*8/h,10),events.get(t)])
    out=dest/f'{sym}_4h_{start:%Y%m%d}_{end-timedelta(days=1):%Y%m%d}.csv'
    with out.open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(FIELDS)
        w.writerows(rows)
    print(out,len(rows),'봉 / OI 누락',sum(r[8] is None for r in rows))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('symbols',nargs='+',help='SOL BTC ETH ...')
    p.add_argument('--from-date',default='2023-12-30',help='YYYY-MM-DD')
    p.add_argument('--through',required=True,help='Last complete month YYYY-MM')
    p.add_argument('--cache',type=Path,default=Path('cache'))
    p.add_argument('--out',type=Path,default=Path('.'))
    args=p.parse_args()
    start=datetime.strptime(args.from_date,'%Y-%m-%d').replace(tzinfo=UTC)
    last=datetime.strptime(args.through,'%Y-%m').replace(tzinfo=UTC)
    end=last+timedelta(days=calendar.monthrange(last.year,last.month)[1])
    if not start < end <= datetime.now(UTC): p.error('Use complete UTC months after the start date')
    args.cache.mkdir(parents=True,exist_ok=True)
    args.out.mkdir(parents=True,exist_ok=True)
    for a in args.symbols:
        if not re.fullmatch('[A-Z0-9]{2,18}',a.upper()): p.error('Check symbol')
        collect(a.upper().removesuffix('USDT')+'USDT',start,end,args.cache,args.out)
