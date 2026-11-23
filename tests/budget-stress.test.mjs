import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateMonthlyPolicy, DEFAULT_BOROUGH_ID } from '../src/sim/monthly-economy.js';
import {
  BUDGET_STRESS_POLICY_NOTE,
  simulateMonthlyBudgetStress
} from '../src/sim/budget-stress.js';

test('no-shock scenario reuses the existing fictional Bronx policy without mutating it', () => {
  const policy = calculateMonthlyPolicy(DEFAULT_BOROUGH_ID);
  const originalPolicy = structuredClone(policy);
  const result = simulateMonthlyBudgetStress({ monthlyPolicy: policy, reserveCents: 125_000 });

  assert.deepEqual(policy, originalPolicy);
  assert.equal(result.baselineNetPayCents, 144_000);
  assert.equal(result.baselineBillsCents, 102_500);
  assert.equal(result.baselineCashFlowCents, 41_500);
  assert.equal(result.stressedNetPayCents, 144_000);
  assert.equal(result.stressedBillsCents, 102_500);
  assert.equal(result.monthlyCashFlowCents, 41_500);
  assert.equal(result.monthlyShortfallCents, 0);
  assert.equal(result.fullShortfallMonthsCovered, null);
  assert.equal(result.reserveAfterFullShortfallMonthsCents, 125_000);
  assert.equal(result.status, 'surplus');
  assert.equal(result.policyNote, BUDGET_STRESS_POLICY_NOTE);
  assert.match(result.policyNote, /educational, fictional.*not tax or financial advice/i);
});

test('income and living-cost shocks produce a monthly shortfall and reserve runway', () => {
  const policy = calculateMonthlyPolicy('bronx');
  const result = simulateMonthlyBudgetStress({
    monthlyPolicy: policy,
    incomeReductionBps: 2_000,
    billIncreaseBps: 3_000,
    reserveCents: 50_000
  });

  assert.equal(result.stressedNetPayCents, 115_200);
  assert.equal(result.stressedBillsCents, 133_250);
  assert.equal(result.monthlyCashFlowCents, -18_050);
  assert.equal(result.monthlyShortfallCents, 18_050);
  assert.equal(result.fullShortfallMonthsCovered, 2);
  assert.equal(result.reserveAfterFullShortfallMonthsCents, 13_900);
  assert.equal(result.status, 'shortfall');
});

test('basis-point scaling rounds fractional cents half up for both income and bills', () => {
  const result = simulateMonthlyBudgetStress({
    monthlyPolicy: { netPayCents: 101, totalBillsCents: 101 },
    incomeReductionBps: 5_000,
    billIncreaseBps: 5_000,
    reserveCents: 200
  });

  assert.equal(result.stressedNetPayCents, 51);
  assert.equal(result.stressedBillsCents, 152);
  assert.equal(result.monthlyCashFlowCents, -101);
  assert.equal(result.fullShortfallMonthsCovered, 1);
  assert.equal(result.reserveAfterFullShortfallMonthsCents, 99);
});

test('a full income loss is allowed and does not spend or mutate the reserve', () => {
  const input = {
    monthlyPolicy: { netPayCents: 123_456, totalBillsCents: 99_999 },
    incomeReductionBps: 10_000,
    reserveCents: 100_000
  };
  const originalInput = structuredClone(input);
  const result = simulateMonthlyBudgetStress(input);

  assert.deepEqual(input, originalInput);
  assert.equal(result.stressedNetPayCents, 0);
  assert.equal(result.monthlyShortfallCents, 99_999);
  assert.equal(result.fullShortfallMonthsCovered, 1);
  assert.equal(result.reserveAfterFullShortfallMonthsCents, 1);
});

test('large configurable cost shocks retain exact integer arithmetic', () => {
  const result = simulateMonthlyBudgetStress({
    monthlyPolicy: { netPayCents: 0, totalBillsCents: 4_889 },
    billIncreaseBps: Number.MAX_SAFE_INTEGER
  });

  assert.equal(result.stressedBillsCents, 4_403_619_715_647_759);
});

test('malformed policies, rates, cents, and unsafe scenario totals are rejected', () => {
  assert.throws(() => simulateMonthlyBudgetStress(), /existing monthly policy/i);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: null }), /existing monthly policy/i);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: { netPayCents: -1, totalBillsCents: 0 } }), RangeError);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: { netPayCents: 1.5, totalBillsCents: 0 } }), RangeError);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: { netPayCents: 0, totalBillsCents: 0 }, incomeReductionBps: 10_001 }), /cannot exceed 100%/i);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: { netPayCents: 0, totalBillsCents: 0 }, billIncreaseBps: -1 }), RangeError);
  assert.throws(() => simulateMonthlyBudgetStress({ monthlyPolicy: { netPayCents: 0, totalBillsCents: 0 }, reserveCents: 1.5 }), RangeError);
  assert.throws(() => simulateMonthlyBudgetStress({
    monthlyPolicy: { netPayCents: 0, totalBillsCents: Number.MAX_SAFE_INTEGER },
    billIncreaseBps: 1
  }), /outside the supported local range/i);
});
