import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROPERTY_POLICY,
  calculatePropertyEquityCents,
  calculatePropertyMonthlyCosts,
  calculatePropertyProjection,
  calculatePropertyTerms,
  createPropertyProfile,
  normalizePropertyProfile,
  simulatePropertyMonth
} from '../src/sim/property-economy.js';

function bronxSharedRoomProperty() {
  return createPropertyProfile({
    id: 'property-test',
    monthId: '2026-11',
    boroughId: 'bronx',
    apartmentId: 'shared-room',
    monthlyRentCents: 60000
  });
}

test('fixed fictional rent-based terms show a 10% down payment and transparent owner costs', () => {
  assert.deepEqual(PROPERTY_POLICY, {
    rentMonthsForPrice: 100,
    downPaymentBps: 1000,
    mortgageAprBps: 600,
    mortgageTermMonths: 360,
    propertyTaxAprBps: 60,
    maintenanceAprBps: 50,
    comparisonMonths: 60,
    settlementHistoryLimit: 12
  });
  assert.deepEqual(calculatePropertyTerms(60000), {
    purchasePriceCents: 6000000,
    downPaymentCents: 600000,
    originalLoanCents: 5400000,
    mortgageAprBps: 600,
    mortgageTermMonths: 360,
    monthlyMortgagePaymentCents: 32376,
    monthlyPropertyTaxCents: 3000,
    monthlyMaintenanceCents: 2500
  });
  assert.deepEqual(calculatePropertyMonthlyCosts(bronxSharedRoomProperty()), {
    mortgagePaymentCents: 32376,
    interestCents: 27000,
    principalPaidCents: 5376,
    closingLoanCents: 5394624,
    propertyTaxCents: 3000,
    maintenanceCents: 2500,
    totalHousingCostCents: 37876
  });
});

test('each owner month reduces principal and can be posted only once in sequence', () => {
  const property = bronxSharedRoomProperty();
  const first = simulatePropertyMonth({ property, monthId: '2026-12' });
  assert.equal(first.ok, true);
  assert.equal(first.settlement.openingLoanCents, property.originalLoanCents);
  assert.equal(first.settlement.closingLoanCents, first.settlement.openingLoanCents - first.settlement.principalPaidCents);
  assert.equal(first.property.remainingLoanCents, first.settlement.closingLoanCents);
  assert.equal(first.property.lastSettledMonthId, '2026-12');
  assert.equal(first.property.settlements.length, 1);
  assert.deepEqual(simulatePropertyMonth({ property: first.property, monthId: '2026-12' }), { ok: false, reason: 'already-settled' });
  assert.equal(simulatePropertyMonth({ property: first.property, monthId: '2027-02' }).reason, 'out-of-sequence');
  const next = simulatePropertyMonth({ property: first.property, monthId: '2027-01' });
  assert.equal(next.ok, true);
  assert.equal(next.property.settlements.length, 2);
  assert.ok(next.settlement.principalPaidCents > first.settlement.principalPaidCents);
});

test('60-month comparison keeps rent flat, reduces the loan, and reports equity with no appreciation', () => {
  const property = bronxSharedRoomProperty();
  const projection = calculatePropertyProjection({ property });
  assert.equal(projection.monthsProjected, 60);
  assert.equal(projection.totalHousingCostCents, 2272560);
  assert.equal(projection.interestPaidCents, 1567474);
  assert.equal(projection.principalPaidCents, 375086);
  assert.equal(projection.remainingLoanCents, 5024914);
  assert.equal(projection.equityCents, 975086);
  assert.equal(calculatePropertyEquityCents(property), 600000);
  assert.equal(property.purchasePriceCents - projection.remainingLoanCents, projection.equityCents);
  assert.equal(60 * property.referenceRentCents, 3600000);
  assert.equal(property.purchasePriceCents, 6000000, 'home value remains flat in the simulation');
});

test('legacy saves without a property stay renter-only and valid local property history survives normalization', () => {
  const legacy = { currentMonthId: '2026-11', boroughId: 'bronx', jobId: 'cafe-assistant', apartmentId: 'shared-room', history: [] };
  assert.equal(legacy.property, undefined);
  const property = bronxSharedRoomProperty();
  const posted = simulatePropertyMonth({ property, monthId: '2026-12' }).property;
  assert.deepEqual(normalizePropertyProfile(posted), posted);
  assert.equal(normalizePropertyProfile({ ...posted, referenceRentCents: Number.MAX_SAFE_INTEGER }), null);
  assert.equal(normalizePropertyProfile({ ...posted, remainingLoanCents: posted.remainingLoanCents - 1 }), null);
  assert.equal(normalizePropertyProfile({ ...posted, settlements: [posted.settlements[0], posted.settlements[0]] }).settlements.length, 1);
});

test('malformed prices, months, projection lengths, and mortgage inputs are rejected', () => {
  assert.throws(() => calculatePropertyTerms(0), RangeError);
  assert.throws(() => calculatePropertyTerms(-1), RangeError);
  assert.throws(() => calculatePropertyTerms(1.5), RangeError);
  assert.throws(() => calculatePropertyTerms(Number.MAX_SAFE_INTEGER), RangeError);
  assert.throws(() => createPropertyProfile({ id: 'x', monthId: '2026-13', boroughId: 'bronx', apartmentId: 'shared-room', monthlyRentCents: 60000 }), RangeError);
  assert.throws(() => calculatePropertyProjection({ property: bronxSharedRoomProperty(), months: -1 }), RangeError);
  assert.equal(simulatePropertyMonth({ property: bronxSharedRoomProperty(), monthId: '2026-13' }).reason, 'invalid-month');
});
