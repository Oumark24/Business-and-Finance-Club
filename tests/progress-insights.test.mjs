import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateClassInsights,
  calculatePersonalProgress,
  describeClassInsights
} from '../src/sim/progress-insights.js';

function member(overrides = {}) {
  return {
    id: 'practice-a',
    economy: { history: [{ netCashFlowCents: 5000 }, { netCashFlowCents: -2000 }] },
    goals: [
      { goal_name: 'Bike', target_cents: 10000, current_cents: 10000 },
      { goal_name: 'Books', target_cents: 20000, current_cents: 5000 }
    ],
    trades: [{}, {}],
    business: { settlements: [{ monthId: '2026-11' }] },
    lifeEvents: { resolved: ['weekend-market-rules'] },
    marketplace: { purchases: [{ listingId: 'fixture-maria-lemonade', quantity: 1, totalCents: 250 }] },
    banking: { loan: { remainingCents: 45000 } },
    ...overrides
  };
}

test('personal progress uses only the member’s own saved records', () => {
  const progress = calculatePersonalProgress(member());
  assert.equal(progress.profileId, 'practice-a');
  assert.equal(progress.monthsSettled, 2);
  assert.equal(progress.latestNetCashFlowCents, -2000);
  assert.equal(progress.savingsGoalsCount, 2);
  assert.equal(progress.fundedGoalsCount, 1);
  assert.equal(progress.tradesCount, 2);
  assert.equal(progress.businessMonthsSettled, 1);
  assert.equal(progress.lifeEventsResolved, 1);
  assert.equal(progress.marketplacePurchases, 1);
  assert.equal(progress.loanRemainingCents, 45000);
  // Missing or partial records degrade to zeros instead of throwing.
  const minimal = calculatePersonalProgress({ id: 'practice-b' });
  assert.equal(minimal.monthsSettled, 0);
  assert.equal(minimal.latestNetCashFlowCents, null);
  assert.equal(minimal.fundedGoalsCount, 0);
  assert.throws(() => calculatePersonalProgress(null), RangeError);
  assert.throws(() => calculatePersonalProgress({ economy: {} }), RangeError);
});

test('class insights are admin-only, aggregate-only, and never rank or name', () => {
  const members = [member(), member({ id: 'sample-jordan' })];
  const denied = calculateClassInsights(members, 'member');
  assert.equal(denied.ok, false, 'a non-admin viewer gets no cohort data at all');
  assert.equal(denied.error, 'admin-only');

  const insights = calculateClassInsights(members, 'admin');
  assert.equal(insights.ok, true);
  assert.equal(insights.localProfileCount, 2);
  assert.equal(insights.totalMonthsSettled, 4);
  assert.equal(insights.averageMonthsSettled, 2);
  assert.equal(insights.totalTrades, 4);
  assert.equal(insights.totalMarketplacePurchases, 2);
  const serialized = JSON.stringify(insights);
  for (const forbidden of ['practice-a', 'sample-jordan', 'rank', 'wealth']) {
    assert.ok(!serialized.includes(forbidden), `aggregate output contains no ${forbidden}`);
  }
  assert.equal(Object.keys(insights).some((key) => /richest|poorest|top|rank/.test(key)), false);
});

test('empty and missing cohorts report honestly', () => {
  assert.equal(calculateClassInsights([], 'admin').empty, true);
  assert.equal(calculateClassInsights(undefined, 'admin').empty, true);
  assert.equal(describeClassInsights({ ok: true, empty: true }), null);
  const description = describeClassInsights(calculateClassInsights([member()], 'admin'));
  assert.match(description, /1 local fictional profiles|local fictional profile/);
  assert.match(description, /no names, identities, or rankings/i);
});
