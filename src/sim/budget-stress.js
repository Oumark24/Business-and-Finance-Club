const BASIS_POINT_DENOMINATOR = 10_000n;
const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);

export const BUDGET_STRESS_POLICY_NOTE = 'Educational, fictional in-app budget scenario only; not tax or financial advice.';

function requireSafeCents(value, label) {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be stored as integer cents.`);
  }
  return value;
}

function requireNonNegativeSafeInteger(value, label) {
  requireSafeCents(value, label);
  if (value < 0) throw new RangeError(`${label} must be non-negative.`);
  return value;
}

function scaleCentsHalfUp(amountCents, multiplierBps, label) {
  const scaled = (BigInt(amountCents) * BigInt(multiplierBps) + BASIS_POINT_DENOMINATOR / 2n)
    / BASIS_POINT_DENOMINATOR;
  if (scaled > MAX_SAFE_CENTS) throw new RangeError(`${label} is outside the supported local range.`);
  return Number(scaled);
}

/**
 * Applies configurable fictional income-loss and monthly-cost shocks to an
 * existing monthly policy. It never changes the policy or reserve supplied.
 * Rates are integer basis points (10,000 = 100%); all money is integer cents.
 */
export function simulateMonthlyBudgetStress({
  monthlyPolicy,
  incomeReductionBps = 0,
  billIncreaseBps = 0,
  reserveCents = 0
} = {}) {
  if (!monthlyPolicy || typeof monthlyPolicy !== 'object' || Array.isArray(monthlyPolicy)) {
    throw new RangeError('Provide an existing monthly policy from the local simulator.');
  }

  const monthlyNetPayCents = requireNonNegativeSafeInteger(monthlyPolicy.netPayCents, 'Monthly net pay');
  const monthlyBillsCents = requireNonNegativeSafeInteger(monthlyPolicy.totalBillsCents, 'Monthly bills');
  requireNonNegativeSafeInteger(reserveCents, 'Cash reserve');
  requireNonNegativeSafeInteger(incomeReductionBps, 'Income reduction basis points');
  requireNonNegativeSafeInteger(billIncreaseBps, 'Bill increase basis points');
  if (incomeReductionBps > 10_000) {
    throw new RangeError('Income reduction cannot exceed 100% in this scenario.');
  }

  const stressedNetPayCents = scaleCentsHalfUp(
    monthlyNetPayCents,
    10_000 - incomeReductionBps,
    'Stressed monthly net pay'
  );
  const stressedBillsCents = scaleCentsHalfUp(
    monthlyBillsCents,
    10_000n + BigInt(billIncreaseBps),
    'Stressed monthly bills'
  );
  const monthlyCashFlowCents = stressedNetPayCents - stressedBillsCents;
  const monthlyShortfallCents = Math.max(0, -monthlyCashFlowCents);
  const fullShortfallMonthsCovered = monthlyShortfallCents > 0
    ? Number(BigInt(reserveCents) / BigInt(monthlyShortfallCents))
    : null;
  const reserveAfterFullShortfallMonthsCents = monthlyShortfallCents > 0
    ? Number(BigInt(reserveCents) % BigInt(monthlyShortfallCents))
    : reserveCents;

  return {
    baselineNetPayCents: monthlyNetPayCents,
    baselineBillsCents: monthlyBillsCents,
    baselineCashFlowCents: monthlyNetPayCents - monthlyBillsCents,
    incomeReductionBps,
    billIncreaseBps,
    stressedNetPayCents,
    stressedBillsCents,
    monthlyCashFlowCents,
    monthlyShortfallCents,
    reserveCents,
    fullShortfallMonthsCovered,
    reserveAfterFullShortfallMonthsCents,
    status: monthlyCashFlowCents > 0 ? 'surplus' : monthlyCashFlowCents === 0 ? 'balanced' : 'shortfall',
    policyNote: BUDGET_STRESS_POLICY_NOTE
  };
}
