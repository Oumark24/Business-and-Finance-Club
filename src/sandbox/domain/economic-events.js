// Deterministic daily economic events derived from a locked policy version.
// Event keys are derived from season/day/rule/entity, making every scheduled
// event idempotent: re-running a tick is a no-op for already-posted events.
//
// Entry directions follow double-entry rules:
//   wage:         Dr member cash / Cr Treasury cash   (city pays the member)
//   living-cost:  Dr Treasury cash / Cr member cash   (member pays the city)
//   rent, tax:    Dr Treasury cash / Cr member cash
// Every amount is a whole Orb; zero-amount rules produce no event.

import { assertOrbAmount } from './money.js';

const RULES = [
  { rule: 'wage', configKey: 'wage', direction: 'income' },
  { rule: 'living-cost', configKey: 'livingCost', direction: 'expense' },
  { rule: 'rent', configKey: 'rent', direction: 'expense' },
  { rule: 'tax', configKey: 'tax', direction: 'expense' }
];

export function createDailyEvents({ season, policyVersion, day, members }) {
  if (!Number.isSafeInteger(day) || day <= 0) {
    throw new RangeError('day must be a positive integer');
  }
  const paths = policyVersion?.config?.paths ?? {};
  const treasuryCash = season?.accounts?.treasuryCash;
  if (typeof treasuryCash !== 'string' || treasuryCash.length === 0) {
    throw new TypeError('season.accounts.treasuryCash is required');
  }

  const events = [];
  for (const member of members) {
    const pathConfig = paths[member.path];
    if (!pathConfig) {
      throw new Error(`Unknown starting path for member ${member.id}: ${String(member.path)}`);
    }
    for (const { rule, configKey, direction } of RULES) {
      const rawAmount = pathConfig[configKey] ?? 0;
      const amount = assertOrbAmount(rawAmount);
      if (amount === 0) continue;
      events.push({
        key: `${season.id}:day:${day}:${rule}:${member.id}`,
        seasonId: season.id,
        policyVersionId: policyVersion.id,
        day,
        rule,
        entityId: member.id,
        eventType: 'transfer',
        amount,
        debtorType: direction === 'income' ? 'city' : 'member',
        debtorId: direction === 'income' ? 'city-treasury' : member.id,
        creditorType: direction === 'income' ? 'member' : 'city',
        creditorId: direction === 'income' ? member.id : 'city-treasury',
        // The sending asset-cash account is always the credit side: wages
        // credit Treasury (the sender) and debit the member (the receiver);
        // expenses do the reverse.
        debitAccountId: direction === 'income' ? member.cashAccountId : treasuryCash,
        creditAccountId: direction === 'income' ? treasuryCash : member.cashAccountId,
        description: `${rule} for ${member.id} on simulated day ${day}`
      });
    }
  }
  return events;
}
