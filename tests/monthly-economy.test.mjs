import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  APARTMENT_OPTIONS,
  BOROUGH_POLICIES,
  CAREER_COURSES,
  DEFAULT_CAREER_PROGRESS,
  DEFAULT_BOROUGH_ID,
  DEFAULT_APARTMENT_ID,
  DEFAULT_GAME_MONTH_ID,
  DEFAULT_JOB_ID,
  JOB_OPTIONS,
  STARTER_JOB,
  SAVINGS_APR_BPS,
  canStartCareerCourse,
  normalizeCareerProgress,
  startCareerCourse,
  isJobUnlocked,
  calculateMonthlySavingsInterestCents,
  calculateMonthlyPolicy,
  formatGameMonth,
  isValidGameMonthId,
  nextGameMonthId,
  simulateNextMonth
} from '../src/sim/monthly-economy.js';
import { createPropertyProfile } from '../src/sim/property-economy.js';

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

test('fictional job and apartment choices feed the next-month forecast using stable IDs', () => {
  assert.equal(DEFAULT_JOB_ID, 'cafe-assistant');
  assert.equal(DEFAULT_APARTMENT_ID, 'shared-room');
  assert.ok(JOB_OPTIONS.some(({ id }) => id === DEFAULT_JOB_ID));
  assert.ok(APARTMENT_OPTIONS.some(({ id }) => id === DEFAULT_APARTMENT_ID));

  const queensGroceryRoom = calculateMonthlyPolicy('queens', 'grocery-clerk', 'shared-room');
  assert.equal(queensGroceryRoom.jobName, 'Grocery clerk');
  assert.equal(queensGroceryRoom.apartmentName, 'Shared room');
  assert.equal(queensGroceryRoom.grossPayCents, 176000);
  assert.equal(queensGroceryRoom.taxWithheldCents, 17600);
  assert.equal(queensGroceryRoom.rentCents, 72500);
  assert.equal(queensGroceryRoom.netCashFlowCents, 43400);

  const bronxStudio = calculateMonthlyPolicy('bronx', 'cafe-assistant', 'studio-apartment');
  assert.equal(bronxStudio.rentCents, 114000);
  assert.equal(bronxStudio.netCashFlowCents, -12500);

  const settlement = simulateNextMonth({
    currentMonthId: '2026-11',
    boroughId: 'queens',
    jobId: 'grocery-clerk',
    apartmentId: 'shared-room',
    walletCents: 150000
  });
  assert.equal(settlement.monthId, '2026-12');
  assert.equal(settlement.jobId, 'grocery-clerk');
  assert.equal(settlement.apartmentId, 'shared-room');
  assert.equal(settlement.closingWalletCents, 193400);
});

test('career training progresses through posted payroll months and unlocks higher pay for later choices', () => {
  assert.deepEqual(CAREER_COURSES.map(({ id, monthsRequired }) => [id, monthsRequired]), [
    ['business-foundations', 2],
    ['applied-finance', 3]
  ]);
  for (const jobId of ['cafe-assistant', 'grocery-clerk', 'library-aide', 'bike-courier']) {
    assert.equal(isJobUnlocked(jobId), true, `${jobId} remains available to legacy profiles`);
  }
  assert.equal(isJobUnlocked('operations-coordinator'), false);
  assert.equal(canStartCareerCourse('applied-finance'), false, 'the advanced course requires the first certificate');
  assert.throws(() => calculateMonthlyPolicy('bronx', 'operations-coordinator'), /required in-app training/i);

  const enrolled = startCareerCourse('business-foundations', DEFAULT_CAREER_PROGRESS);
  assert.deepEqual(enrolled, { activeCourseId: 'business-foundations', activeMonths: 0, completedCourseIds: [] });
  const firstMonth = simulateNextMonth({ currentMonthId: '2026-11', jobId: 'cafe-assistant', walletCents: 150000, career: enrolled });
  assert.deepEqual(enrolled, { activeCourseId: 'business-foundations', activeMonths: 0, completedCourseIds: [] }, 'simulation does not mutate saved progress');
  assert.deepEqual(firstMonth.career, { activeCourseId: 'business-foundations', activeMonths: 1, completedCourseIds: [] });
  assert.equal(firstMonth.completedCareerCourse, null);
  assert.equal(firstMonth.grossPayCents, 160000);
  assert.equal(isJobUnlocked('operations-coordinator', firstMonth.career), false);
  assert.throws(() => simulateNextMonth({
    currentMonthId: firstMonth.monthId,
    jobId: 'operations-coordinator',
    walletCents: firstMonth.closingWalletCents,
    career: firstMonth.career
  }), /required in-app training/i);

  const secondMonth = simulateNextMonth({
    currentMonthId: firstMonth.monthId,
    jobId: 'cafe-assistant',
    walletCents: firstMonth.closingWalletCents,
    career: firstMonth.career
  });
  assert.equal(secondMonth.completedCareerCourse.id, 'business-foundations');
  assert.deepEqual(secondMonth.career, { activeCourseId: null, activeMonths: 0, completedCourseIds: ['business-foundations'] });
  assert.equal(secondMonth.grossPayCents, 160000, 'the paycheck that completes training remains at the current wage');
  assert.equal(isJobUnlocked('operations-coordinator', secondMonth.career), true);
  assert.equal(canStartCareerCourse('applied-finance', secondMonth.career), true);
  const operationsPolicy = calculateMonthlyPolicy('bronx', 'operations-coordinator', 'shared-room', null, secondMonth.career);
  assert.equal(operationsPolicy.grossPayCents, 224000);
  assert.equal(operationsPolicy.taxWithheldCents, 22400);

  let career = startCareerCourse('applied-finance', secondMonth.career);
  let currentMonthId = secondMonth.monthId;
  let walletCents = secondMonth.closingWalletCents;
  let financeCourseMonth;
  for (let index = 0; index < 3; index += 1) {
    financeCourseMonth = simulateNextMonth({ currentMonthId, jobId: 'cafe-assistant', walletCents, career });
    ({ monthId: currentMonthId, closingWalletCents: walletCents, career } = financeCourseMonth);
  }
  assert.equal(financeCourseMonth.completedCareerCourse.id, 'applied-finance');
  assert.equal(financeCourseMonth.jobId, 'cafe-assistant', 'training never changes a posted job automatically');
  assert.equal(isJobUnlocked('finance-assistant', career), true);
  assert.equal(calculateMonthlyPolicy('bronx', 'finance-assistant', 'shared-room', null, career).grossPayCents, 288000);
});

