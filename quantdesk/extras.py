"""Free public market data added for the Trading- dashboard. GET only, no keys.
Sources: alternative.me (Fear & Greed), DefiLlama (stablecoin supply), Coinbase Exchange + Binance spot
(Coinbase premium), Deribit (DVOL, option open interest, max pain), Binance USDⓈ-M (funding / OI scanner).
Every value carries its source and fetch time; nothing is estimated when a source fails."""
import json, math, re, time, threading
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from intel import fetch

cache = {}
lock = threading.Lock()
busy = threading.BoundedSemaphore(3)
FAPI = 'https://fapi.binance.com'

def get(url):
    return json.loads(fetch(url))

def num(x):
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None

def now_ms():
    return int(time.time() * 1000)

def cached(key, ttl, loader):
    with lock:
        old = cache.get(key)
        if old and time.monotonic() - old[0] < ttl:
            return old[1]
    value = loader()
    value['at'] = now_ms()
    with lock:
        if len(cache) >= 20:
            cache.pop(next(iter(cache)))
        cache[key] = time.monotonic(), value
    return value

def part(fn, *a):
    """One source failing must not hide the others."""
    try:
        return fn(*a)
    except Exception:
        return None

# ---------- sentiment: Fear & Greed, stablecoins, Coinbase premium ----------
def parse_fng(raw):
    rows = []
    for r in raw.get('data', [])[:60]:
        v, t = num(r.get('value')), num(r.get('timestamp'))
        if v is None or t is None or not 0 <= v <= 100:
            continue
        rows.append([int(t * 1000), int(v), str(r.get('value_classification', ''))[:24]])
    rows.sort()
    return rows

def parse_stables(raw):
    rows = []
    for r in raw[-400:]:
        t, v = num(r.get('date')), num((r.get('totalCirculatingUSD') or {}).get('peggedUSD'))
        if t and v and v > 0:
            rows.append([int(t * 1000), v])
    rows.sort()
    if len(rows) < 31:
        return None
    last = rows[-1][1]
    ago = lambda d: rows[-1 - d][1] if len(rows) > d else None
    return dict(series=rows[-180:], total=last,
                d1=last / ago(1) - 1, d7=last / ago(7) - 1, d30=last / ago(30) - 1)

def parse_premium(cb, bn):
    c, b = num(cb.get('price')), num(bn.get('price'))
    if not (c and b):
        return None
    t = cb.get('time', '')
    try:
        ct = int(datetime.fromisoformat(t[:26].rstrip('Z') + '+00:00').timestamp() * 1000)
    except ValueError:
        ct = None
    return dict(coinbase=c, binance=b, premium=c / b - 1, cbTime=ct)

def sentiment():
    fng = part(lambda: parse_fng(get('https://api.alternative.me/fng/?limit=60')))
    st = part(lambda: parse_stables(get('https://stablecoins.llama.fi/stablecoincharts/all')))
    pr = part(lambda: parse_premium(get('https://api.exchange.coinbase.com/products/BTC-USD/ticker'),
                                    get('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT')))
    return dict(fng=fng, stables=st, premium=pr,
                sources=dict(fng='alternative.me', stables='DefiLlama', premium='Coinbase Exchange BTC-USD vs Binance BTCUSDT 현물'))

