"""Barra-style multi-factor risk model for crypto perpetuals (free public Binance data, no keys).

Method (the same recipe MSCI Barra documents for equity models, adapted to crypto):
  1. Universe: the most traded USDT coin perpetuals (stablecoins removed). BTC/ETH/SOL always included.
  2. Style exposures each day from data known at that day's close, standardized across coins
     (weighted mean 0, std 1, clipped at +-3): beta, momentum, reversal, size, volatility, funding.
  3. Cross-sectional weighted regression of the next day's returns on the exposures
     (+ a market intercept) -> one return per factor per day, plus a specific return per coin.
  4. Factor covariance: exponentially weighted (half-life 90 days). Specific risk: EWMA of residuals
     (half-life 60 days), shrunk 30% toward the cross-sectional average.
Size uses 30-day dollar volume (free data has no reliable market cap), labelled as such.
"""
import math, re, time, threading
from concurrent.futures import ThreadPoolExecutor
import extras

FAPI = 'https://fapi.binance.com'
FACTORS = ['시장', '베타', '모멘텀', '단기 반전', '규모(거래대금)', '변동성', '펀딩']
FACTOR_HELP = ['코인 시장 전체가 같이 움직이는 부분', 'BTC에 얼마나 크게 반응하는지 (90일)', '최근 30일 강했던 코인이 계속 강한 경향 (최근 2일 제외)',
               '최근 3일 많이 내린 코인(+)이 반대로 되돌리는 경향', '거래대금이 큰 코인 vs 작은 코인', '최근 30일 자체 변동이 큰 코인', '롱이 펀딩을 많이 내는(과열된) 코인']
