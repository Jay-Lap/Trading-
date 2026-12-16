"""Deterministic checks. No external requests or credentials required."""
import os,unittest
from datetime import datetime
from unittest.mock import patch
import markets as m

def utc(s):
    return int(datetime.fromisoformat(s+'+00:00').timestamp())
def data(prices,date='2026-12-15T21:00',price=327.68):
    result={'timestamp':[utc(t) for t,_ in prices],
            'meta':dict(symbol='AAPL',currency='USD',regularMarketTime=utc(date),regularMarketPrice=price),
            'indicators':{'quote':[dict(open=[329]*len(prices),high=[333]*len(prices),low=[320]*len(prices),
                                       close=[c for _,c in prices],volume=[101]*len(prices))]}}
    return {'chart':{'result':[result]}}
class Prices(unittest.TestCase):
    def setUp(self):m.cache.clear()
    def test_close_repair(self):
        rows=[('2026-12-14T14:30',332.67),('2026-12-15T14:30',None)]
        with patch.object(m,'get',return_value=data(rows)):
            self.assertEqual(m.chart('AAPL','1d')['bars'][-1][4],327.68)
            self.assertEqual(m.chart('AAPL','1w')['bars'],[[utc('2026-12-14T14:30')*1000,329,333,320,327.68,202]])
        for invalid in [data(rows,price=399),data(rows,'2026-12-16T21:00')]:
            with patch.object(m,'get',return_value=invalid):
                actual=m.chart('AAPL','1d')
                self.assertFalse(actual['repaired'])
                self.assertEqual(actual['bars'][-1][4],332.67)
    def test_kr_afterhours(self):
        rows=[dict(localDateTime='20261216'+d,openPrice=p,highPrice=p,lowPrice=p,currentPrice=p,accumulatedTradingVolume=100)
              for d,p in [('085900',100),('090000',170000),('153000',174000),('180000',175000)]]
        with patch.object(m,'get',return_value=rows):
            a=m.chart('005930.KS','1m')
            self.assertEqual(len(a['bars']),2)
            self.assertEqual(a['stamp'],1000*utc('2026-12-16T06:30'))
            self.assertEqual(a['bars'][-1][4],174000)
            self.assertEqual(a['currency'],'KRW')
    def test_us_closing_print(self):
        rows=[('2026-12-15T20:59',327.63),('2026-12-15T21:00',327.68),('2026-12-15T21:02',330)]
        with patch.object(m,'get',return_value=data(rows)):
            b=m.chart('AAPL','1m')['bars']
            self.assertEqual(len(b),1)
            self.assertEqual(b[0][4:6],[327.68,202])
    def test_clock(self):
        for month,hour in [('Jul',13),('Dec',14)]:
            s=m.sale(dict(lastTradeTimestamp=month+' 16, 2026 9:30 AM ET',lastSalePrice='$1,234.56'),'test')
            self.assertEqual(s['label'],'정규장 체결')
            self.assertEqual(s['price'],1234.56)
            self.assertEqual(datetime.fromtimestamp(s['stamp']/1000,m.UTC).hour,hour)
    def test_route_filter(self):
        for path in ('chart/TSLA/2d','chain/AAPL/coin','crypto/../../admin/1m','krx/abc/20261215','quote/a/etf','https://example.org'):
            self.assertEqual(m.serve(path)[1],404)
        with patch.dict(os.environ,{},clear=True):self.assertTrue(m.serve('krx/kso/20261215')[0]['missing'])
    def test_empty_nasdaq(self):
        rows=[{'expirygroup':'December 18, 2099'},{'strike':'330.00','drillDownURL':'/test/aapl--991218c00330000','p_Last':'--','c_Last':'1.22'}]
        with patch.object(m,'get',side_effect=[{'data':None},{'data':{'table':{'rows':rows}}}]):
            r=m.options('AAPL','stocks')['rows'][0]
            self.assertEqual(r['C']['code'],'AAPL991218C00330000')
            self.assertIsNone(r['P']['last'])
class Board(unittest.TestCase):
    def fake(self,url):
        if 'naver' in url:
            assert url.endswith('/005930,000660')
            return {'datas':[{'itemCode':'005930','closePrice':'174,800','fluctuationsRatio':'1.81','marketStatus':'CLOSE','localTradedAt':'2026-12-16T20:00:00+09:00',
                              'overMarketPriceInfo':{'overPrice':'174,700','fluctuationsRatio':'-0.06','tradingSessionType':'AFTER_MARKET','localTradedAt':'2026-12-16T20:00:00+09:00'}},
                             {'itemCode':'000660','closePrice':'1,179,000','fluctuationsRatio':'-2.08','marketStatus':'OPEN'}]}
        if '/QQQ/' in url:
            assert 'assetclass=etf' in url
            return {'data':{'symbol':'QQQ','marketStatus':'Pre-Market','primaryData':{'lastSalePrice':'$626.53','percentageChange':'+0.45%'}}}
        if '/AAPL/' in url:
            return {'data':{'symbol':'AAPL','marketStatus':'U.S. Trading Session','primaryData':{'lastSalePrice':'$327.335','percentageChange':'-0.11%'}}}
        raise ValueError('down')
    def test_board(self):
        m.cache.clear()
        with patch.object(m,'get',side_effect=self.fake):
            d,code=m.serve('board/AAPL:s,QQQ:e,BAD:s,005930.KS,000660.KS')
        self.assertEqual(code,200)
        r={x['k']:x for x in d['rows']}
        self.assertEqual(set(r),{'AAPL','QQQ','005930.KS','000660.KS'})   # failing symbol left out
        self.assertEqual((r['AAPL']['price'],r['AAPL']['ch'],r['AAPL']['status']),(327.335,-0.11,'장중'))
        self.assertEqual((r['QQQ']['ch'],r['QQQ']['status']),(0.45,'프리마켓'))
        self.assertEqual((r['005930.KS']['price'],r['005930.KS']['ext']['label'],r['000660.KS']['ch']),(174800,'NXT 애프터',-2.08))
    def test_board_routes(self):
        for bad in ['board/aapl:s','board/AAPL','board/'+','.join(['AAPL:s']*41),'board/AAPL:s,,QQQ:e']:
            self.assertEqual(m.serve(bad)[1],404,bad)

if __name__=='__main__':unittest.main()

