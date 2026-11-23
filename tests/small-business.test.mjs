import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_BUSINESS_PLAN,
  calculateBusinessMonthlyResult,
  createBusinessProfile,
  normalizeBusinessProfile,
  simulateBusinessMonth,
  validateBusinessPlan
} from '../src/sim/small-business.js';

const startupPlan = { ...DEFAULT_BUSINESS_PLAN };

function businessWith(plan = startupPlan, cashCents = 0) {
  return {
    ...createBusinessProfile({ id: 'business-test-1', currentMonthId: '2026-11', plan }),
    cashCents
  };
}

test('default coffee cart has transparent one-time setup costs and a deterministic monthly P&L', () => {
  const plan = validateBusinessPlan(startupPlan);
  const pnl = calculateBusinessMonthlyResult(plan);
  assert.equal(plan.startupCostCents, 60000);
  assert.equal(plan.permitFeeCents, 15000);
  assert.equal(plan.startupCostCents + plan.permitFeeCents, 75000);
  assert.equal(pnl.revenueCents, 132000);
  assert.equal(pnl.suppliesCents, 39600);
  assert.equal(pnl.rentCents, 30000);
  assert.equal(pnl.staffCostCents, 25000);
  assert.equal(pnl.operatingCostsCents, 94600);
  assert.equal(pnl.netProfitCents, 37400);
});

test('invalid or unsafe setup values are rejected rather than becoming negative cash or imprecise money', () => {
  assert.throws(() => validateBusinessPlan({ ...startupPlan, name: 'x' }), /business name/i);
  assert.throws(() => validateBusinessPlan({ ...startupPlan, permitFeeCents: -1 }), /non-negative/i);
  assert.throws(() => validateBusinessPlan({ ...startupPlan, expectedSalesPerMonth: 1.5 }), /whole number/i);
  assert.throws(() => validateBusinessPlan({ ...startupPlan, expectedSalesPerMonth: 1000001 }), /whole number/i);
  assert.throws(() => validateBusinessPlan({ ...startupPlan, sellingPriceCents: Number.MAX_SAFE_INTEGER }), /supported range/i);
  assert.throws(() => createBusinessProfile({ id: 'biz', currentMonthId: '2026-13', plan: startupPlan }), /valid game month/i);
});

test('monthly operating loss draws only the exact affordable owner contribution and never makes either cash balance negative', () => {
  const lossPlan = {
    ...startupPlan,
    expectedSalesPerMonth: 0,
    staffCount: 0,
    monthlyRentCents: 10000
  };
  const result = simulateBusinessMonth({
    business: businessWith(lossPlan, 2500),
    monthId: '2026-12',
    walletCents: 7500
  });
  assert.equal(result.ok, true);
  assert.equal(result.settlement.netProfitCents, -10000);
  assert.equal(result.settlement.ownerContributionCents, 7500);
  assert.equal(result.settlement.closingCashCents, 0);
  assert.equal(result.closingWalletCents, 0);
  assert.equal(result.business.cashCents, 0);
});

test('uncovered operating shortfall blocks the month settlement without moving cash', () => {
  const lossPlan = {
    ...startupPlan,
    expectedSalesPerMonth: 0,
    staffCount: 0,
    monthlyRentCents: 10000
  };
  const business = businessWith(lossPlan, 2500);
  const result = simulateBusinessMonth({ business, monthId: '2026-12', walletCents: 4000 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'shortfall');
  assert.equal(result.shortfallCents, 3500);
  assert.equal(result.requiredContributionCents, 7500);
  assert.equal(result.business.cashCents, 2500);
  assert.equal(result.business.lastSettledMonthId, '2026-11');
  assert.equal(business.cashCents, 2500, 'failed preflight does not mutate the original saved business');
});

test('the business month is settled once, survives normalization, and rejects a replay', () => {
  const first = simulateBusinessMonth({ business: businessWith(), monthId: '2026-12', walletCents: 100000 });
  assert.equal(first.ok, true);
  const saved = normalizeBusinessProfile(first.business);
  assert.equal(saved.settlements.length, 1);
  assert.equal(saved.settlements[0].monthId, '2026-12');
  const replay = simulateBusinessMonth({ business: saved, monthId: '2026-12', walletCents: first.closingWalletCents });
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'already-settled');
  assert.equal(replay.business.cashCents, 37400);
  assert.equal(replay.business.settlements.length, 1);
  assert.throws(() => simulateBusinessMonth({ business: saved, monthId: '2027-02', walletCents: 100000 }), /one at a time/i);
});

test('a legacy member with no business field normalizes to no business without changing wallet or proposal records', () => {
  const legacyMember = {
    wallet_cents: 142500,
    proposals: [{ id: 'old-idea', business_name: 'Saved idea' }],
    economy: { currentMonthId: '2026-12', history: [{ monthId: '2026-12' }] }
  };
  const legacySnapshot = structuredClone(legacyMember);
  const normalizedBusiness = normalizeBusinessProfile(legacyMember.business);
  assert.equal(normalizedBusiness, null);
  assert.deepEqual(legacyMember, legacySnapshot);
  assert.equal(legacyMember.wallet_cents, 142500);
  assert.equal(legacyMember.proposals[0].id, 'old-idea');
  assert.equal(legacyMember.economy.history[0].monthId, '2026-12');
});
