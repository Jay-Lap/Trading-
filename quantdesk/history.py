"""4-hour USDT perpetual reference panel for QuantDesk, Python 3.10+."""
from collect import UTC,archive
from pathlib import Path
from datetime import datetime,timedelta
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
from math import isfinite
NAMES='BNB XRP DOGE ADA LINK AVAX LTC BCH TRX DOT'.split()
def panel(cache,end,out):
    start=datetime(2023,11,1,tzinfo=UTC)
    end=datetime.strptime(end,'%Y-%m').replace(tzinfo=UTC)
    end=(end+timedelta(days=32)).replace(day=1)
    months=[]
    m=start
    while m<end:
        months.append(m.strftime('%Y-%m'))
        m=(m+timedelta(days=32)).replace(day=1)
    cache.mkdir(exist_ok=True,parents=True)
    def load(pair):
        asset,month=pair
        sym=asset+'USDT'
        r=archive(f'monthly/klines/{sym}/4h/{sym}-4h-{month}', cache)
        return asset,r
    series={s:{} for s in NAMES}
    with ThreadPoolExecutor(8) as pool:
        for asset,rows in pool.map(load,[(a,m) for a in NAMES for m in months]):
            for r in rows:
                t=int(r['open_time'])
                c=float(r['close'])
                if not isfinite(c) or c<=0 or t in series[asset]:raise ValueError((asset,t))
                series[asset][t]=c
    times=range(int(start.timestamp()*1000),int(end.timestamp()*1000),14400000)
    rows=[[t]+[series[s][t] for s in NAMES] for t in times]
    with out.open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['open_time']+NAMES)
        w.writerows(rows)
    print(out,len(rows),len(NAMES))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--cache',type=Path,default=Path('cache'))
    p.add_argument('--through',default='2026-11')
    p.add_argument('--out',type=Path,default=Path('reference.csv'))
    args=p.parse_args()
    panel(args.cache,args.through,args.out)
