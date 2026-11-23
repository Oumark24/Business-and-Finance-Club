export const PROPERTY_POLICY = Object.freeze({
  rentMonthsForPrice: 100,
  downPaymentBps: 1000,
  mortgageAprBps: 600,
  mortgageTermMonths: 360,
  propertyTaxAprBps: 60,
  maintenanceAprBps: 50,
  comparisonMonths: 60,
  settlementHistoryLimit: 12
});

const BASIS_POINTS = 10000n;
const MONTHS_PER_YEAR = 12n;
const MONTHLY_RATE_DENOMINATOR = BASIS_POINTS * MONTHS_PER_YEAR;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function validMonthId(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12;
}

function nextMonthId(monthId) {
  if (!validMonthId(monthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');
  const [year, month] = monthId.split('-').map(Number);
  if (year === 9999 && month === 12) throw new RangeError('The game clock has reached its supported limit.');
  return month === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
}

function safeCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative integer number of cents.`);
  return value;
}

function safeProduct(value, multiplier, label) {
  const result = BigInt(value) * BigInt(multiplier);
  if (result > MAX_SAFE_BIGINT) throw new RangeError(`${label} is outside the supported range.`);
  return Number(result);
}

function roundedRatio(amount, numerator, denominator) {
  const top = BigInt(amount) * BigInt(numerator);
  const bottom = BigInt(denominator);
  const result = (top + bottom / 2n) / bottom;
  if (result > MAX_SAFE_BIGINT) throw new RangeError('The property estimate is outside the supported range.');
  return Number(result);
}

function safeSum(values, label) {
  const result = values.reduce((sum, value) => sum + BigInt(value), 0n);
  if (result < 0n || result > MAX_SAFE_BIGINT) throw new RangeError(`${label} is outside the supported range.`);
  return Number(result);
}

function calculateMortgagePaymentCents(loanCents, aprBps, termMonths) {
  safeCents(loanCents, 'Mortgage balance');
  if (!Number.isSafeInteger(aprBps) || aprBps < 0 || aprBps > 5000) throw new RangeError('Mortgage APR is outside the supported range.');
  if (!Number.isSafeInteger(termMonths) || termMonths < 1 || termMonths > 600) throw new RangeError('Mortgage term is outside the supported range.');
  if (loanCents === 0) return 0;
  const monthlyRate = aprBps / Number(MONTHLY_RATE_DENOMINATOR);
  const payment = monthlyRate === 0
    ? loanCents / termMonths
    : loanCents * monthlyRate / (1 - (1 + monthlyRate) ** -termMonths);
  const rounded = Math.round(payment);
  if (!Number.isSafeInteger(rounded) || rounded < 1) throw new RangeError('The mortgage payment is outside the supported range.');
  return rounded;
}

export function calculatePropertyTerms(monthlyRentCents) {
  safeCents(monthlyRentCents, 'Monthly rent');
  if (monthlyRentCents === 0) throw new RangeError('Monthly rent must be greater than zero to create a property comparison.');
  const purchasePriceCents = safeProduct(monthlyRentCents, PROPERTY_POLICY.rentMonthsForPrice, 'Fictional property price');
  const downPaymentCents = roundedRatio(purchasePriceCents, PROPERTY_POLICY.downPaymentBps, BASIS_POINTS);
  const originalLoanCents = purchasePriceCents - downPaymentCents;
  const monthlyMortgagePaymentCents = calculateMortgagePaymentCents(
    originalLoanCents,
    PROPERTY_POLICY.mortgageAprBps,
    PROPERTY_POLICY.mortgageTermMonths
  );
  const monthlyPropertyTaxCents = roundedRatio(purchasePriceCents, PROPERTY_POLICY.propertyTaxAprBps, MONTHLY_RATE_DENOMINATOR);
  const monthlyMaintenanceCents = roundedRatio(purchasePriceCents, PROPERTY_POLICY.maintenanceAprBps, MONTHLY_RATE_DENOMINATOR);
  return {
    purchasePriceCents,
    downPaymentCents,
    originalLoanCents,
    mortgageAprBps: PROPERTY_POLICY.mortgageAprBps,
    mortgageTermMonths: PROPERTY_POLICY.mortgageTermMonths,
    monthlyMortgagePaymentCents,
    monthlyPropertyTaxCents,
    monthlyMaintenanceCents
  };
}

export function createPropertyProfile({ id, monthId, boroughId, apartmentId, monthlyRentCents } = {}) {
  if (typeof id !== 'string' || !id.trim() || id.length > 160) throw new RangeError('A local property ID is required.');
  if (!validMonthId(monthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');
  if (typeof boroughId !== 'string' || !boroughId.trim()) throw new RangeError('Choose a fictional borough.');
  if (typeof apartmentId !== 'string' || !apartmentId.trim()) throw new RangeError('Choose a fictional home type.');
  const terms = calculatePropertyTerms(monthlyRentCents);
  return {
    version: 1,
    id,
    boroughId,
    apartmentId,
    createdMonthId: monthId,
    lastSettledMonthId: monthId,
    referenceRentCents: monthlyRentCents,
    purchasePriceCents: terms.purchasePriceCents,
    downPaymentCents: terms.downPaymentCents,
    originalLoanCents: terms.originalLoanCents,
    remainingLoanCents: terms.originalLoanCents,
    mortgageAprBps: terms.mortgageAprBps,
    mortgageTermMonths: terms.mortgageTermMonths,
    monthlyMortgagePaymentCents: terms.monthlyMortgagePaymentCents,
    monthlyPropertyTaxCents: terms.monthlyPropertyTaxCents,
    monthlyMaintenanceCents: terms.monthlyMaintenanceCents,
    settlements: []
  };
}

function normalizeSettlement(value, property) {
  if (!value || !validMonthId(value.monthId)) return null;
  const integerFields = [
    'openingLoanCents', 'mortgagePaymentCents', 'interestCents', 'principalPaidCents',
    'closingLoanCents', 'propertyTaxCents', 'maintenanceCents', 'totalHousingCostCents'
  ];
  if (!integerFields.every((field) => Number.isSafeInteger(value[field]) && value[field] >= 0)) return null;
  if (value.openingLoanCents > property.originalLoanCents || value.closingLoanCents > value.openingLoanCents) return null;
  if (value.openingLoanCents - value.principalPaidCents !== value.closingLoanCents) return null;
  if (BigInt(value.mortgagePaymentCents) !== BigInt(value.interestCents) + BigInt(value.principalPaidCents)) return null;
  if (value.propertyTaxCents !== property.monthlyPropertyTaxCents
    || value.maintenanceCents !== property.monthlyMaintenanceCents) return null;
  if (BigInt(value.totalHousingCostCents) !== BigInt(value.mortgagePaymentCents) + BigInt(value.propertyTaxCents) + BigInt(value.maintenanceCents)) return null;
  return { monthId: value.monthId, ...Object.fromEntries(integerFields.map((field) => [field, value[field]])) };
}

function normalizePropertyProfileUnsafe(value) {
  if (!value || value.version !== 1 || typeof value.id !== 'string' || !value.id.trim() || value.id.length > 160) return null;
  if (!validMonthId(value.createdMonthId) || !validMonthId(value.lastSettledMonthId) || value.lastSettledMonthId < value.createdMonthId) return null;
  if (typeof value.boroughId !== 'string' || !value.boroughId.trim()
    || typeof value.apartmentId !== 'string' || !value.apartmentId.trim()) return null;
  const centFields = [
    'referenceRentCents', 'purchasePriceCents', 'downPaymentCents', 'originalLoanCents',
    'remainingLoanCents', 'monthlyMortgagePaymentCents', 'monthlyPropertyTaxCents', 'monthlyMaintenanceCents'
  ];
  if (!centFields.every((field) => Number.isSafeInteger(value[field]) && value[field] >= 0)) return null;
  if (value.referenceRentCents <= 0 || value.purchasePriceCents !== safeProduct(value.referenceRentCents, PROPERTY_POLICY.rentMonthsForPrice, 'Fictional property price')) return null;
  if (value.downPaymentCents !== roundedRatio(value.purchasePriceCents, PROPERTY_POLICY.downPaymentBps, BASIS_POINTS)) return null;
  if (value.originalLoanCents !== value.purchasePriceCents - value.downPaymentCents
    || value.remainingLoanCents > value.originalLoanCents) return null;
  if (value.mortgageAprBps !== PROPERTY_POLICY.mortgageAprBps || value.mortgageTermMonths !== PROPERTY_POLICY.mortgageTermMonths) return null;
  if (value.monthlyMortgagePaymentCents !== calculateMortgagePaymentCents(value.originalLoanCents, value.mortgageAprBps, value.mortgageTermMonths)) return null;
  if (value.monthlyPropertyTaxCents !== roundedRatio(value.purchasePriceCents, PROPERTY_POLICY.propertyTaxAprBps, MONTHLY_RATE_DENOMINATOR)
    || value.monthlyMaintenanceCents !== roundedRatio(value.purchasePriceCents, PROPERTY_POLICY.maintenanceAprBps, MONTHLY_RATE_DENOMINATOR)) return null;
  const settlements = [];
  const seenMonths = new Set();
  for (const entry of Array.isArray(value.settlements) ? value.settlements : []) {
    const normalized = normalizeSettlement(entry, value);
    if (!normalized || normalized.monthId <= value.createdMonthId || normalized.monthId > value.lastSettledMonthId || seenMonths.has(normalized.monthId)) continue;
    seenMonths.add(normalized.monthId);
    settlements.push(normalized);
    if (settlements.length >= PROPERTY_POLICY.settlementHistoryLimit) break;
  }
  const newestSettlement = settlements[0];
  if (newestSettlement && newestSettlement.monthId !== value.lastSettledMonthId) return null;
  if (newestSettlement && newestSettlement.closingLoanCents !== value.remainingLoanCents) return null;
  return {
    version: 1,
    id: value.id,
    boroughId: value.boroughId,
    apartmentId: value.apartmentId,
    createdMonthId: value.createdMonthId,
    lastSettledMonthId: value.lastSettledMonthId,
    referenceRentCents: value.referenceRentCents,
    purchasePriceCents: value.purchasePriceCents,
    downPaymentCents: value.downPaymentCents,
    originalLoanCents: value.originalLoanCents,
    remainingLoanCents: value.remainingLoanCents,
    mortgageAprBps: value.mortgageAprBps,
    mortgageTermMonths: value.mortgageTermMonths,
    monthlyMortgagePaymentCents: value.monthlyMortgagePaymentCents,
    monthlyPropertyTaxCents: value.monthlyPropertyTaxCents,
    monthlyMaintenanceCents: value.monthlyMaintenanceCents,
    settlements
  };
}

export function normalizePropertyProfile(value) {
  try { return normalizePropertyProfileUnsafe(value); }
  catch { return null; }
}

export function calculatePropertyMonthlyCosts(property) {
  const profile = normalizePropertyProfile(property);
  if (!profile) throw new RangeError('The saved fictional property profile is invalid.');
  const interestCents = roundedRatio(profile.remainingLoanCents, profile.mortgageAprBps, MONTHLY_RATE_DENOMINATOR);
  const scheduledPaymentCents = profile.remainingLoanCents === 0
    ? 0
    : Math.min(profile.monthlyMortgagePaymentCents, safeSum([profile.remainingLoanCents, interestCents], 'Mortgage payment'));
  const principalPaidCents = Math.max(0, scheduledPaymentCents - interestCents);
  const closingLoanCents = profile.remainingLoanCents - principalPaidCents;
  const totalHousingCostCents = safeSum([
    scheduledPaymentCents,
    profile.monthlyPropertyTaxCents,
    profile.monthlyMaintenanceCents
  ], 'Monthly owner housing cost');
  return {
    mortgagePaymentCents: scheduledPaymentCents,
    interestCents,
    principalPaidCents,
    closingLoanCents,
    propertyTaxCents: profile.monthlyPropertyTaxCents,
    maintenanceCents: profile.monthlyMaintenanceCents,
    totalHousingCostCents
  };
}

export function simulatePropertyMonth({ property, monthId } = {}) {
  const profile = normalizePropertyProfile(property);
  if (!profile) return { ok: false, reason: 'invalid-property' };
  if (!validMonthId(monthId)) return { ok: false, reason: 'invalid-month' };
  if (monthId <= profile.lastSettledMonthId || profile.settlements.some((entry) => entry.monthId === monthId)) {
    return { ok: false, reason: 'already-settled' };
  }
  let expectedMonthId;
  try { expectedMonthId = nextMonthId(profile.lastSettledMonthId); }
  catch { return { ok: false, reason: 'game-month-limit' }; }
  if (monthId !== expectedMonthId) return { ok: false, reason: 'out-of-sequence' };
  const costs = calculatePropertyMonthlyCosts(profile);
  const settlement = {
    monthId,
    openingLoanCents: profile.remainingLoanCents,
    mortgagePaymentCents: costs.mortgagePaymentCents,
    interestCents: costs.interestCents,
    principalPaidCents: costs.principalPaidCents,
    closingLoanCents: costs.closingLoanCents,
    propertyTaxCents: costs.propertyTaxCents,
    maintenanceCents: costs.maintenanceCents,
    totalHousingCostCents: costs.totalHousingCostCents
  };
  const nextProperty = normalizePropertyProfile({
    ...profile,
    lastSettledMonthId: monthId,
    remainingLoanCents: settlement.closingLoanCents,
    settlements: [settlement, ...profile.settlements].slice(0, PROPERTY_POLICY.settlementHistoryLimit)
  });
  if (!nextProperty) return { ok: false, reason: 'invalid-settlement' };
  return { ok: true, settlement, property: nextProperty };
}

export function calculatePropertyProjection({ property, months = PROPERTY_POLICY.comparisonMonths } = {}) {
  const profile = normalizePropertyProfile(property);
  if (!profile) throw new RangeError('The saved fictional property profile is invalid.');
  if (!Number.isSafeInteger(months) || months < 0 || months > 600) throw new RangeError('Projection months must be a whole number from 0 to 600.');
  let projected = profile;
  let mortgagePaymentsCents = 0;
  let interestPaidCents = 0;
  let propertyTaxCents = 0;
  let maintenanceCents = 0;
  let principalPaidCents = 0;
  let monthsProjected = 0;
  for (let index = 0; index < months; index += 1) {
    let monthId;
    try { monthId = nextMonthId(projected.lastSettledMonthId); }
    catch { break; }
    const result = simulatePropertyMonth({ property: projected, monthId });
    if (!result.ok) break;
    projected = result.property;
    monthsProjected += 1;
    mortgagePaymentsCents = safeSum([mortgagePaymentsCents, result.settlement.mortgagePaymentCents], 'Projected mortgage payments');
    interestPaidCents = safeSum([interestPaidCents, result.settlement.interestCents], 'Projected mortgage interest');
    propertyTaxCents = safeSum([propertyTaxCents, result.settlement.propertyTaxCents], 'Projected property taxes');
    maintenanceCents = safeSum([maintenanceCents, result.settlement.maintenanceCents], 'Projected maintenance');
    principalPaidCents = safeSum([principalPaidCents, result.settlement.principalPaidCents], 'Projected principal reduction');
  }
  const totalHousingCostCents = safeSum([mortgagePaymentsCents, propertyTaxCents, maintenanceCents], 'Projected owner housing cost');
  return {
    monthsProjected,
    mortgagePaymentsCents,
    interestPaidCents,
    propertyTaxCents,
    maintenanceCents,
    totalHousingCostCents,
    principalPaidCents,
    remainingLoanCents: projected.remainingLoanCents,
    equityCents: profile.purchasePriceCents - projected.remainingLoanCents
  };
}

export function calculatePropertyEquityCents(property) {
  const profile = normalizePropertyProfile(property);
  if (!profile) throw new RangeError('The saved fictional property profile is invalid.');
  return profile.purchasePriceCents - profile.remainingLoanCents;
}
