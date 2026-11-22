import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOROUGH_POLICIES,
  DEFAULT_BOROUGH_ID,
  DEFAULT_GAME_MONTH_ID,
  STARTER_JOB,
  calculateMonthlyPolicy,
  formatGameMonth,
  isValidGameMonthId,
  nextGameMonthId,
  simulateNextMonth
} from '../src/sim/monthly-economy.js';

test('Bronx starter policy uses integer Orbs, transparent withholding, and fixed monthly bills', () => {
  const budget = calculateMonthlyPolicy(DEFAULT_BOROUGH_ID);
  assert.equal(STARTER_JOB.hoursPerMonth, 80);
  assert.equal(STARTER_JOB.hourlyRateCents, 2000);
  assert.equal(budget.grossPayCents, 160000);
  assert.equal(budget.taxRateBps, 1000);
  assert.equal(budget.taxWithheldCents, 16000);
  assert.equal(budget.netPayCents, 144000);
  assert.equal(budget.rentCents, 60000);
  assert.equal(budget.transitCents, 10000);
  assert.equal(budget.foodCents, 25000);
  assert.equal(budget.utilitiesCents, 7500);
  assert.equal(budget.totalBillsCents, 102500);
  assert.equal(budget.netCashFlowCents, 41500);
});

test('borough rent policy changes cash flow without changing the starter paycheck or other bills', () => {
  const expectedNetCashFlow = new Map([
    ['bronx', 41500],
    ['brooklyn', 16500],
    ['manhattan', -8500],
    ['queens', 29000],
    ['staten-island', 36500]
  ]);

  assert.equal(BOROUGH_POLICIES.length, expectedNetCashFlow.size);
  for (const borough of BOROUGH_POLICIES) {
    const budget = calculateMonthlyPolicy(borough.id);
    assert.equal(budget.netCashFlowCents, expectedNetCashFlow.get(borough.id));
    assert.equal(budget.grossPayCents, 160000);
    assert.equal(budget.taxWithheldCents, 16000);
    assert.equal(budget.transitCents, 10000);
    assert.equal(budget.foodCents, 25000);
    assert.equal(budget.utilitiesCents, 7500);
  }
});

test('game clock advances one deterministic month and rolls over years', () => {
  assert.equal(DEFAULT_GAME_MONTH_ID, '2026-11');
  assert.equal(formatGameMonth(DEFAULT_GAME_MONTH_ID), 'November 2026');
  assert.equal(formatGameMonth('0001-01'), 'January 0001');
  assert.equal(formatGameMonth('0099-12'), 'December 0099');
  assert.equal(nextGameMonthId('2026-11'), '2026-12');
  assert.equal(nextGameMonthId('2026-12'), '2027-01');
  assert.equal(isValidGameMonthId('2027-01'), true);
  assert.equal(isValidGameMonthId('2027-13'), false);
  assert.equal(isValidGameMonthId('2027-1'), false);
});

test('monthly settlement is deterministic and changes the wallet only by net pay minus bills', () => {
  const input = { currentMonthId: '2026-11', boroughId: 'bronx', walletCents: 150000 };
  const first = simulateNextMonth(input);
  const second = simulateNextMonth(input);
  assert.deepEqual(first, second);
  assert.equal(first.monthId, '2026-12');
  assert.equal(first.openingWalletCents, 150000);
  assert.equal(first.netCashFlowCents, 41500);
  assert.equal(first.closingWalletCents, 191500);
});

test('month and policy functions reject malformed inputs instead of silently guessing', () => {
  assert.throws(() => nextGameMonthId('2026-00'), RangeError);
  assert.throws(() => nextGameMonthId('9999-12'), RangeError);
  assert.throws(() => calculateMonthlyPolicy('not-a-borough'), RangeError);
  assert.throws(() => simulateNextMonth({ currentMonthId: '2026-11', boroughId: 'bronx', walletCents: 1.5 }), RangeError);
});
