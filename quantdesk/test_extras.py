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

class TruthTest(unittest.TestCase):
    RAW = b'''<?xml version="1.0"?><rss xmlns:truth="https://truthsocial.com/ns" xmlns:media="http://search.yahoo.com/mrss/" xmlns:ext="https://www.trumpstruth.org/rss-extensions"><channel>
<item><link>https://www.trumpstruth.org/statuses/1</link><description>&lt;p&gt;Hello &amp;amp; bye&lt;/p&gt;&lt;p&gt;line2&lt;/p&gt;</description><pubDate>Wed, 16 Dec 2026 18:05:00 +0000</pubDate><truth:originalUrl>https://truthsocial.com/@realDonaldTrump/1</truth:originalUrl><ext:postType>post</ext:postType></item>
<item><link>https://evil.example/x</link><description>&lt;p&gt;&lt;a href="https://a/b.jpg"&gt;https://a/b.jpg&lt;/a&gt;&lt;/p&gt;</description><pubDate>Wed, 16 Dec 2026 18:06:00 +0000</pubDate><truth:originalUrl>javascript:alert(1)</truth:originalUrl><media:content url="https://a/b.jpg"/></item>
<item><description>future</description><pubDate>Wed, 16 Dec 2099 18:06:00 +0000</pubDate></item>
</channel></rss>'''
    def test_parse(self):
        rows = x.parse_truth(self.RAW)
        self.assertEqual(len(rows), 2)                      # future item dropped
        img, post = rows                                     # newest first
        self.assertEqual(post['text'], 'Hello & bye\nline2')
        self.assertEqual(post['url'], 'https://truthsocial.com/@realDonaldTrump/1')
        self.assertEqual(post['archive'], 'https://www.trumpstruth.org/statuses/1')
        self.assertEqual((img['text'], img['media'], img['url'], img['archive']), ('', 1, '', ''))  # foreign links dropped
    def test_entities_refused(self):
        with self.assertRaises(ValueError):
            x.parse_truth(b'<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><rss/>')

if __name__ == '__main__':
    unittest.main(verbosity=1)
