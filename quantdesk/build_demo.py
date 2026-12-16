"""Public demo page (no login): QuantDesk in browser-only mode + a saved market snapshot + an obviously
fake example bot. Never reads the real bot's records.  python3 build_demo.py snapshot.json out_dir"""
import json, math, sys, shutil, time, random
from pathlib import Path
from datetime import datetime, timezone, timedelta
root = Path(__file__).parent
snap = json.loads(Path(sys.argv[1]).read_text())
out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
page = (root / 'QuantDesk.html').read_text('utf8')  # build.py output (browser mode)

now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
iso = lambda d: d.isoformat().replace('+00:00', 'Z')
sol = next((r['price'] for r in snap['scanner']['rows'] if r['s'] == 'SOLUSDT'), 55.0)
rnd = random.Random(1)
entry = round(sol * 1.04, 2); qty = 6.0
decisions = []
for i in range(40):
    t = now - timedelta(hours=4 * i)
    conv = round(-0.35 - 0.2 * math.sin(i / 5) + rnd.uniform(-0.05, 0.05), 3)
    decisions.append(dict(time=iso(t), symbol='SOLUSDT', decision='KEEP' if i else 'KEEP', want=None, price=round(sol * (1 + 0.004 * math.sin(i / 3)), 2),
                          conviction=conv, adx=round(24 + 5 * math.cos(i / 7), 1), reason='위원회 확신 %.2f / 기준 ±0.5' % conv,
                          votes=[dict(a='trend', s='bearish', c=70), dict(a='breakout', s='neutral', c=50), dict(a='momentum', s='bearish', c=60), dict(a='regime', s='bearish', c=65)]))
journal = [
    dict(time=iso(now - timedelta(days=2, hours=3)), event='OPEN', symbol='SOLUSDT', side='SELL', qty=qty, price=entry, fee=0.17, reason='위원회 확신 -0.55 (ADX 28)'),
    dict(time=iso(now - timedelta(days=9)), event='CLOSE', symbol='SOLUSDT', side='BUY', qty=4, price=round(sol * 1.2, 2), pnl=48.6, fee=0.1, reason='거래소 익절 체결'),
    dict(time=iso(now - timedelta(days=13)), event='OPEN', symbol='SOLUSDT', side='SELL', qty=4, price=round(sol * 1.32, 2), fee=0.1, reason='위원회 확신 -0.62 (ADX 33)'),
    dict(time=iso(now - timedelta(days=20)), event='CLOSE', symbol='SOLUSDT', side='SELL', qty=3, price=round(sol * 1.5, 2), pnl=-21.3, fee=0.1, reason='손절 체결'),
    dict(time=iso(now - timedelta(days=22)), event='OPEN', symbol='SOLUSDT', side='BUY', qty=3, price=round(sol * 1.57, 2), fee=0.1, reason='위원회 확신 +0.53 (ADX 22)')]
eq = 1000 + 48.6 - 21.3 + (entry - sol) * qty
bot = dict(now=iso(now), startEquity=1000, stopDrawdownPct=35, reports=[], sentiment=[], decisions=decisions, journal=journal, riskModel=None,
           status=dict(time=iso(now), mode='demo', interval='4h', symbols=['SOLUSDT'], equity=round(eq, 2), equityPeak=round(max(eq, 1031), 2), tier='데모 (예시)',
                       riskPerTradePct=2, leverage=3, dailyHalted=False, book=None,
                       positions=[dict(symbol='SOLUSDT', side='SHORT', qty=qty, entry=entry, mark=sol, pnl=round((entry - sol) * qty, 2), notional=round(qty * sol, 2),
                                       stop=round(entry * 1.06, 2), takeProfit=round(entry * 0.86, 2), openedAt=journal[0]['time'])],
                       perf=dict(days=22, enoughDays=False, trades=2, winRatePct=50, profitFactor=2.28, avgWin=48.6, avgLoss=-21.3, expectancy=13.65, worstLosingStreak=1, maxDrawdownPct=2.4)))
demo = dict(at=snap['sentiment'].get('at', int(time.time() * 1000)), extra=snap, bot=bot)
inject = '<script>window.QD_DEMO=' + json.dumps(demo, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + '</script>'
banner = ('<div style="background:#2a2213;color:#edb86b;border-bottom:1px solid #5f482c;padding:9px 16px;font-size:13px;text-align:center">'
          '데모 사이트 · 로그인 없이 보는 예시입니다. <b>내 봇의 숫자는 가짜 예시 데이터</b>이고, 실시간 코인 시세는 바이낸스에서 직접 받습니다. 주문 기능 없음.</div>')
assert page.count('<script id="data"') == 1 and page.count('<body>') == 1
page = page.replace('<script id="data"', inject + '\n<script id="data"', 1).replace('<body>', '<body>' + banner, 1)
page = page.replace('<title>트레이딩 데스크 · QuantDesk 1.6</title>', '<title>트레이딩 데스크 데모</title>')
page = page.replace('<link rel="manifest" href="/manifest.webmanifest">', '')
page = page.replace("img-src 'self' data:; manifest-src 'self';", "img-src 'self' data:;")
(out / 'index.html').write_text(page, 'utf8')
for n in (180, 192):
    shutil.copyfile(root.parent / f'src/dashboard/icons/icon-{n}.png', out / f'icon-{n}.png')
shutil.copyfile(root.parent / 'src/dashboard/icons/icon-180.png', out / 'apple-touch-icon.png')
print(out / 'index.html', (out / 'index.html').stat().st_size)