# ---------- Deribit options ----------
MONTHS = {m: i for i, m in enumerate(['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], 1)}
NAME = re.compile(r'^(BTC|ETH)-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:\.\d+)?)-([CP])$')

def expiry_ms(d, mon, yy):
    return int(datetime(2000 + int(yy), MONTHS[mon], int(d), 8, tzinfo=timezone.utc).timestamp() * 1000)

def parse_options(rows, index=None):
    """Put/call open interest and max pain from Deribit book summaries (OI is in coins)."""
    by = {}
    for r in rows:
        m = NAME.match(str(r.get('instrument_name', '')))
        oi = num(r.get('open_interest'))
        if not m or m[3] not in MONTHS or oi is None or oi < 0:
            continue
        exp = expiry_ms(m[2], m[3], m[4])
        e = by.setdefault(exp, {'calls': {}, 'puts': {}, 'iv': []})
        k = float(m[5])
        (e['calls'] if m[6] == 'C' else e['puts'])[k] = (e['calls'] if m[6] == 'C' else e['puts']).get(k, 0) + oi
        iv = num(r.get('mark_iv'))
        if iv and oi > 0:
            e['iv'].append((iv, oi))
    now = now_ms()
    out = []
    for exp in sorted(by):
        if exp <= now:
            continue
        e = by[exp]
        c, p = sum(e['calls'].values()), sum(e['puts'].values())
        if c + p <= 0:
            continue
        strikes = sorted(set(e['calls']) | set(e['puts']))
        pain = None
        if strikes and c + p > 0:
            # Max pain: settlement price at which option holders' total payoff is lowest.
            pay = lambda s: sum(oi * max(0, s - k) for k, oi in e['calls'].items()) + sum(oi * max(0, k - s) for k, oi in e['puts'].items())
            pain = min(strikes, key=pay)
        w = sum(o for _, o in e['iv'])
        out.append(dict(expiry=exp, callOI=c, putOI=p, pcr=p / c if c else None, maxPain=pain,
                        iv=sum(i * o for i, o in e['iv']) / w if w else None))
    tc, tp = sum(x['callOI'] for x in out), sum(x['putOI'] for x in out)
    return dict(index=index, expiries=out[:10], callOI=tc, putOI=tp, pcr=tp / tc if tc else None)

def options(coin):
    end = now_ms()
    dv = get(f'https://www.deribit.com/api/v2/public/get_volatility_index_data?currency={coin}&resolution=3600&start_timestamp={end - 7 * 864e5:.0f}&end_timestamp={end}')
    dvol = [[int(r[0]), num(r[4])] for r in dv.get('result', {}).get('data', []) if len(r) >= 5 and num(r[4])]
    idx = num(get(f'https://www.deribit.com/api/v2/public/get_index_price?index_name={coin.lower()}_usd').get('result', {}).get('index_price'))
    book = get(f'https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency={coin}&kind=option').get('result', [])
    o = parse_options(book, idx)
    o.update(coin=coin, dvol=dvol[-168:], source='Deribit 공개 API')
    return o

# ---------- funding / OI anomaly scanner (Binance USDⓈ-M) ----------
def zscore(xs, x):
    if len(xs) < 10:
        return None
    m = sum(xs) / len(xs)
    sd = math.sqrt(sum((v - m) ** 2 for v in xs) / (len(xs) - 1))
    return (x - m) / sd if sd > 0 else None

def scan_one(sym):
    fr = get(f'{FAPI}/fapi/v1/fundingRate?symbol={sym}&limit=90')
    oi = get(f'{FAPI}/futures/data/openInterestHist?symbol={sym}&period=1h&limit=25')
    rates = [num(r.get('fundingRate')) for r in fr if num(r.get('fundingRate')) is not None]
    ois = [num(r.get('sumOpenInterestValue')) for r in oi if num(r.get('sumOpenInterestValue'))]
    return rates, ois

perps = {'at': 0, 'set': None}
def coin_perps():
    """Crypto perpetuals only (Binance also lists stock / gold contracts). Refreshed hourly; None = unknown, keep all."""
    if time.monotonic() - perps['at'] > 3600:
        info = part(get, f'{FAPI}/fapi/v1/exchangeInfo')
        if info and info.get('symbols'):
            perps['set'] = {x['symbol'] for x in info['symbols'] if x.get('contractType') == 'PERPETUAL' and x.get('status') == 'TRADING'
                            and x.get('quoteAsset') == 'USDT' and x.get('underlyingType') == 'COIN'}
            perps['at'] = time.monotonic()
    return perps['set']

def scanner(top=30):
    tick = get(f'{FAPI}/fapi/v1/ticker/24hr')
    marks = {r['symbol']: r for r in get(f'{FAPI}/fapi/v1/premiumIndex') if isinstance(r, dict) and 'symbol' in r}
    coins = coin_perps()
    rows = [t for t in tick if re.fullmatch(r'[A-Z0-9]{2,18}USDT', t.get('symbol', '')) and num(t.get('quoteVolume')) and t['symbol'] in marks
            and (coins is None or t['symbol'] in coins)]
    rows.sort(key=lambda t: -num(t['quoteVolume']))
    rows = rows[:top]
    with ThreadPoolExecutor(6) as ex:
        hist = list(ex.map(lambda t: part(scan_one, t['symbol']), rows))
    out = []
    for t, h in zip(rows, hist):
        f = num(marks[t['symbol']].get('lastFundingRate'))
        rates, ois = h or ([], [])
        oi24 = ois[-1] / ois[0] - 1 if len(ois) >= 25 and ois[0] else None
        out.append(dict(s=t['symbol'], price=num(t.get('lastPrice')), ch=num(t.get('priceChangePercent')), q=num(t.get('quoteVolume')),
                        f=f, fz=zscore(rates[:-1], f) if f is not None else None, oi=ois[-1] if ois else None, oi24=oi24))
    return dict(rows=out, source='Binance USDⓈ-M 공개 API · 코인 무기한 거래대금 상위 %d개' % top)

# Trump's Truth Social posts. truthsocial.com refuses server requests (403), so this reads the public
# archive feed at trumpstruth.org, which mirrors each post with a link back to the original.
TRUTH_FEED = 'https://trumpstruth.org/feed'
NS = {'truth': 'https://truthsocial.com/ns', 'ext': 'https://www.trumpstruth.org/rss-extensions', 'media': 'http://search.yahoo.com/mrss/'}

def strip_html(s):
    from html import unescape
    s = re.sub(r'<\s*br\s*/?>|</p>', '\n', s or '', flags=re.I)
    s = re.sub(r'<[^>]+>', '', s)
    return re.sub(r'\n{3,}', '\n\n', unescape(s)).strip()

def parse_truth(raw, limit=30):
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    if b'<!ENTITY' in raw[:4096]:
        raise ValueError('entity')
    out = []
    for it in ET.fromstring(raw).iter('item'):
        try:
            t = int(parsedate_to_datetime(it.findtext('pubDate')).timestamp() * 1000)
        except (TypeError, ValueError):
            continue
        if t > now_ms() + 60_000:
            continue
        url = (it.findtext('truth:originalUrl', namespaces=NS) or '').strip()
        if not url.startswith('https://truthsocial.com/'):
            url = ''
        link = (it.findtext('link') or '').strip()
        if not link.startswith('https://www.trumpstruth.org/'):
            link = ''
        imgs = [m.get('url') for m in it.findall('media:content', NS) if (m.get('url') or '').startswith('https://')]
        text = strip_html(it.findtext('description'))
        # image-only posts carry just the attachment link as text
        text = '\n'.join(l for l in text.split('\n') if not re.fullmatch(r'https?://\S+', l.strip())).strip()
        out.append(dict(t=t, text=text[:5000], url=url, archive=link, media=len(imgs),
                        kind=(it.findtext('ext:postType', namespaces=NS) or '').strip()[:20],
                        removed=(it.findtext('ext:removed', namespaces=NS) or '').strip().lower() == 'true'))
    out.sort(key=lambda r: -r['t'])
    return out[:limit]

def truth():
    return dict(rows=parse_truth(fetch(TRUTH_FEED)), source='Truth Social @realDonaldTrump · trumpstruth.org 공개 보관 피드')

ROUTES = [
    (r'truth', 60, truth),
    (r'sentiment', 300, sentiment),
    (r'options/(BTC|ETH)', 120, options),
    (r'scanner', 300, scanner),
]

def serve(path):
    for regex, ttl, fn in ROUTES:
        m = re.fullmatch(regex, path, re.ASCII)
        if not m:
            continue
        if not busy.acquire(timeout=1):
            return {}, 503
        try:
            return cached(path, ttl, lambda: fn(*m.groups())), 200
        except Exception:
            return {}, 502
        finally:
            busy.release()
    return {}, 404
