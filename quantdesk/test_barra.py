"""Offline: synthetic market where returns = beta*market + momentum effect + noise. The model must run,
recover a positive momentum premium, keep covariance symmetric, and give every coin a specific risk."""
import json, math, random, unittest
import barra, extras

def synth(n_coins=25, days=400, seed=7):
    rnd = random.Random(seed)
    now = 1_800_000_000_000; start = (now // barra.DAY - days) * barra.DAY
    names = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] + [f'C{i}USDT' for i in range(n_coins - 3)]
    betas = {c: 1.0 if c == 'BTCUSDT' else rnd.uniform(0.6, 1.8) for c in names}
    px = {c: 100.0 for c in names}; series = {c: [] for c in names}; past = {c: [] for c in names}
    for d in range(days):
        m = rnd.gauss(0, 0.03)
        for c in names:
            mom = sum(past[c][-32:-2]) if len(past[c]) > 32 else 0
            r = (m if c == 'BTCUSDT' else betas[c] * m + 0.02 * mom) + rnd.gauss(0, 0.02)
            past[c].append(r); px[c] *= math.exp(r)
            t = start + d * barra.DAY
            series[c].append([t, '0', '0', '0', str(px[c]), '0', t + barra.DAY - 1, str(1e7 * (1 + names.index(c)))])
    return now, names, series

class Barra(unittest.TestCase):
    def test_solve(self):
        x = barra.solve([[2, 1], [1, 3]], [3, 5])
        self.assertAlmostEqual(x[0], 0.8); self.assertAlmostEqual(x[1], 1.4)
    def test_standardize(self):
        z = barra.standardize({c: v for c, v in zip('abcdef', [1, 2, 3, 4, 5, None])}, {c: 1 for c in 'abcdef'})
        self.assertEqual(z['f'], 0.0); self.assertAlmostEqual(sum(z[c] for c in 'abcde'), 0, places=9)
    def test_build(self):
        now, names, series = synth()
        def get(u):
            if 'ticker/24hr' in u: return [dict(symbol=c, quoteVolume='1e9') for c in names]
            if 'klines' in u: return series[u.split('symbol=')[1].split('&')[0]]
            if 'fundingRate' in u: return []
            raise ValueError(u)
        extras.get, barra.time.time = get, (lambda: now / 1000)
        extras.perps['set'] = set(names); extras.perps['at'] = 1e18
        m = barra.build(top=40)
        self.assertEqual(len(m['factors']), 7)
        self.assertEqual(m['universe'], len(names))
        self.assertTrue(0.3 < m['r2'] < 1, m['r2'])
        mom = m['stats'][2]
        self.assertGreater(mom['t'], 2, mom)  # planted momentum premium is found
        for a in range(7):
            for b in range(7): self.assertAlmostEqual(m['cov'][a][b], m['cov'][b][a], places=12)
            self.assertGreaterEqual(m['cov'][a][a], 0)
        self.assertTrue(all(m['cov'][a][a] > 0 for a in range(6)))  # funding is empty in this fixture
        self.assertTrue(all(r['spec'] > 0 for r in m['coins']))
        json.dumps(m, allow_nan=False)

if __name__ == '__main__':
    unittest.main(verbosity=1)
