"""QuantDesk 1.6 (Trading- edition). Serve the HTML and a fixed list of public Binance market-data reads."""
import markets, argparse, intel, stocks, social, extras, barra
import json
import re
import webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from urllib.parse import urlsplit

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kw):
        return None

SYMBOL = r'[A-Z0-9]{2,18}USDT'
queries = re.compile(
    r'/fapi/v1/(?:time|exchangeInfo)|'
    rf'/fapi/v1/(?:ticker/24hr|premiumIndex)(?:\?symbol={SYMBOL})?|'
    rf'/api/v3/ticker/24hr\?symbol={SYMBOL}|'
    rf'/(?:api/v3|fapi/v1)/klines\?symbol={SYMBOL}&interval=(?:1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w|1M)&limit=600|'
    rf'/futures/data/(?:openInterestHist|globalLongShortAccountRatio|topLongShortPositionRatio)\?symbol={SYMBOL}&period=5m&limit=49'
)
page = (Path(__file__).parent/'QuantDesk.html').read_text('utf-8')
page = page.replace('connect-src https://fapi.binance.com https://api.binance.com', "connect-src 'self'")
page = page.replace("fetch((path.startsWith('/api/v3/')?'https://api.binance.com':'https://fapi.binance.com')+path", "fetch('/public'+path").replace("credentials:'omit'","credentials:'same-origin'")
page = page.replace('name="qd-mode" content="file"', 'name="qd-mode" content="server"')
page = page.encode('utf-8')

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def reply(self, data, code=200, html=False, retry=None):
        self.send_response(code)
        self.send_header('Content-Type', ('text/html' if html else 'application/json')+'; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        if retry and retry.isdigit():
            self.send_header('Retry-After',retry)
        self.end_headers()
        if self.command!='HEAD':
            try:
                self.wfile.write(data)
            except (BrokenPipeError,ConnectionResetError):
                pass
    def do_HEAD(self):
        if self.path=='/':
            self.reply(page,html=True)
        else:
            self.reply(b'{}',404)
    def do_GET(self):
        if self.headers.get('Sec-Fetch-Site')=='cross-site' and self.path!='/':
            return self.reply(b'{}',404)
        if self.path in ('/extra/barra/model','/extra/barra/stress'):
            data,status=barra.serve(self.path[13:])
            return self.reply(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode(),status)
        if self.path.startswith('/extra/'):
            data,status=extras.serve(self.path[7:])
            return self.reply(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode(),status)
        if self.path.startswith('/market/'):
            data,status=markets.serve(self.path[8:])
            return self.reply(json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode(),status)
        profile=re.fullmatch(r'/profile/([a-zA-Z0-9_]{1,15})',self.path)
        if profile:
            return self.reply(json.dumps(social.profile(profile[1]),ensure_ascii=False).encode())
        if self.path=='/social':
            return self.reply(json.dumps(social.snapshot(),ensure_ascii=False).encode())
        m=re.fullmatch(r'/stocks/([A-Z0-9.-]{1,12})/(5d|1y|5y)',self.path)
        if m:
            val=stocks.read_stock(*m.groups())
            return self.reply(json.dumps(val,allow_nan=False).encode(),200 if val else 502)
        if urlsplit(self.path).path in ('/','/QuantDesk.html'):
            return self.reply(page,html=True)
        if self.path.startswith('/intel/') and self.headers.get('Sec-Fetch-Site')!='cross-site':
            group=self.path[7:]
            if group in intel.groups:
                return self.reply(json.dumps(intel.collect(group),ensure_ascii=False,allow_nan=False).encode('utf8'))
        if not self.path.startswith('/public/') or self.headers.get('Sec-Fetch-Site')=='cross-site':
            return self.reply(b'{}',404)
        path=self.path[len('/public'):]
        if not queries.fullmatch(path):
            return self.reply(b'{}',404)
        try:
            with build_opener(NoRedirect).open(('https://api.binance.com' if path.startswith('/api/v3/') else 'https://fapi.binance.com')+path, timeout=8) as upstream:
                body=upstream.read(8000000)
                json.loads(body)
        except HTTPError as err:
            return self.reply(b'{}',err.code if err.code>=400 else 502,retry=err.headers.get('Retry-After'))
        except (OSError,ValueError):
            return self.reply(b'{}',502)
        self.reply(body)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--cloud-preview',action='store_true',help='For an owner-authenticated cloud port only')
    parser.add_argument('--no-open',action='store_true')
    parser.add_argument('--companion',action='store_true',help='Private loopback for the authenticated Node dashboard')
    args=parser.parse_args()
    if args.companion:
        if args.cloud_preview:parser.error('Only one mode at a time')
        page=page.replace(b'<title>',b'<meta name="qd-bot" content="connected"><title>')
        args.no_open=True
    social.start()
    address=('0.0.0.0',3000) if args.cloud_preview else ('127.0.0.1',8765 if args.companion else 0)
    with ThreadingHTTPServer(address,Handler) as server:
        url=f'http://127.0.0.1:{server.server_port}/'
        print('QuantDesk 1.6',url,'(Ctrl+C to stop)',flush=True)
        if not args.cloud_preview and not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
