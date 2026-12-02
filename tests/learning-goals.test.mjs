import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateGoalProgress,
  describeGoalProgress,
  LEARNING_GOALS_SCHEMA_VERSION
} from '../src/sim/learning-goals.js';

const POLICY = { netPayCents: 200000, totalBillsCents: 150000 };
const BPS = (percent) => Math.round(percent * 100);

function progress(overrides = {}) {
  return calculateGoalProgress({
    policy: POLICY,
    availableReserveCents: 0,
    ...overrides
  });
}

test('goal 1 reports positive, balanced, and negative monthly cash flow', () => {
  assert.equal(progress().goals[0].status, 'positive');
  assert.equal(progress().goals[0].valueCents, 50000);
  const balanced = progress({ policy: { netPayCents: 150000, totalBillsCents: 150000 } });
  assert.equal(balanced.goals[0].status, 'balanced');
  assert.equal(balanced.goals[0].valueCents, 0);
  const negative = progress({ policy: { netPayCents: 100000, totalBillsCents: 150000 } });
  assert.equal(negative.goals[0].status, 'negative');
  assert.equal(negative.goals[0].valueCents, -50000);
});

test('goal 2 uses one month of this scenario’s bills as the reserve target', () => {
  assert.equal(progress().reserveTargetCents, 150000);
  assert.equal(progress({ availableReserveCents: 149999 }).goals[1].status, 'below');
  assert.equal(progress({ availableReserveCents: 150000 }).goals[1].status, 'equal');
  assert.equal(progress({ availableReserveCents: 150000 }).goals[1].percent, 100);
  assert.equal(progress({ availableReserveCents: 300000 }).goals[1].status, 'above');
  assert.equal(progress({ availableReserveCents: 75000 }).goals[1].percent, 50);
  // A different scenario with different bills gets its own target.
  const other = progress({ policy: { netPayCents: 200000, totalBillsCents: 200000 }, availableReserveCents: 150000 });
  assert.equal(other.goals[1].status, 'below');
});

test('goal 3 shows how the shortfall changes under income-drop and cost-increase shocks', () => {
  // Both shocks at once on a tight budget create a growing shortfall.
  const shocked = progress({
    policy: { netPayCents: 150000, totalBillsCents: 150000 },
    availableReserveCents: 150000,
    incomeReductionBps: BPS(20),
    billIncreaseBps: BPS(10)
  });
  assert.equal(shocked.goals[2].baselineShortfallCents, 0);
  assert.ok(shocked.goals[2].stressedShortfallCents > 0);
  assert.equal(shocked.goals[2].status, 'worse');
  // ◈450.00 stressed shortfall against a ◈1,500.00 reserve covers three full months.
  assert.equal(shocked.goals[2].stressedShortfallCents, 45000);
  assert.equal(shocked.stress.fullShortfallMonthsCovered, 3);
  // An income drop alone on a comfortable budget shrinks the surplus but no shortfall appears.
  const mild = progress({ incomeReductionBps: BPS(20) });
  assert.equal(mild.goals[2].baselineShortfallCents, 0);
  assert.equal(mild.goals[2].stressedShortfallCents, 0);
  // An already-negative baseline gets worse with a bill increase.
  const fragile = progress({ policy: { netPayCents: 100000, totalBillsCents: 150000 }, billIncreaseBps: BPS(20) });
  assert.equal(fragile.goals[2].baselineShortfallCents, 50000);
  assert.equal(fragile.goals[2].stressedShortfallCents, 80000);
  assert.equal(fragile.goals[2].status, 'worse');
});

test('progress is derived per profile and never changes balances or persists state', () => {
  const a = progress({ availableReserveCents: 150000 });
  const b = progress({ availableReserveCents: 0 });
  assert.notEqual(a.goals[1].status, b.goals[1].status, 'different reserves give different goal states');
  assert.equal(POLICY.netPayCents, 200000, 'the source policy is not modified');
  assert.equal(progress().version, LEARNING_GOALS_SCHEMA_VERSION);
});

test('plain-language descriptions cover success and shortfall states', () => {
  const messages = describeGoalProgress(progress());
  assert.equal(messages.length, 3);
  assert.match(messages[0], /positive monthly cash flow/);
  assert.match(messages[1], /does not yet cover one month/);
  const met = describeGoalProgress(progress({ availableReserveCents: 150000 }));
  assert.match(met[1], /Goal met/);
  const shocked = describeGoalProgress(progress({
    policy: { netPayCents: 150000, totalBillsCents: 150000 },
    availableReserveCents: 150000,
    incomeReductionBps: BPS(20)
  }));
  assert.match(shocked[2], /shortfall/);
  assert.equal(describeGoalProgress(null), null);
});

test('invalid inputs are rejected without throwing past the caller', () => {
  assert.throws(() => calculateGoalProgress({ policy: null }), RangeError);
  assert.throws(() => calculateGoalProgress({ policy: POLICY, availableReserveCents: -1 }), RangeError);
  assert.throws(() => calculateGoalProgress({ policy: { netPayCents: 1.5, totalBillsCents: 100 } }), RangeError);
});
