import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { marketSentiment } from '../src/bots/sentiment.js';
import { Reporter } from '../src/bots/reporter.js';

const fakeClient = (fail = []) => ({
  async public(_m, p) {
    if (fail.includes(p)) throw new Error('boom');
    return {
      '/fapi/v1/premiumIndex': { markPrice: '55.61', lastFundingRate: '0.00008685' },
      '/fapi/v1/openInterest': { openInterest: '9331022.94' },
      '/futures/data/openInterestHist': [{ sumOpenInterestValue: '500' }, { sumOpenInterestValue: '510' }],
      '/futures/data/globalLongShortAccountRatio': [{ longAccount: '0.7618' }],
      '/futures/data/topLongShortPositionRatio': [{ longAccount: '0.6151' }],
      '/futures/data/takerlongshortRatio': [{ buySellRatio: '0.9804' }],
    }[p];
  },
});

test('sentiment: parses all fields', async () => {
  const s = await marketSentiment(fakeClient(), 'SOLUSDT');
  assert.equal(s.fundingRatePct, 0.00869);
  assert.equal(s.oiChangePct, 2);
  assert.equal(s.crowdLongPct, 76.2);
  assert.equal(s.topTraderLongPct, 61.5);
  assert.equal(s.takerBuySellRatio, 0.9804);
  assert.equal(s.fields, 8);
});

test('sentiment: a failing endpoint only drops its own fields', async () => {
  const s = await marketSentiment(fakeClient(['/futures/data/globalLongShortAccountRatio', '/fapi/v1/premiumIndex']), 'SOLUSDT');
  assert.equal(s.crowdLongPct, undefined);
  assert.equal(s.fundingRatePct, undefined);
  assert.equal(s.topTraderLongPct, 61.5);
});

test('reporter: sentiment is written and uploaded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-'));
  const r = new Reporter(dir, { quiet: true });
  const puts = {};
  r.attachStore({ put: async (k, v) => { puts[k] = v; }, get: async () => null }, 'p');
  r.sentiment({ symbol: 'SOLUSDT', crowdLongPct: 70 });
  await r.flush();
  assert.match(puts['p/sentiment.jsonl'], /crowdLongPct/);
});
