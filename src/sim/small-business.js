import { isValidGameMonthId, nextGameMonthId } from './monthly-economy.js';

export const DEFAULT_BUSINESS_PLAN = Object.freeze({
  name: 'Bronx Coffee Cart',
  startupCostCents: 60000,
  permitFeeCents: 15000,
  monthlyRentCents: 30000,
  supplyCostPerSaleCents: 120,
  sellingPriceCents: 400,
  expectedSalesPerMonth: 330,
  staffCount: 1,
  monthlyPayPerStaffCents: 25000
});

const MAX_SALES_PER_MONTH = 1000000;
const MAX_STAFF_COUNT = 10;
const MAX_SETTLEMENTS = 24;

function assertNonNegativeCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative whole number of cents.`);
  }
  return value;
}

function safeProduct(left, right, label) {
  const result = left * right;
  if (!Number.isSafeInteger(result)) throw new RangeError(`${label} is outside the supported range.`);
  return result;
}

function safeSum(values, label) {
  const result = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(result)) throw new RangeError(`${label} is outside the supported range.`);
  return result;
}

export function validateBusinessPlan(value) {
  const name = typeof value?.name === 'string' ? value.name.trim() : '';
  if (name.length < 2 || name.length > 80) throw new RangeError('Enter a business name between 2 and 80 characters.');
  const startupCostCents = assertNonNegativeCents(value?.startupCostCents, 'Startup cost');
  const permitFeeCents = assertNonNegativeCents(value?.permitFeeCents, 'Permit fee');
  const monthlyRentCents = assertNonNegativeCents(value?.monthlyRentCents, 'Monthly rent');
  const supplyCostPerSaleCents = assertNonNegativeCents(value?.supplyCostPerSaleCents, 'Supply cost per sale');
  const sellingPriceCents = assertNonNegativeCents(value?.sellingPriceCents, 'Selling price');
  const expectedSalesPerMonth = value?.expectedSalesPerMonth;
  if (!Number.isSafeInteger(expectedSalesPerMonth) || expectedSalesPerMonth < 0 || expectedSalesPerMonth > MAX_SALES_PER_MONTH) {
    throw new RangeError(`Expected monthly sales must be a whole number from 0 to ${MAX_SALES_PER_MONTH}.`);
  }
  const staffCount = value?.staffCount;
  if (!Number.isSafeInteger(staffCount) || staffCount < 0 || staffCount > MAX_STAFF_COUNT) {
    throw new RangeError(`Staff count must be a whole number from 0 to ${MAX_STAFF_COUNT}.`);
  }
  const monthlyPayPerStaffCents = assertNonNegativeCents(value?.monthlyPayPerStaffCents, 'Monthly pay per staff member');
  const startupTotalCents = safeSum([startupCostCents, permitFeeCents], 'Startup total');
  const revenueCents = safeProduct(expectedSalesPerMonth, sellingPriceCents, 'Monthly revenue');
  const suppliesCents = safeProduct(expectedSalesPerMonth, supplyCostPerSaleCents, 'Monthly supplies');
  const staffCostCents = safeProduct(staffCount, monthlyPayPerStaffCents, 'Monthly staff cost');
  safeSum([revenueCents, suppliesCents, monthlyRentCents, staffCostCents, startupTotalCents], 'Business plan totals');
  return {
    name,
    startupCostCents,
    permitFeeCents,
    monthlyRentCents,
    supplyCostPerSaleCents,
    sellingPriceCents,
    expectedSalesPerMonth,
    staffCount,
    monthlyPayPerStaffCents
  };
}

export function calculateBusinessMonthlyResult(value) {
  const plan = validateBusinessPlan(value);
  const revenueCents = safeProduct(plan.expectedSalesPerMonth, plan.sellingPriceCents, 'Monthly revenue');
  const suppliesCents = safeProduct(plan.expectedSalesPerMonth, plan.supplyCostPerSaleCents, 'Monthly supplies');
  const staffCostCents = safeProduct(plan.staffCount, plan.monthlyPayPerStaffCents, 'Monthly staff cost');
  const operatingCostsCents = safeSum([suppliesCents, plan.monthlyRentCents, staffCostCents], 'Monthly operating costs');
  return {
    revenueCents,
    suppliesCents,
    rentCents: plan.monthlyRentCents,
    staffCostCents,
    operatingCostsCents,
    netProfitCents: revenueCents - operatingCostsCents,
    ...plan
  };
}

export function createBusinessProfile({ id, currentMonthId, plan }) {
  const cleanPlan = validateBusinessPlan(plan);
  if (typeof id !== 'string' || !id || id.length > 120) throw new RangeError('A local business ID is required.');
  if (!isValidGameMonthId(currentMonthId)) throw new RangeError('Use a valid game month for the business start date.');
  return {
    version: 1,
    id,
    ...cleanPlan,
    cashCents: 0,
    createdMonthId: currentMonthId,
    lastSettledMonthId: currentMonthId,
    settlements: []
  };
}

function normalizeSettlement(value) {
  const integerFields = [
    'revenueCents', 'suppliesCents', 'rentCents', 'staffCostCents', 'operatingCostsCents',
    'netProfitCents', 'ownerContributionCents', 'openingCashCents', 'closingCashCents',
    'openingWalletCents', 'closingWalletCents'
  ];
  if (!value || !isValidGameMonthId(value.monthId) || integerFields.some((field) => !Number.isSafeInteger(value[field]))) return null;
  if (['revenueCents', 'suppliesCents', 'rentCents', 'staffCostCents', 'operatingCostsCents', 'ownerContributionCents', 'openingCashCents', 'closingCashCents']
    .some((field) => value[field] < 0)) return null;
  return {
    monthId: value.monthId,
    ...Object.fromEntries(integerFields.map((field) => [field, value[field]])),
    processedAt: typeof value.processedAt === 'string' && Number.isFinite(Date.parse(value.processedAt)) ? value.processedAt : ''
  };
}

export function normalizeBusinessProfile(value) {
  if (!value || value.version !== 1 || typeof value.id !== 'string' || !value.id || !isValidGameMonthId(value.createdMonthId)) return null;
  try {
    const plan = validateBusinessPlan(value);
    const cashCents = assertNonNegativeCents(value.cashCents, 'Business cash');
    const settlements = Array.isArray(value.settlements)
      ? value.settlements.map(normalizeSettlement).filter(Boolean).slice(0, MAX_SETTLEMENTS)
      : [];
    const lastSettledMonthId = isValidGameMonthId(value.lastSettledMonthId) && value.lastSettledMonthId >= value.createdMonthId
      ? value.lastSettledMonthId : value.createdMonthId;
    return {
      version: 1,
      id: value.id,
      ...plan,
      cashCents,
      createdMonthId: value.createdMonthId,
      lastSettledMonthId,
      settlements
    };
  } catch {
    return null;
  }
}

export function simulateBusinessMonth({ business: value, monthId, walletCents }) {
  const business = normalizeBusinessProfile(value);
  if (!business) throw new RangeError('The saved business plan is not valid.');
  if (!Number.isSafeInteger(walletCents)) throw new RangeError('The wallet must be a whole number of cents.');
  if (!isValidGameMonthId(monthId)) throw new RangeError('Use a valid game month for the business settlement.');
  const forecast = calculateBusinessMonthlyResult(business);
  if (monthId <= business.lastSettledMonthId || business.settlements.some((row) => row.monthId === monthId)) {
    return { ok: false, reason: 'already-settled', forecast, business };
  }
  let expectedNextMonth;
  try { expectedNextMonth = nextGameMonthId(business.lastSettledMonthId); }
  catch { throw new RangeError('The business has reached its supported game-month limit.'); }
  if (monthId !== expectedNextMonth) throw new RangeError('Business months must settle one at a time in game-clock order.');

  const openingCashCents = business.cashCents;
  const cashBeforeOwnerFundingCents = safeSum([openingCashCents, forecast.revenueCents], 'Available business cash');
  const ownerContributionCents = Math.max(0, forecast.operatingCostsCents - cashBeforeOwnerFundingCents);
  const availableWalletCents = Math.max(0, walletCents);
  if (ownerContributionCents > availableWalletCents) {
    return {
      ok: false,
      reason: 'shortfall',
      shortfallCents: ownerContributionCents - availableWalletCents,
      requiredContributionCents: ownerContributionCents,
      availableWalletCents,
      forecast,
      business
    };
  }
  const closingCashCents = safeSum([cashBeforeOwnerFundingCents, ownerContributionCents], 'Business cash before expenses') - forecast.operatingCostsCents;
  const closingWalletCents = walletCents - ownerContributionCents;
  if (closingCashCents < 0 || !Number.isSafeInteger(closingWalletCents)) throw new RangeError('The business settlement is outside the supported cash range.');
  const settlement = {
    monthId,
    revenueCents: forecast.revenueCents,
    suppliesCents: forecast.suppliesCents,
    rentCents: forecast.rentCents,
    staffCostCents: forecast.staffCostCents,
    operatingCostsCents: forecast.operatingCostsCents,
    netProfitCents: forecast.netProfitCents,
    ownerContributionCents,
    openingCashCents,
    closingCashCents,
    openingWalletCents: walletCents,
    closingWalletCents,
    processedAt: ''
  };
  const nextBusiness = {
    ...business,
    cashCents: closingCashCents,
    lastSettledMonthId: monthId,
    settlements: [settlement, ...business.settlements].slice(0, MAX_SETTLEMENTS)
  };
  return { ok: true, settlement, business: nextBusiness, closingWalletCents };
}