STABLE = {'USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'USDE', 'PYUSD', 'EUR', 'AEUR', 'USD1', 'RLUSD'}
DAY = 86400000
lock = threading.Lock()
state = {'at': 0, 'model': None, 'stress_at': 0, 'stress': None}

def ewma_weights(n, half):
    lam = 0.5 ** (1 / half)
    w = [lam ** (n - 1 - i) for i in range(n)]
    s = sum(w)
    return [x / s for x in w]

def solve(A, b):
    """Gaussian elimination with partial pivoting; tiny ridge keeps it stable."""
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for i in range(n):
        M[i][i] += 1e-10
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        if abs(M[p][c]) < 1e-14:
            return None
        M[c], M[p] = M[p], M[c]
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                if f:
                    for k in range(c, n + 1):
                        M[r][k] -= f * M[c][k]
    return [M[i][n] / M[i][i] for i in range(n)]

def wls(X, y, w):
    k = len(X[0])
    A = [[sum(w[i] * X[i][a] * X[i][b] for i in range(len(y))) for b in range(k)] for a in range(k)]
    b = [sum(w[i] * X[i][a] * y[i] for i in range(len(y))) for a in range(k)]
    return solve(A, b)

def standardize(vals, w):
    """vals: dict coin->value (None allowed). Weighted z-score, clipped at +-3, missing -> 0."""
    ok = {c: v for c, v in vals.items() if v is not None and math.isfinite(v)}
    if len(ok) < 5:
        return {c: 0.0 for c in vals}
    sw = sum(w[c] for c in ok)
    m = sum(w[c] * v for c, v in ok.items()) / sw
    sd = math.sqrt(sum((v - m) ** 2 for v in ok.values()) / (len(ok) - 1)) or 1
    out = {c: max(-3, min(3, (ok[c] - m) / sd)) if c in ok else 0.0 for c in vals}
    # re-centre after clipping
    m2 = sum(w[c] * out[c] for c in ok) / sw
    return {c: (out[c] - m2 if c in ok else 0.0) for c in vals}

def universe(top=40):
    tick = extras.get(f'{FAPI}/fapi/v1/ticker/24hr')
    coins = extras.coin_perps()
    rows = [t for t in tick if re.fullmatch(r'[A-Z0-9]{2,18}USDT', t.get('symbol', '')) and extras.num(t.get('quoteVolume'))
            and (coins is None or t['symbol'] in coins) and t['symbol'][:-4] not in STABLE]
    rows.sort(key=lambda t: -extras.num(t['quoteVolume']))
    syms = [t['symbol'] for t in rows[:top]]
    for must in ('BTCUSDT', 'ETHUSDT', 'SOLUSDT'):
        if must not in syms:
            syms.append(must)
    return syms

def history(sym, now):
    k = extras.get(f'{FAPI}/fapi/v1/klines?symbol={sym}&interval=1d&limit=400')
    bars = {}
    for r in k:
        if int(r[6]) < now and float(r[4]) > 0:
            bars[int(r[0])] = (float(r[4]), float(r[7]))  # close, quote volume
    fund = {}
    try:
        for r in extras.get(f'{FAPI}/fapi/v1/fundingRate?symbol={sym}&limit=1000'):
            d = int(r['fundingTime']) // DAY * DAY
            v = extras.num(r.get('fundingRate'))
            if v is not None:
                fund.setdefault(d, []).append(v)
    except Exception:
        pass
    return bars, {d: sum(v) for d, v in fund.items()}  # daily funding paid by longs (sum of settlements)

def build(top=40):
    now = int(time.time() * 1000)
    syms = universe(top)
    with ThreadPoolExecutor(6) as ex:
        data = dict(zip(syms, ex.map(lambda s: extras.part(history, s, now), syms)))
    data = {s: v for s, v in data.items() if v and len(v[0]) >= 120}
    if 'BTCUSDT' not in data:
        raise ValueError('no BTC history')
    days = sorted(set().union(*[set(b) for b, _ in data.values()]))
    coins = sorted(data)
    close = {c: data[c][0] for c in coins}
    ret = {c: {} for c in coins}
    for c in coins:
        for i in range(1, len(days)):
            a, b = close[c].get(days[i - 1]), close[c].get(days[i])
            if a and b:
                ret[c][days[i]] = math.log(b[0] / a[0])
    btc = ret['BTCUSDT']

    def exposures(ti):
        """Raw style values using data up to and including days[ti]."""
        d = days[ti]
        win = lambda n: days[max(0, ti - n + 1): ti + 1]
        raw = {k: {} for k in range(6)}
        w = {}
        for c in coins:
            if d not in ret[c]:
                continue
            d90 = [x for x in win(90) if x in ret[c] and x in btc]
            d30 = [x for x in win(30) if x in ret[c]]
            if len(d90) < 60 or len(d30) < 25:
                continue
            xb = [btc[x] for x in d90]; yc = [ret[c][x] for x in d90]
            mb, my = sum(xb) / len(xb), sum(yc) / len(yc)
            vb = sum((v - mb) ** 2 for v in xb)
            beta = sum((xb[i] - mb) * (yc[i] - my) for i in range(len(xb))) / vb if vb else 1.0
            mom_days = days[max(0, ti - 32): ti - 1]
            rev_days = days[max(0, ti - 2): ti + 1]
            mom = sum(ret[c].get(x, 0) for x in mom_days)
            rev = sum(ret[c].get(x, 0) for x in rev_days)
            dv = [close[c][x][1] for x in win(30) if x in close[c]]
            size = math.log(sum(dv) / len(dv)) if dv and sum(dv) > 0 else None
            res = [ret[c][x] - beta * btc.get(x, 0) for x in d30]
            mr = sum(res) / len(res)
            vol = math.sqrt(sum((v - mr) ** 2 for v in res) / (len(res) - 1))
            fdays = [x for x in win(7) if x in data[c][1]]
            carry = sum(data[c][1][x] for x in fdays) / len(fdays) if len(fdays) >= 3 else None
            for k, v in enumerate([beta, mom, -rev, size, vol, carry]):
                raw[k][c] = v
            w[c] = math.sqrt(sum(dv) / len(dv)) if dv else 1.0
        if len(w) < 10:
            return None, None, None
        z = [standardize(raw[k], w) for k in range(6)]
        X = {c: [1.0] + [z[k][c] for k in range(6)] for c in w}
        return X, w, raw[0]

    fac_rets, spec, r2s, dates = [], {c: [] for c in coins}, [], []
    start = next(i for i, d in enumerate(days) if i >= 100)
    for ti in range(start, len(days) - 1):
        X, w, _ = exposures(ti)
        if not X:
            continue
        nd = days[ti + 1]
        cs = [c for c in X if nd in ret[c]]
        if len(cs) < 10:
            continue
        y = [ret[c][nd] for c in cs]
        f = wls([X[c] for c in cs], y, [w[c] for c in cs])
        if not f:
            continue
        fit = [sum(X[c][k] * f[k] for k in range(7)) for c in cs]
        u = [y[i] - fit[i] for i in range(len(cs))]
        W = sum(w[c] for c in cs); ym = sum(w[c] * y[i] for i, c in enumerate(cs)) / W
        sst = sum(w[c] * (y[i] - ym) ** 2 for i, c in enumerate(cs)); sse = sum(w[c] * u[i] ** 2 for i, c in enumerate(cs))
        r2s.append(1 - sse / sst if sst > 0 else 0)
        fac_rets.append(f); dates.append(nd)
        for i, c in enumerate(cs):
            spec[c].append((nd, u[i]))
    n = len(fac_rets)
    if n < 60:
        raise ValueError('not enough history')
    wt = ewma_weights(n, 90)
    mu = [sum(wt[t] * fac_rets[t][k] for t in range(n)) for k in range(7)]
    cov = [[sum(wt[t] * (fac_rets[t][a] - mu[a]) * (fac_rets[t][b] - mu[b]) for t in range(n)) for b in range(7)] for a in range(7)]
    svar = {}
    for c, rows in spec.items():
        if len(rows) >= 30:
            ww = ewma_weights(len(rows), 60)
            svar[c] = sum(ww[i] * rows[i][1] ** 2 for i in range(len(rows)))
    avg = sum(svar.values()) / len(svar)
    svar = {c: 0.7 * v + 0.3 * avg for c, v in svar.items()}
    Xnow, _, rawbeta = exposures(len(days) - 1)
    stats = []
    for k in range(7):
        s = [f[k] for f in fac_rets]
        m = sum(s) / n; sd = math.sqrt(sum((v - m) ** 2 for v in s) / (n - 1))
        stats.append(dict(name=FACTORS[k], help=FACTOR_HELP[k], vol=sd * math.sqrt(365), mean=m * 365, t=m / sd * math.sqrt(n) if sd else 0,
                          last30=sum(s[-30:]), last7=sum(s[-7:])))
    last = days[-1]
    coin_rows = []
    for c in sorted(Xnow or {}, key=lambda c: c != 'BTCUSDT'):
        if c not in svar:
            continue
        coin_rows.append(dict(s=c, x=[round(v, 4) for v in Xnow[c]], beta=round(rawbeta.get(c, 1.0), 3), spec=math.sqrt(svar[c]), price=close[c][last][0] if last in close[c] else None))
    keep = dates[-365:]
    rets_hist = {c: [round(ret[c].get(d, 0.0), 6) if d in ret[c] else None for d in keep] for c in coins}
    return dict(factors=FACTORS, help=FACTOR_HELP, stats=stats, cov=cov, r2=sum(r2s[-90:]) / len(r2s[-90:]),
                coins=coin_rows, dates=keep, factorReturns=[[round(v, 6) for v in f] for f in fac_rets[-365:]],
                returns=rets_hist, universe=len(coins), days=n, asof=last,
                source='Binance USDⓈ-M 공개 일봉·펀딩 · 코인 %d개 · 횡단면 가중회귀 %d일' % (len(coins), n))

# ---- historical crisis replays (actual daily moves; coins that did not trade then use beta x BTC) ----
SCENARIOS = [
    ('코로나 폭락', '2020-03-11', '2020-03-13'),
    ('중국 채굴 금지 폭락', '2021-05-18', '2021-05-19'),
    ('루나·UST 붕괴', '2022-05-05', '2022-05-12'),
    ('FTX 파산', '2022-11-06', '2022-11-09'),
    ('엔 캐리 청산', '2024-08-02', '2024-08-05'),
    ('10월 대규모 강제청산', '2025-10-09', '2025-10-10'),
]
STRESS_COINS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT']

def day_ms(s):
    y, m, d = map(int, s.split('-'))
    import calendar
    return calendar.timegm((y, m, d, 0, 0, 0)) * 1000

def move(sym, a, b):
    k = extras.get(f'{FAPI}/fapi/v1/klines?symbol={sym}&interval=1d&startTime={day_ms(a)}&endTime={day_ms(b)}&limit=20')
    k = [r for r in k if int(r[0]) in (day_ms(a), day_ms(b))]
    if len(k) != 2:
        return None
    return float(k[1][4]) / float(k[0][4]) - 1  # close(a) -> close(b)

def stress():
    out = []
    for name, a, b in SCENARIOS:
        with ThreadPoolExecutor(6) as ex:
            moves = dict(zip(STRESS_COINS, ex.map(lambda s: extras.part(move, s, a, b), STRESS_COINS)))
        out.append(dict(name=name, start=a, end=b, moves={k: v for k, v in moves.items() if v is not None}))
    return dict(scenarios=out, note='시작일 종가 → 끝일 종가, 바이낸스 선물 일봉')

def serve(path):
    try:
        with lock:
            if path == 'model':
                if not state['model'] or time.time() - state['at'] > 6 * 3600:
                    state['model'] = build(); state['model']['at'] = int(time.time() * 1000); state['at'] = time.time()
                return state['model'], 200
            if path == 'stress':
                if not state['stress'] or time.time() - state['stress_at'] > 24 * 3600:
                    state['stress'] = stress(); state['stress']['at'] = int(time.time() * 1000); state['stress_at'] = time.time()
                return state['stress'], 200
    except Exception:
        return {}, 502
    return {}, 404
