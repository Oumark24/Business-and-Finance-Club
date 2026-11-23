import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MARKET_QUOTES,
  FICTIONAL_MARKET_ASSETS,
  advanceFictionalMarket,
  calculatePortfolioTotalsCents,
  calculatePositionGainLossCents,
  calculatePositionValueCents,
  calculateRealizedGainLossCents,
  createFictionalMarket,
  getFictionalMonthlyChangeBps,
  normalizeFictionalMarket
} from '../src/sim/investing-economy.js';

test('fictional starter market preserves the existing invented assets and practice prices', () => {
  const market = createFictionalMarket();
  assert.equal(market.currentMonthId, '2026-11');
  assert.deepEqual(market.quotes.map(({ symbol, price_cents }) => ({ symbol, price_cents })), DEFAULT_MARKET_QUOTES);
  assert.ok(market.quotes.every((quote) => quote.change_cents === 0 && quote.change_bps === 0));
});

test('health-care fixture broadens the practice market and backfills older local saves safely', () => {
  const healthAsset = FICTIONAL_MARKET_ASSETS.find(({ symbol }) => symbol === 'VITA');
  assert.deepEqual(healthAsset, {
    symbol: 'VITA',
    name: 'Vital Care Co.',
    sector: 'Health care',
    description: 'A made-up health and wellness company.'
  });

  const oldQuotes = DEFAULT_MARKET_QUOTES
    .filter(({ symbol }) => symbol !== 'VITA')
    .map((quote) => ({ ...quote, price_cents: quote.price_cents + 10 }));
  const oldMarket = { currentMonthId: '2026-11', quotes: oldQuotes };
  const originalOldMarket = structuredClone(oldMarket);
  const normalized = normalizeFictionalMarket(oldMarket);

  assert.deepEqual(normalized.quotes.map(({ symbol }) => symbol), FICTIONAL_MARKET_ASSETS.map(({ symbol }) => symbol));
  assert.equal(normalized.quotes.find(({ symbol }) => symbol === 'ORB').price_cents, 1210);
  assert.equal(normalized.quotes.find(({ symbol }) => symbol === 'VITA').price_cents, 1350);
  assert.deepEqual(oldMarket, originalOldMarket, 'normalization leaves the saved market untouched');
});

test('legacy browser state without a saved market receives a safe fictional baseline', () => {
  assert.deepEqual(normalizeFictionalMarket(undefined), createFictionalMarket());
  assert.deepEqual(normalizeFictionalMarket({ currentMonthId: 'not-a-month', quotes: [] }), createFictionalMarket());
});

test('market price movement is deterministic, bounded, and does not mutate its saved input', () => {
  const before = createFictionalMarket();
  const original = structuredClone(before);
  const first = advanceFictionalMarket(before, '2026-12');
  const repeated = advanceFictionalMarket(before, '2026-12');

  assert.equal(first.advanced, true);
  assert.equal(first.market.currentMonthId, '2026-12');
  assert.deepEqual(first.market, repeated.market);
  assert.deepEqual(before, original);
  assert.ok(first.market.quotes.some((quote) => quote.price_cents !== before.quotes.find((item) => item.symbol === quote.symbol).price_cents));
  for (const quote of first.market.quotes) {
    assert.ok(Math.abs(quote.change_bps) <= 450);
    assert.ok(quote.price_cents > 0);
    assert.equal(quote.change_cents, quote.price_cents - before.quotes.find((item) => item.symbol === quote.symbol).price_cents);
  }
});

test('a repeated or older game month does not move the shared fictional market twice', () => {
  const december = advanceFictionalMarket(createFictionalMarket(), '2026-12').market;
  assert.deepEqual(advanceFictionalMarket(december, '2026-12'), { market: december, advanced: false });
  assert.deepEqual(advanceFictionalMarket(december, '2026-11'), { market: december, advanced: false });
});

test('catch-up is equivalent to each sequential posted game month', () => {
  const baseline = createFictionalMarket();
  const throughJanuary = advanceFictionalMarket(baseline, '2027-01').market;
  const sequential = advanceFictionalMarket(advanceFictionalMarket(baseline, '2026-12').market, '2027-01').market;
  assert.deepEqual(throughJanuary, sequential);
});

test('portfolio totals report current fictional value and unrealized gains or losses in integer cents', () => {
  const positions = [
    { symbol: 'ORB', shares: 3, cost_basis_cents: 3600 },
    { symbol: 'NOVA', shares: 2, cost_basis_cents: 1800 }
  ];
  const quotes = [
    { symbol: 'ORB', price_cents: 1300 },
    { symbol: 'NOVA', price_cents: 800 }
  ];
  assert.equal(calculatePositionValueCents(positions[0], quotes[0]), 3900);
  assert.equal(calculatePositionGainLossCents(positions[0], quotes[0]), 300);
  assert.deepEqual(calculatePortfolioTotalsCents(positions, quotes, -125), {
    costBasisCents: 5400,
    currentValueCents: 5500,
    unrealizedGainLossCents: 100,
    realizedGainLossCents: -125
  });

  const fallingQuote = { symbol: 'NOVA', price_cents: 700 };
  assert.equal(calculatePositionGainLossCents(positions[1], fallingQuote), -400);
});

test('realized gain/loss uses net sale proceeds minus the released fee-inclusive practice basis', () => {
  assert.equal(calculateRealizedGainLossCents(2570, 2400), 170);
  assert.equal(calculateRealizedGainLossCents(2050, 2400), -350);
  assert.throws(() => calculateRealizedGainLossCents(-1, 100), RangeError);
});

test('invalid market symbols, months, and unsafe values are rejected or safely reset', () => {
  assert.throws(() => getFictionalMonthlyChangeBps('FAKE', '2026-12'), RangeError);
  assert.throws(() => advanceFictionalMarket(createFictionalMarket(), '2026-13'), RangeError);
  const malformed = normalizeFictionalMarket({
    currentMonthId: '2026-12',
    quotes: [{ symbol: 'ORB', price_cents: Number.MAX_SAFE_INTEGER + 1, change_bps: 9000 }]
  });
  assert.equal(malformed.quotes.find(({ symbol }) => symbol === 'ORB').price_cents, 1200);
  assert.equal(malformed.quotes.find(({ symbol }) => symbol === 'ORB').change_bps, 0);
  assert.throws(() => calculatePositionValueCents({ shares: 1000000, cost_basis_cents: 0 }, { price_cents: Number.MAX_SAFE_INTEGER }), RangeError);
});
