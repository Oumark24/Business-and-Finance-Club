// Shared Orbs <-> storage-minor-unit conversion for API boundaries.
// Authoritative calculations remain integer math; these helpers only translate
// externally supplied decimal Orbs and presented values.

import { ORB_SCALE, assertOrbAmount, assertStorageOrbAmount, minorUnitsToOrbs, parseOrbAmount } from './money.js';

const MONEY_KEYS = new Set([
  'availableCash', 'availableBalance', 'netWorth', 'recentChange', 'balance',
  'debit', 'credit', 'debit_total', 'credit_total', 'cachedDebit', 'cachedCredit',
  'openingSupply', 'opening_supply', 'price', 'unitCost', 'unit_cost',
  'operatingCosts', 'operating_costs', 'amount', 'totalAmount', 'total_amount',
  'cash', 'netCash', 'revenue', 'expenses', 'margin', 'contributedCapital',
  'inventory', 'outstandingOrbs', 'expectedOutstanding', 'openingIssuance',
  'issued', 'destroyed', 'totalCash', 'issuedOrbs', 'destroyedOrbs',
  'receipts', 'payments', 'netChange', 'operating', 'investing', 'financing',
  'netIncome', 'cogs', 'taxes', 'investmentIncome', 'assets', 'liabilities',
  'equity', 'retainedEarnings', 'totalLiabilitiesAndEquity', 'startingCash',
  'expectedIncome', 'expectedCosts', 'projectedFirstDayCashFlow',
  'transactionVolume', 'cityCollections', 'wage', 'livingCost', 'rent', 'tax',
  'principal', 'interest', 'loanAmount', 'payment', 'debt', 'profit', 'profitLoss',
  'startingAllocation', 'opening', 'operatingExpenses', 'cost', 'oldPrice', 'newPrice',
  'oldUnitCost', 'newUnitCost', 'oldOperatingCosts', 'newOperatingCosts',
  'revenueGrowth', 'profitLoss', 'capital', 'earnings', 'maxResidentLoan', 'maxBusinessLoan', 'outstandingPrincipal',
  'savingsBalance', 'totalSaved', 'targetAmount', 'savedAmount', 'monthlyContribution', 'firstContributionCents',
  'remainingCents', 'walletAfterFirstContributionCents', 'priceCents', 'costBasisCents', 'currentValueCents',
  'unrealizedGainLossCents', 'realizedGainLossCents', 'gross', 'fee', 'proceeds', 'releasedCostBasis',
  'positionValue', 'positionGainLoss', 'costBasis', 'realizedPl'
]);

// These response properties contain JSON evidence that the server has already
// normalized to Orbs using evidence-money.js explicit paths. They must not be
// recursively treated as storage-unit response objects. In particular, an old
// whole-Orb snapshot must never be divided by 100 a second time.
const OPAQUE_EVIDENCE_KEYS = new Set([
  'snapshot', 'dayReview', 'detail', 'details', 'mismatches',
  'canonicalPayload', 'canonical_payload_json', 'snapshot_json',
  'day_review_snapshot_json', 'metadata_json', 'detail_json',
  'details_json', 'mismatches_json', 'facts', 'factsJson', 'facts_json',
  'repaymentAssessment', 'repayment_assessment_json'
]);

function convertMoney(value, key, convert, skipOpaqueEvidence = false) {
  if (value === null || value === undefined) return value;
  if (skipOpaqueEvidence && key && OPAQUE_EVIDENCE_KEYS.has(key)) return value;
  if (Array.isArray(value)) return value.map((item) => convertMoney(item, key, convert, skipOpaqueEvidence));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        convertMoney(childValue, childKey, convert, skipOpaqueEvidence)
      ])
    );
  }
  if (key && MONEY_KEYS.has(key)) return convert(value);
  return value;
}

export function orbInputToStorage(value, scale = 1) {
  if (scale !== ORB_SCALE) return value;
  return convertMoney(value, '', (amount) => parseOrbAmount(amount), true);
}

export function orbAmountToStorage(value, scale = 1, { inputMoneyScale = 'orbs', allowZero = true } = {}) {
  if (inputMoneyScale === 'storage') return assertStorageOrbAmount(value, { allowZero });
  if (inputMoneyScale !== 'orbs') throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  if (scale === ORB_SCALE) return parseOrbAmount(value, { allowZero });
  return assertOrbAmount(value, { allowZero, scale });
}

export function storageToOrbOutput(value, scale = 1) {
  if (scale !== ORB_SCALE) return value;
  return convertMoney(value, '', (amount) => {
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return amount;
    return minorUnitsToOrbs(amount);
  }, true);
}
