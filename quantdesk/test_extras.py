"""Offline checks for extras.py parsers (fixtures shaped like the real responses)."""
import unittest, time
import extras as x

class Extras(unittest.TestCase):
    def test_fng(self):
        rows = x.parse_fng({'data': [{'value': '6', 'value_classification': 'Extreme Fear', 'timestamp': '1797379200'},
                                     {'value': '5', 'value_classification': 'Extreme Fear', 'timestamp': '1797292800'},
                                     {'value': '999', 'timestamp': '1'}, {'value': 'x', 'timestamp': '2'}]})
        self.assertEqual([r[1] for r in rows], [5, 6])
    def test_stables(self):
        raw = [{'date': str(1700000000 + 86400 * i), 'totalCirculatingUSD': {'peggedUSD': 100 + i}} for i in range(40)]
        s = x.parse_stables(raw)
        self.assertAlmostEqual(s['d1'], 139 / 138 - 1)
        self.assertAlmostEqual(s['d30'], 139 / 109 - 1)
        self.assertIsNone(x.parse_stables(raw[:10]))
    def test_premium(self):
        p = x.parse_premium({'price': '43837.62', 'time': '2026-12-16T10:23:53.402879198Z'}, {'price': '43890.49'})
        self.assertAlmostEqual(p['premium'], 43837.62 / 43890.49 - 1)
        self.assertIsNotNone(p['cbTime'])
        self.assertIsNone(x.parse_premium({}, {'price': '1'}))
    def test_options_max_pain(self):
        yy = time.gmtime().tm_year % 100 + 1
        rows = [dict(instrument_name=f'BTC-25DEC{yy}-{k}-{t}', open_interest=oi, mark_iv=50)
                for k, t, oi in [(90000, 'C', 10), (100000, 'C', 5), (80000, 'P', 10), (90000, 'P', 1)]]
        rows.append(dict(instrument_name='BTC-PERPETUAL', open_interest=99))
        o = x.parse_options(rows, 95000)
        e = o['expiries'][0]
        self.assertEqual((e['callOI'], e['putOI']), (15, 11))
        # payoff at 80k: calls 0, puts 10*0+1*10000=10000; at 90k: calls 0, puts 0 -> 0 (lowest)
        self.assertEqual(e['maxPain'], 90000)
        self.assertAlmostEqual(o['pcr'], 11 / 15)
    def test_zscore(self):
        self.assertIsNone(x.zscore([1, 2], 3))
        self.assertAlmostEqual(x.zscore([0, 2] * 10, 1), 0)
    def test_routes(self):
        self.assertEqual(x.serve('nope')[1], 404)
        self.assertEqual(x.serve('options/DOGE')[1], 404)

if __name__ == '__main__':
    unittest.main(verbosity=1)