test('career normalization discards unknown and prerequisite-invalid progress safely', () => {
  assert.deepEqual(normalizeCareerProgress({
    activeCourseId: 'applied-finance',
    activeMonths: 1,
    completedCourseIds: ['unknown-course', 'applied-finance']
  }), { activeCourseId: null, activeMonths: 0, completedCourseIds: [] });
  assert.deepEqual(normalizeCareerProgress({
    activeCourseId: 'applied-finance',
    activeMonths: 1,
    completedCourseIds: ['business-foundations', 'business-foundations', 'unknown-course']
  }), { activeCourseId: 'applied-finance', activeMonths: 1, completedCourseIds: ['business-foundations'] });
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

test('optional property ownership replaces rent with mortgage, tax, and upkeep in one household settlement', () => {
  const property = createPropertyProfile({
    id: 'property-economy-test', monthId: '2026-11', boroughId: 'bronx', apartmentId: 'shared-room', monthlyRentCents: 60000
  });
  const renter = calculateMonthlyPolicy('bronx', 'cafe-assistant', 'shared-room');
  const owner = calculateMonthlyPolicy('bronx', 'cafe-assistant', 'shared-room', property);
  assert.equal(renter.rentCents, 60000, 'omitting a property keeps the existing renter policy');
  assert.equal(owner.rentCents, 0);
  assert.equal(owner.housingCostCents, 37876);
  assert.equal(owner.mortgagePaymentCents, 32376);
  assert.equal(owner.propertyInterestCents, 27000);
  assert.equal(owner.propertyPrincipalPaidCents, 5376);
  assert.equal(owner.propertyTaxCents, 3000);
  assert.equal(owner.maintenanceCents, 2500);
  assert.equal(owner.totalBillsCents, 80376);
  assert.equal(owner.netCashFlowCents, 63624);

  const settlement = simulateNextMonth({
    currentMonthId: '2026-11', boroughId: 'bronx', jobId: 'cafe-assistant', apartmentId: 'shared-room',
    walletCents: 150000, savingsCents: 100000, property
  });
  assert.equal(settlement.closingWalletCents, 213624);
  assert.equal(settlement.closingSavingsCents, 100167);
  assert.equal(settlement.propertySettlement.monthId, '2026-12');
  assert.equal(settlement.property.remainingLoanCents, 5394624);
});

test('fictional savings interest uses 2% APR, monthly integer cents, and half-up rounding', () => {
  assert.equal(SAVINGS_APR_BPS, 200);
  assert.equal(calculateMonthlySavingsInterestCents(0), 0);
  assert.equal(calculateMonthlySavingsInterestCents(299), 0);
  assert.equal(calculateMonthlySavingsInterestCents(300), 1, 'a half-cent rounds up');
  assert.equal(calculateMonthlySavingsInterestCents(150000), 250);

  const settlement = simulateNextMonth({
    currentMonthId: '2026-11',
    boroughId: 'bronx',
    walletCents: 150000,
    savingsCents: 150000
  });
  assert.equal(settlement.openingSavingsCents, 150000);
  assert.equal(settlement.interestCreditCents, 250);
  assert.equal(settlement.closingSavingsCents, 150250);
  assert.deepEqual(settlement, simulateNextMonth({
    currentMonthId: '2026-11',
    boroughId: 'bronx',
    walletCents: 150000,
    savingsCents: 150000
  }));
});

test('month and policy functions reject malformed inputs instead of silently guessing', () => {
  assert.throws(() => nextGameMonthId('2026-00'), RangeError);
  assert.throws(() => nextGameMonthId('9999-12'), RangeError);
  assert.throws(() => calculateMonthlyPolicy('not-a-borough'), RangeError);
  assert.throws(() => calculateMonthlyPolicy('bronx', 'not-a-job'), RangeError);
  assert.throws(() => calculateMonthlyPolicy('bronx', 'cafe-assistant', 'not-an-apartment'), RangeError);
  assert.throws(() => simulateNextMonth({ currentMonthId: '2026-11', boroughId: 'bronx', walletCents: 1.5 }), RangeError);
  assert.throws(() => calculateMonthlySavingsInterestCents(-1), RangeError);
  assert.throws(() => calculateMonthlySavingsInterestCents(1.5), RangeError);
  assert.throws(() => simulateNextMonth({ currentMonthId: '2026-11', boroughId: 'bronx', walletCents: 100, savingsCents: -1 }), RangeError);
});
