// Barra-lite check from the command line (analysis only, never trades).
// Usage: npm run riskcheck                       → BTC/ETH/SOL betas, correlations, volatility
//        npm run riskcheck -- SOLUSDT=-36 ETHUSDT=40 25   → also the risk of that book (USDT notional, - = short) on 25 USDT equity
import { BinanceClient } from './lib/binanceClient.js';
import { DataBot, SpotDataBot, SPOT_DATA_URL } from './bots/data.js';
import { riskModel, portfolioRisk } from './lib/riskmodel.js';

const args = process.argv.slice(2);
const exposures = Object.fromEntries(args.filter(a => a.includes('=')).map(a => { const [k, v] = a.split('='); return [k.toUpperCase(), Number(v)]; }));
const equity = Number(args.find(a => !a.includes('=')) || 0);
const symbols = [...new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', ...Object.keys(exposures)])];

let data = new DataBot(new BinanceClient({ baseUrl: 'https://fapi.binance.com' }));
try { await data.symbolFilters(symbols); } catch { data = new SpotDataBot(new BinanceClient({ baseUrl: SPOT_DATA_URL })); }
const series = {};
for (const s of symbols) series[s] = await data.candles(s, '4h', 600);
const m = riskModel(series);

console.log(`\n위험 모델 (최근 ${m.days}일, 4시간 봉, 기준 BTC, 시세: ${data.source})\n`);
console.table(Object.fromEntries(m.symbols.map(s => [s, { '하루 변동성%': m.coins[s].dailyVolPct, '1년 변동성%': m.coins[s].yearlyVolPct, 'BTC 베타': m.coins[s].betaToBench }])));
console.log('상관관계 (1 = 똑같이 움직임)');
console.table(m.corr);
if (Object.keys(exposures).length) {
  const p = portfolioRisk(m, exposures, equity);
  console.log('포지션 묶음의 위험');
  console.table({
    '보통 하루 흔들림(USDT)': p.dailyRiskUsdt, '잔고 대비(%)': p.dailyRiskPct, '20일에 한 번 나쁜 날(USDT)': p.bad95Usdt,
    '분산 효과(1=없음)': p.diversification, 'BTC 환산 노출(USDT)': p.btcEquivalentUsdt,
  });
  console.log('위험 기여도(%)', p.contributionPct);
  for (const w of p.warnings) console.log('⚠️ ', w);
}
console.log('\n분석용입니다. 매매에는 쓰지 않습니다.');
