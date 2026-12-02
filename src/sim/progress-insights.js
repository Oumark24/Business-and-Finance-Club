// Personal progress and admin-only aggregate insights for the fictional local
// simulation. Students see only their own profile; whole-cohort rollups are
// computed only for an admin viewer, contain no identities, and never rank.
export const PROGRESS_INSIGHTS_SCHEMA_VERSION = 1;

export const PROGRESS_NOTE = 'Your progress shows only this profile’s saved simulation data. Whole-class figures live only in the Admin area and contain no names or identities.';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function count(record, predicate) {
  return Array.isArray(record) ? record.filter(predicate).length : 0;
}

export function calculatePersonalProgress(member) {
  if (!isRecord(member) || typeof member.id !== 'string') {
    throw new RangeError('Provide the active member’s saved profile.');
  }
  const history = Array.isArray(member.economy?.history) ? member.economy.history : [];
  const lastMonth = history.length ? history[history.length - 1] : null;
  const goals = Array.isArray(member.goals) ? member.goals : [];
  const loan = member.banking?.loan ?? null;
  return {
    version: PROGRESS_INSIGHTS_SCHEMA_VERSION,
    profileId: member.id,
    monthsSettled: history.length,
    latestNetCashFlowCents: lastMonth && Number.isSafeInteger(lastMonth.netCashFlowCents) ? lastMonth.netCashFlowCents : null,
    savingsGoalsCount: goals.length,
    fundedGoalsCount: goals.filter((goal) => isRecord(goal)
      && Number.isSafeInteger(goal.target_cents) && Number.isSafeInteger(goal.current_cents)
      && goal.current_cents >= goal.target_cents).length,
    tradesCount: count(member.trades, () => true),
    businessMonthsSettled: count(member.business?.settlements, () => true),
    lifeEventsResolved: count(member.lifeEvents?.resolved, () => true),
    marketplacePurchases: count(member.marketplace?.purchases, () => true),
    loanRemainingCents: loan && Number.isSafeInteger(loan.remainingCents) ? loan.remainingCents : null
  };
}

export function calculateClassInsights(members, viewerRole) {
  if (viewerRole !== 'admin') {
    return { ok: false, error: 'admin-only', empty: true };
  }
  const profiles = Array.isArray(members) ? members.filter((member) => isRecord(member) && typeof member.id === 'string') : [];
  if (!profiles.length) {
    return { ok: true, version: PROGRESS_INSIGHTS_SCHEMA_VERSION, empty: true };
  }
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const monthsSettled = profiles.map((member) => calculatePersonalProgress(member).monthsSettled);
  return {
    ok: true,
    version: PROGRESS_INSIGHTS_SCHEMA_VERSION,
    empty: false,
    localProfileCount: profiles.length,
    totalMonthsSettled: sum(monthsSettled),
    averageMonthsSettled: Math.round((sum(monthsSettled) / profiles.length) * 10) / 10,
    totalTrades: sum(profiles.map((member) => count(member.trades, () => true))),
    totalMarketplacePurchases: sum(profiles.map((member) => count(member.marketplace?.purchases, () => true)))
  };
}

export function describeClassInsights(insights) {
  if (!insights || !insights.ok || insights.empty) return null;
  return `This browser’s simulation has ${insights.localProfileCount} local fictional profiles with ${insights.totalMonthsSettled} settled months in total (about ${insights.averageMonthsSettled} per profile), ${insights.totalTrades} practice trades, and ${insights.totalMarketplacePurchases} marketplace purchases. Aggregates only — no names, identities, or rankings.`;
}
