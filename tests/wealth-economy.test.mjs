import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFictionalMarket } from '../src/sim/investing-economy.js';
import { createPropertyProfile, simulatePropertyMonth } from '../src/sim/property-economy.js';
import { createBusinessProfile, DEFAULT_BUSINESS_PLAN } from '../src/sim/small-business.js';
import {
  calculateMemberWealth,
  classifyMemberSocialClass,
  SOCIAL_CLASS_BANDS,
  SOCIAL_CLASS_POLICY_NOTE
} from '../src/sim/wealth-economy.js';

test('local wallet and savings form fictional member net worth without moving balances', () => {
  const input = { walletCents: 150000, savingsCents: 12000 };
  const wealth = calculateMemberWealth(input);

  assert.deepEqual(input, { walletCents: 150000, savingsCents: 12000 });
  assert.equal(wealth.walletAssetCents, 150000);
  assert.equal(wealth.savingsCents, 12000);
  assert.equal(wealth.totalAssetsCents, 162000);
  assert.equal(wealth.totalLiabilitiesCents, 0);
  assert.equal(wealth.netWorthCents, 162000);
  assert.equal(wealth.socialClass.id, 'starting');
  assert.match(wealth.socialClassPolicyNote, /fictional in-app tiers/i);
});

test('negative wallet cash is a liability while investments use current fictional quotes', () => {
  const market = createFictionalMarket();
  const wealth = calculateMemberWealth({
    walletCents: -500,
    savingsCents: 1000,
    positions: [{ symbol: 'ORB', shares: 2, cost_basis_cents: 2000 }],
    quotes: market.quotes.map((quote) => quote.symbol === 'ORB' ? { ...quote, price_cents: 1500 } : quote)
  });

  assert.equal(wealth.walletAssetCents, 0);
  assert.equal(wealth.walletDebtCents, 500);
  assert.equal(wealth.investmentValueCents, 3000);
  assert.equal(wealth.totalAssetsCents, 4000);
  assert.equal(wealth.totalLiabilitiesCents, 500);
  assert.equal(wealth.netWorthCents, 3500);
});

test('home value stays fixed while the outstanding mortgage is subtracted from fictional net worth', () => {
  const purchasedHome = createPropertyProfile({
    id: 'wealth-test-property',
    monthId: '2026-11',
    boroughId: 'bronx',
    apartmentId: 'shared-room',
    monthlyRentCents: 60000
  });
  const firstOwnerMonth = simulatePropertyMonth({ property: purchasedHome, monthId: '2026-12' });
  const wealth = calculateMemberWealth({ property: firstOwnerMonth.property });

  assert.equal(wealth.propertyValueCents, 6000000);
  assert.equal(wealth.propertyLoanCents, 5394624);
  assert.equal(wealth.propertyEquityCents, 605376);
  assert.equal(wealth.netWorthCents, 605376);
  assert.equal(wealth.socialClass.id, 'building');
});

test('business cash is included without valuing the fictional business or adding its startup cost again', () => {
  const business = {
    ...createBusinessProfile({
      id: 'wealth-test-business',
      currentMonthId: '2026-11',
      plan: DEFAULT_BUSINESS_PLAN
    }),
    cashCents: 125000
  };
  const wealth = calculateMemberWealth({ walletCents: 1000, business });

  assert.equal(wealth.businessCashCents, 125000);
  assert.equal(wealth.totalAssetsCents, 126000);
  assert.equal(wealth.netWorthCents, 126000);
});

test('fictional social-class tiers are deterministic at each boundary', () => {
  assert.equal(SOCIAL_CLASS_BANDS.length, 5);
  assert.equal(classifyMemberSocialClass(-1).id, 'in-debt');
  assert.equal(classifyMemberSocialClass(0).id, 'starting');
  assert.equal(classifyMemberSocialClass(499999).id, 'starting');
  assert.equal(classifyMemberSocialClass(500000).id, 'building');
  assert.equal(classifyMemberSocialClass(1999999).id, 'building');
  assert.equal(classifyMemberSocialClass(2000000).id, 'established');
  assert.equal(classifyMemberSocialClass(10000000).id, 'prosperous');
  assert.equal(classifyMemberSocialClass(50000000).id, 'high-wealth');
  assert.throws(() => classifyMemberSocialClass(1.5), RangeError);
});

test('wealth calculation rejects malformed values, invalid profiles, and unsafe totals', () => {
  assert.throws(() => calculateMemberWealth({ walletCents: 1.5 }), RangeError);
  assert.throws(() => calculateMemberWealth({ savingsCents: -1 }), RangeError);
  assert.throws(() => calculateMemberWealth({ property: { version: 1 } }), RangeError);
  assert.throws(() => calculateMemberWealth({ business: { version: 1 } }), RangeError);
  assert.throws(() => calculateMemberWealth({ walletCents: Number.MAX_SAFE_INTEGER, savingsCents: 1 }), RangeError);
});
