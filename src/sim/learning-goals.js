import { simulateMonthlyBudgetStress } from './budget-stress.js';

// The three approved learning goals, measured only from the active profile's
// current fictional data. Nothing here writes balances or persists state.
export const LEARNING_GOALS_SCHEMA_VERSION = 1;

export const LEARNING_GOALS_NOTES = Object.freeze({
  scope: 'These three goals track your active fictional profile only; they are not real financial advice and never move your Orbs.'
});

function requireSafeCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be non-negative integer cents.`);
  }
  return value;
}

export function calculateGoalProgress({
  policy,
  availableReserveCents,
  incomeReductionBps = 0,
  billIncreaseBps = 0
} = {}) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new RangeError('Provide the active profile’s monthly policy.');
  }
  requireSafeCents(availableReserveCents, 'Available reserve');
  requireSafeCents(policy.netPayCents, 'Monthly net pay');
  requireSafeCents(policy.totalBillsCents, 'Monthly bills');

  const monthlyCashFlowCents = policy.netPayCents - policy.totalBillsCents;
  const reserveTargetCents = policy.totalBillsCents;
  const reserveStatus = availableReserveCents === reserveTargetCents
    ? 'equal'
    : availableReserveCents > reserveTargetCents ? 'above' : 'below';
  const reservePercent = reserveTargetCents > 0
    ? Math.min(100, Math.round((availableReserveCents / reserveTargetCents) * 100))
    : 100;

  const stress = simulateMonthlyBudgetStress({
    monthlyPolicy: policy,
    incomeReductionBps,
    billIncreaseBps,
    reserveCents: availableReserveCents
  });
  const baselineShortfallCents = Math.max(0, -stress.baselineCashFlowCents);
  const stressStatus = stress.monthlyShortfallCents > baselineShortfallCents
    ? 'worse'
    : stress.monthlyShortfallCents < baselineShortfallCents ? 'better' : 'unchanged';

  return {
    version: LEARNING_GOALS_SCHEMA_VERSION,
    monthlyCashFlowCents,
    reserveTargetCents,
    availableReserveCents,
    reservePercent,
    baselineShortfallCents,
    stressedShortfallCents: stress.monthlyShortfallCents,
    stress,
    goals: [
      {
        id: 'positive-cash-flow',
        status: monthlyCashFlowCents > 0 ? 'positive' : monthlyCashFlowCents === 0 ? 'balanced' : 'negative',
        valueCents: monthlyCashFlowCents
      },
      {
        id: 'one-month-reserve',
        status: reserveStatus,
        valueCents: availableReserveCents,
        targetCents: reserveTargetCents,
        percent: reservePercent
      },
      {
        id: 'stress-test',
        status: stressStatus,
        baselineShortfallCents,
        stressedShortfallCents: stress.monthlyShortfallCents
      }
    ]
  };
}

export function describeGoalProgress(progress) {
  if (!progress || progress.version !== LEARNING_GOALS_SCHEMA_VERSION) return null;
  const [cashFlow, reserve, stressTest] = progress.goals;
  const cashFlowMessage = cashFlow.status === 'positive'
    ? 'On track: this profile keeps a positive monthly cash flow after its scenario bills.'
    : cashFlow.status === 'balanced'
      ? 'Right at the line: cash flow after scenario bills is exactly zero this month.'
      : 'Not yet: after this profile’s scenario bills, monthly cash flow is still negative.';
  const reserveMessage = reserve.status === 'below'
    ? 'In progress: available cash does not yet cover one month of this profile’s bills.'
    : 'Goal met: available cash covers at least one full month of this profile’s bills.';
  const stressMessage = stressTest.status === 'worse'
    ? 'Under this fictional shock the shortfall grows; the reserve covers it for a shorter time.'
    : stressTest.status === 'better'
      ? 'Under this fictional shock the shortfall shrinks or disappears.'
      : stressTest.baselineShortfallCents > 0
        ? 'The shock leaves the shortfall unchanged; the reserve covers the same number of months.'
        : 'Under this shock this profile still breaks even or better each month.';
  return [cashFlowMessage, reserveMessage, stressMessage];
}
