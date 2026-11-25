import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateSavingsPlan } from '../src/sim/savings-planner.js';

test('savings plan shows months to target and the capped first wallet trade-off', () => {
  assert.deepEqual(
    calculateSavingsPlan({
      targetCents: 10000,
      savedCents: 2500,
      monthlyContributionCents: 1500,
      walletCents: 8000
    }),
    {
      remainingCents: 7500,
      months: 5,
      firstContributionCents: 1500,
      walletAfterFirstContributionCents: 6500,
      contributionPercentOfWallet: 19,
      isComplete: false
    }
  );
});

test('caps the first contribution when the requested monthly amount exceeds the remaining goal', () => {
  const plan = calculateSavingsPlan({
    targetCents: 10000,
    savedCents: 9200,
    monthlyContributionCents: 1500,
    walletCents: 5000
  });

  assert.equal(plan.remainingCents, 800);
  assert.equal(plan.months, 1);
  assert.equal(plan.firstContributionCents, 800);
  assert.equal(plan.walletAfterFirstContributionCents, 4200);
  assert.equal(plan.contributionPercentOfWallet, 16);
  assert.equal(plan.isComplete, false);
});

test('completed goals need no contribution and preserve the wallet', () => {
  assert.deepEqual(
    calculateSavingsPlan({
      targetCents: 10000,
      savedCents: 10000,
      monthlyContributionCents: 1500,
      walletCents: 5000
    }),
    {
      remainingCents: 0,
      months: 0,
      firstContributionCents: 0,
      walletAfterFirstContributionCents: 5000,
      contributionPercentOfWallet: 0,
      isComplete: true
    }
  );
});

test('completed goals remain valid when the optional monthly contribution is blank', () => {
  assert.deepEqual(
    calculateSavingsPlan({
      targetCents: 10000,
      savedCents: 10000,
      monthlyContributionCents: 0,
      walletCents: 5000
    }),
    {
      remainingCents: 0,
      months: 0,
      firstContributionCents: 0,
      walletAfterFirstContributionCents: 5000,
      contributionPercentOfWallet: 0,
      isComplete: true
    }
  );
});

test('accepts a negative wallet and reports its unchanged negative balance plus the first contribution', () => {
  const plan = calculateSavingsPlan({
    targetCents: 10000,
    savedCents: 2500,
    monthlyContributionCents: 1500,
    walletCents: -200
  });

  assert.equal(plan.firstContributionCents, 1500);
  assert.equal(plan.walletAfterFirstContributionCents, -1700);
  assert.equal(plan.contributionPercentOfWallet, 0);
});

test('rejects invalid numeric input and zero contributions', () => {
  for (const input of [
    { targetCents: Number.NaN, savedCents: 0, monthlyContributionCents: 1, walletCents: 0 },
    { targetCents: 100, savedCents: -1, monthlyContributionCents: 1, walletCents: 0 },
    { targetCents: 100, savedCents: 0, monthlyContributionCents: 0, walletCents: 0 },
    { targetCents: 100, savedCents: 0, monthlyContributionCents: 1.5, walletCents: 0 },
    { targetCents: 100, savedCents: 0, monthlyContributionCents: 1, walletCents: Infinity }
  ]) {
    assert.throws(() => calculateSavingsPlan(input), RangeError);
  }
});

test('keeps boundary calculations finite and safe', () => {
  const plan = calculateSavingsPlan({
    targetCents: Number.MAX_SAFE_INTEGER,
    savedCents: 0,
    monthlyContributionCents: Number.MAX_SAFE_INTEGER,
    walletCents: Number.MIN_SAFE_INTEGER + Number.MAX_SAFE_INTEGER
  });

  for (const value of Object.values(plan)) {
    if (typeof value === 'number') assert.ok(Number.isSafeInteger(value), `unsafe result: ${value}`);
  }
  assert.equal(plan.months, 1);
  assert.equal(plan.firstContributionCents, Number.MAX_SAFE_INTEGER);
});

test('does not produce an unsafe wallet percentage when the wallet cannot cover the first contribution', () => {
  const plan = calculateSavingsPlan({
    targetCents: Number.MAX_SAFE_INTEGER,
    savedCents: 0,
    monthlyContributionCents: Number.MAX_SAFE_INTEGER,
    walletCents: 1
  });

  assert.equal(plan.walletAfterFirstContributionCents, 1 - Number.MAX_SAFE_INTEGER);
  assert.equal(plan.contributionPercentOfWallet, 0);
  assert.ok(Number.isSafeInteger(plan.contributionPercentOfWallet));
});

test('keeps the largest positive wallet projection exact and clearly rejects an underflowing negative projection', () => {
  const positiveWallet = calculateSavingsPlan({
    targetCents: 1,
    savedCents: 0,
    monthlyContributionCents: 1,
    walletCents: Number.MAX_SAFE_INTEGER
  });
  assert.equal(positiveWallet.walletAfterFirstContributionCents, Number.MAX_SAFE_INTEGER - 1);

  assert.throws(() => calculateSavingsPlan({
    targetCents: 1,
    savedCents: 0,
    monthlyContributionCents: 1,
    walletCents: Number.MIN_SAFE_INTEGER
  }), {
    name: 'RangeError',
    message: 'Wallet after first contribution is outside the supported balance range.'
  });
});
