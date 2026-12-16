"""Use a staging dashboard with synthetic records in a temporary directory. No worker."""
from datetime import datetime, timezone
from pathlib import Path
from http.client import HTTPConnection
import json, secrets, os, subprocess, sys, base64, time, tempfile
from social import accept, snapshot, TAG, rules

def test_social():
    now=datetime.now(timezone.utc).isoformat()
    mock={'data':{'text':'<b>테스트</b>','author_id':'01','id':'5678910','created_at':now},
          'includes':{'users':[{'username':'elonmusk','id':'01','name':'Demo'}]},'matching_rules':[{'tag':TAG}]}
    assert not accept(dict(mock,matching_rules=[]))
    assert accept(mock) and not accept(mock)
    assert len(snapshot()['posts'])==1
    assert all(len(v['value'])<512 for v in rules())

def check(root):
    with tempfile.TemporaryDirectory() as d:
        data=Path(d)
        pw=secrets.token_urlsafe(25)
        auth='Basic '+base64.b64encode(('reader:'+pw).encode()).decode()
        now=datetime.now(timezone.utc).isoformat()
        status=dict(time=now,interval='4h',mode='paper',equity=10000,equityPeak=11000,dailyHalted=False,
          positions=[dict(symbol='SOLUSDT',side='SHORT',qty=10,notional=550,entry=60,mark=55,pnl=50,stop=64,takeProfit=51)])
        (data/'status.json').write_text(json.dumps(status))
        (data/'decisions.jsonl').write_text(json.dumps(dict(symbol='SOLUSDT',time=now,decision='KEEP',reason='test <img src=x>')))
        port=3188
        env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','SYSTEMROOT','LANG','SSL_CERT_FILE','SSL_CERT_DIR')}
        env.update(QD_PATH='/review',QD_OLD_PATH='/quant',QD_ENABLED='1',QD_HOME='1',DASHBOARD_PASSWORD=pw,PORT=str(port))
        proc=subprocess.Popen([sys.executable,'quantdesk/run-dashboard.py',str(data)],cwd=root,env=env)
        def call(path,login=True,method='GET'):
            c=HTTPConnection('127.0.0.1',port,timeout=10)
            try:
                c.request(method,path,headers={'Authorization':auth} if login else {})
                r=c.getresponse()
                return r.status,r.getheader('location'),r.read()
            finally:c.close()
        try:
            for _ in range(100):
                if proc.poll() is not None:raise RuntimeError('Startup failed')
                try:
                    if call('/health',False)[0]==200:break
                except OSError:time.sleep(.1)
            for path in ['/','/classic','/api/all','/review','/quant','/social','/stocks/AAPL/1y','/market/chart/AAPL/1m','/public/api/v3/klines','/intel/news']:
                assert call(path,False)[0]==401,path
            assert call('/review',True,'POST')[0]==405
            assert call('/quant')[:2]==(302,'/review')
            assert call('/classic')[0]==200
            assert call('/')[2]==call('/review')[2]
            assert b'qd-bot' in call('/review')[2]
            assert json.loads(call('/social')[2])['state']=='off'
            assert json.loads(call('/api/all')[2])['status']==status
            assert call('/public/fapi/v1/order')[0]==404
            assert call('/public/api/v3/order')[0]==404
            assert call('/market/chart/AAPL/invalid')[0]==404
            assert call('/market/krx/kso/20261215')[0]==200
            if '--browser' in sys.argv:
                from playwright.sync_api import sync_playwright
                with sync_playwright() as pwright:
                    browser=pwright.chromium.launch(**({'executable_path':'/usr/bin/chromium'} if Path('/usr/bin/chromium').exists() else {}),args=['--no-sandbox'])
                    p=browser.new_page(http_credentials={'username':'reader','password':pw},viewport={'width':1440,'height':970})
                    errors=[]
                    p.on('pageerror',lambda e:errors.append(str(e)))
                    p.goto(f'http://127.0.0.1:{port}/quant')
                    p.click('nav [data-idx="9"]')
                    p.wait_for_selector('#botSummary:has-text("SHORT")')
                    assert p.locator('#botSummary img').count()==0
                    assert 'paper' in p.inner_text('#botSummary').lower()
                    p.click('#botRisk')
                    assert float(p.input_value('#wSOL'))==-550
                    assert float(p.input_value('#capital'))==10000
                    status['time']='2021-01-01T00:00:00Z'
                    (data/'status.json').write_text(json.dumps(status))
                    p.click('nav [data-idx="9"]')
                    p.wait_for_selector('#botRisk:disabled')
                    assert not errors,errors
                    browser.close()
            print('PASS • authentication, redirection, old UI, API, read-only records')
        finally:
            proc.terminate()
            proc.wait(timeout=12)
if __name__=='__main__':
    test_social()
    check(Path(sys.argv[1]).resolve())
