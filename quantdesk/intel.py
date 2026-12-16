"""QuantDesk public sources. Fixed URLs only. No accounts, orders or client data."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from email.utils import parsedate_to_datetime
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
import calendar, csv, html, io, json, math, re, threading, time, zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).parent
YEAR = datetime.now(timezone.utc).year
FEEDS = {
    'ECB': ('정책','https://www.ecb.europa.eu/rss/press.html'),
    'Vitalik 블로그': ('코인','https://vitalik.eth.limo/feed.xml'),
    '연합뉴스': ('한국', 'https://www.yna.co.kr/rss/economy.xml'),
    '한국경제 증권': ('한국', 'https://www.hankyung.com/feed/finance'),
    '한국경제 경제': ('한국', 'https://www.hankyung.com/feed/economy'),
    'BBC Business': ('글로벌', 'https://feeds.bbci.co.uk/news/business/rss.xml'),
    'CoinDesk': ('코인', 'https://www.coindesk.com/arc/outboundfeeds/rss/'),
    'Cointelegraph': ('코인', 'https://cointelegraph.com/rss'),
    'Fed': ('정책', 'https://www.federalreserve.gov/feeds/press_all.xml'),
    'SEC': ('정책', 'https://www.sec.gov/news/pressreleases.rss'),
}
def fetch(url):
    req = Request(url, headers={'User-Agent':'QuantDesk/1.4 personal research browser'})
    limit = 32_000_000 if url.startswith('https://www.sec.gov/Archives/') else 16_000_000
    for i in range(2):
        try:
            with urlopen(req,timeout=10) as response:
                raw = response.read(limit+1)
                if len(raw)>limit:raise ValueError('size')
                return raw
        except HTTPError as e:
            if i or e.code not in (500,502,503,504):raise
        except (URLError,TimeoutError):
            if i:raise
        time.sleep(.7)

def clean(s):
    return ' '.join(html.unescape(re.sub('<[^>]*>', ' ', s)).split())[:240]

def headlines(name):
    topic, url = FEEDS[name]
    out = []
    for row in ET.fromstring(fetch(url)).iter('item'):
        try:
            stamp = parsedate_to_datetime(row.findtext('pubDate')).timestamp()
            link = row.findtext('link').strip()
            title = clean(row.findtext('title'))
            if link.startswith(('https://','http://')) and title and stamp < time.time()+300:
                out.append([int(stamp*1000),title,link,topic])
        except (ValueError, AttributeError, TypeError):
            continue
    return sorted(out,reverse=True)[:28]

# U.S. DST since 2007, for daytime agency releases. Works without Windows tzdata.
def eastern(s):
    stamp = datetime.strptime(s,'%Y %B %d %I:%M %p')
    def sunday(m,n):
        first = datetime(stamp.year,m,1,2)
        return first+timedelta(days=(6-first.weekday())%7+(n-1)*7)
    offset = 4 if sunday(3,2)<=stamp<sunday(11,1) else 5
    return int((stamp+timedelta(hours=offset)).replace(tzinfo=timezone.utc).timestamp()*1000)

def bls(year):
    url = f'https://www.bls.gov/schedule/{year}/home.htm'
    text = fetch(url).decode('utf8','replace')
    out = []
    titles = {'Consumer Price Index':'CPI 소비자물가','Producer Price Index':'PPI 생산자물가',
              'Employment Situation':'비농업 고용 · 실업률','Job Openings and Labor Turnover Survey':'JOLTS 구인',
              'Employment Cost Index':'고용비용지수','Productivity and Costs':'노동생산성 · 비용',
              'U.S. Import and Export Price Indexes':'수출입물가'}
    for row in text.split('</tr>'):
        vals = re.findall(r'<td class="[^"]*-cell"><p>(.*?)</p>',row,re.S)
        if len(vals)!=3:continue
        match = re.search(r'<strong>(.*?)</strong>',vals[2])
        if not match or match[1] not in titles:continue
        date = clean(vals[0]).split(',')[1].strip()
        out.append([eastern(f'{year} {date} {clean(vals[1])}'),titles[match[1]],'USD',url,'','','BLS'])
    return out

def bea(next_year):
    url = 'https://www.bea.gov/news/schedule'+('/next-year' if next_year else '')
    text = fetch(url).decode('utf8','replace')
    year = re.search(r'>Year (20\d\d)<',text)[1]
    out = []
    for row in text.split('</tr>'):
        m = re.search(r'class="release-date">([^<]+).*?<small[^>]*>([^<]+).*?class="release-title[^>]+>([^<]+)',row,re.S)
        if not m:continue
        title = clean(m[3])
        for a,b in [('GDP','GDP 성장률'),('Personal Income and Outlays','개인소득 · PCE 물가'),('U.S. International Trade','무역수지')]:
            if title.startswith(a):
                try: out.append([eastern(f'{year} {clean(m[1])} {clean(m[2])}'),b,'USD',url,'','','BEA'])
                except ValueError: pass
    return out

def fomc():
    url = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'
    parts = re.split(r'(20\d\d) FOMC Meetings',fetch(url).decode('utf8','replace'))
    out = []
    for year,body in zip(parts[1::2],parts[2::2]):
        if int(year)<YEAR:continue
        for month,date in re.findall(r'fomc-meeting__month[^>]+><strong>([^<]+)</strong>.*?fomc-meeting__date[^>]+>([^<]+)',body,re.S):
            if not re.fullmatch(r'\d{1,2}-\d{1,2}\*?',date.strip()): continue
            mon = month.strip().split('/')[-1].strip()
            try: mon = calendar.month_name[list(calendar.month_abbr).index(mon[:3])]
            except ValueError: continue
            d = date.split('-')[-1].strip().strip('*')
            out.append([eastern(f'{year} {mon} {d} 2:00 PM'),'FOMC 금리 결정'+(' · 경제전망' if '*' in date else ''),'USD',url,'','','Fed · 시각 추정'])
    return out

def weekly():
    items = json.loads(fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json'))
    return [[int(datetime.fromisoformat(r['date']).timestamp()*1000), clean(r['title']),r['country'],
             'https://www.forexfactory.com/calendar',r['forecast'],r['previous'],'FF · '+r['impact']]
            for r in items if r['impact'] in ['High','Medium'] and 'Tentative' not in r['title']]

def fred(key):
    url = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id='+key
    data = list(csv.reader(io.StringIO(fetch(url).decode('utf8'))))[1:]
    return [[d,float(x)] for d,x in data[-310:] if x not in ('','.') and math.isfinite(float(x))][-180:]

def chart(key):
    url = 'https://query1.finance.yahoo.com/v8/finance/chart/'+key.replace('^','%5E')+'?interval=1d&range=6mo'
    obj = json.loads(fetch(url))['chart']['result'][0]
    shift = obj['meta']['gmtoffset']
    out = {}
    for t,v in zip(obj['timestamp'],obj['indicators']['quote'][0]['close']):
        if v and math.isfinite(v):
            out[datetime.fromtimestamp(t+shift,timezone.utc).date().isoformat()] = round(v,6)
    return sorted(out.items())

def treasury(year):
    url = f'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value={year}'
    result = []
    for item in ET.fromstring(fetch(url)).iterfind('.//{*}properties'):
        cols = {e.tag.split('}')[-1]: e.text for e in item}
        vals = [cols.get('BC_'+s) for s in ['3MONTH','2YEAR','5YEAR','10YEAR','30YEAR']]
        if all(vals): result.append([cols['NEW_DATE'][:10]]+[float(x) for x in vals])
    return sorted(result)[-180:]

def fx():
    url = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'
    out = []
    for row in ET.fromstring(fetch(url)).iterfind('.//{*}Cube[@time]'):
        v = {c.get('currency'):float(c.get('rate')) for c in row}
        u = v['USD']
        out.append([row.get('time'),u]+[round(v[k]/u,6) for k in ('KRW','JPY','CNY','GBP')])
    return sorted(out)

def cot(year):
    url = f'https://www.cftc.gov/files/dea/history/fut_fin_txt_{year}.zip'
    archive = zipfile.ZipFile(io.BytesIO(fetch(url)))
    file = archive.infolist()[0]
    if file.file_size>24_000_000:raise ValueError('size')
    data = csv.DictReader(io.TextIOWrapper(archive.open(file),encoding='latin1'))
    names = {'BITCOIN':'BTC','SOL':'SOL','ETHER CASH SETTLED':'ETH','MICRO BITCOIN':'Micro BTC','MICRO ETHER':'Micro ETH','MICRO SOL':'Micro SOL',
             'NASDAQ MINI':'Nasdaq 미니','E-MINI S&P 500':'S&P 미니','EURO FX':'유로','JAPANESE YEN':'엔','UST 10Y NOTE':'미 국채 10Y'}
    out = []
    for row in data:
        name = row['Market_and_Exchange_Names'].split(' - ')[0].strip()
        if name not in names: continue
        try:
            pos = [int(row[f'{k}_Positions_Long_All'])-int(row[f'{k}_Positions_Short_All']) for k in ('Asset_Mgr','Lev_Money','Dealer')]
            out.append([row['Report_Date_as_YYYY-MM-DD'],names[name],int(row['Open_Interest_All']),*pos])
        except ValueError:continue
    return sorted(out)

# SEC requests throttled across sources. Only known filer IDs and sanitized filing paths.
sec_lock = threading.Lock()
def sec_get(url):
    with sec_lock:
        time.sleep(.22)
        return fetch(url)

saved_file = ROOT/'intel.json'
saved_sec = {}
if saved_file.exists():
    for series in json.loads(saved_file.read_text('utf8')).get('funds',{}).values():
        for r in series['rows']:
            if len(r)==4 and r[3]:saved_sec[r[2]]=r[3]

def filings(cik):
    data = json.loads(sec_get(f'https://data.sec.gov/submissions/CIK{cik}.json'))['filings']['recent']
    result = []
    for i,form in enumerate(data['form']):
        if form!='13F-HR':continue
        acc = data['accessionNumber'][i]
        if not re.fullmatch(r'\d{10}-\d\d-\d{6}',acc): continue
        root = f'https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace("-","")}/'
        result.append([data['reportDate'][i],data['filingDate'][i],root+acc+'-index.html',[]])
        if len(result)==2:break
    if not result:return []
    if result[0][2] in saved_sec:
        result[0][3] = saved_sec[result[0][2]]
        return result
    try:
        root = result[0][2].rsplit('/',1)[0]+'/'
        files = json.loads(sec_get(root+'index.json'))['directory']['item']
        xml = next(x for x in files if re.fullmatch(r'[\w-]+\.xml',x['name']) and x['name']!='primary_doc.xml')
        if int(xml['size'])>32_000_000:return result
        rows = ET.iterparse(io.BytesIO(sec_get(root+xml['name'])), events=('end',))
        holdings = {}
        for _,r in rows:
            if r.tag.split('}')[-1]!='infoTable': continue
            if r.findtext('{*}putCall'):
                r.clear()
                continue
            name = r.findtext('{*}nameOfIssuer')
            holdings[name] = holdings.get(name,0)+int(r.findtext('{*}value'))
            r.clear()
        result[0][3] = sorted(holdings.items(),key=lambda x:-x[1])[:8]
    except Exception:
        pass # Preserve valid SEC filing links if the information table isn't available.
    return result

groups = {'news': {key:(headlines,key) for key in FEEDS},
          'events': {'FOMC':(fomc,), 'BLS':(bls,YEAR), 'BEA':(bea,False), '주간':(weekly,)},
          'world': {'Treasury':(treasury,YEAR),'ECB':(fx,)},
          'funds': {'CFTC':(cot,YEAR), 'Berkshire Hathaway':(filings,'0001067983'), 'BlackRock':(filings,'0002012383'),
                    'Bridgewater':(filings,'0001350694'),'Renaissance':(filings,'0001037389'),'Citadel Advisors':(filings,'0001423053')}}
if datetime.now(timezone.utc).month>=9:
    groups['events'].update({'BLS+':(bls,YEAR+1),'BEA+':(bea,True)})
if datetime.now(timezone.utc).month<=3:
    groups['funds']['CFTC-']=(cot,YEAR-1)
    groups['world']['Treasury-']=(treasury,YEAR-1)
for code in ['SP500','NASDAQCOM','VIXCLS','DTWEXBGS','BAMLH0A0HYM2','DFII10','T10YIE','DCOILWTICO','DFF']:
    groups['world'][code]=(fred,code)
for code in ['^KS11','^N225','^STOXX50E','^FTSE','^HSI','DX-Y.NYB','GC=F','^GDAXI','^DJI']:
    groups['world'][code]=(chart,code)
ttl = dict(news=60,events=3600,world=900,funds=14400)
cache = {}
locks = {g:threading.Lock() for g in groups}
def collect(group):
    with locks[group]:
        now = time.time()
        at,old = cache.get(group,(0,{}))
        if now-at<ttl[group]:return old
        def run(key):
            fn,*args = groups[group][key]
            try:
                rows = fn(*args)
                if not rows:raise ValueError('empty')
                json.dumps(rows,allow_nan=False)
                return key,dict(at=int(time.time()*1000),rows=rows)
            except Exception as exc:
                return key,dict(old.get(key,dict(at=0,rows=[])),error=type(exc).__name__)
        with ThreadPoolExecutor(max_workers=7) as pool:
            data = dict(pool.map(run,groups[group]))
        cache[group]=(now,data)
        return data

if __name__=='__main__':
    dest = ROOT/'intel.json'
    payload = json.loads(dest.read_text('utf8')) if dest.exists() else {}
    for group in groups:
        items = collect(group)
        for key,info in items.items():
            print(group,key,len(info['rows']),info.get('error',''),flush=True)
            if info['rows'] or key not in payload.get(group,{}):
                payload.setdefault(group,{})[key]=info
    dest.write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf8')

