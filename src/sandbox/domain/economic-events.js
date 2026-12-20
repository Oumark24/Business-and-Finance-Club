// Deterministic daily economic events derived from a locked policy version.
// Event keys are derived from season/day/rule/entity, making every scheduled
// event idempotent: re-running a tick is a no-op for already-posted events.
//
// Each event retains its primary cash sender/receiver for arrears handling.
// When the member and city income/expense accounts are supplied, the journal
// also contains both entities' sides. This keeps a member's personal balance
// sheet coherent: wages increase member cash and member income; member costs
// increase member expense and reduce member cash. The city side is posted in
// the same balanced entry.

import { assertOrbAmount } from './money.js';

const RULES = [
  { rule: 'wage', configKey: 'wage', direction: 'income' },
  { rule: 'living-cost', configKey: 'livingCost', direction: 'expense' },
  { rule: 'rent', configKey: 'rent', direction: 'expense' },
  { rule: 'tax', configKey: 'tax', direction: 'expense' }
];

function expenseAccountFor(member, rule) {
  if (rule === 'living-cost') return member.livingExpenseAccountId;
  if (rule === 'rent') return member.rentExpenseAccountId;
  if (rule === 'tax') return member.taxExpenseAccountId;
  return null;
}

function eventLines({ rule, direction, amount, member, season, description }) {
  const treasuryCash = season.accounts.treasuryCash;
  if (direction === 'income') {
    const memberIncome = member.incomeAccountId;
    const cityExpense = season.accounts.expenseAccountId;
    if (!memberIncome || !cityExpense) return null;
    return [
      { accountId: member.cashAccountId, description, debit: amount, credit: 0 },
      { accountId: memberIncome, description: `${rule} income`, debit: 0, credit: amount },
      { accountId: cityExpense, description: `${rule} city expense`, debit: amount, credit: 0 },
      { accountId: treasuryCash, description: `${rule} treasury payment`, debit: 0, credit: amount }
    ];
  }
  const memberExpense = expenseAccountFor(member, rule);
  const cityIncome = season.accounts.incomeAccountId;
  if (!memberExpense || !cityIncome) return null;
  return [
    { accountId: memberExpense, description: `${rule} member expense`, debit: amount, credit: 0 },
    { accountId: member.cashAccountId, description: `${rule} member payment`, debit: 0, credit: amount },
    { accountId: treasuryCash, description: `${rule} treasury receipt`, debit: amount, credit: 0 },
    { accountId: cityIncome, description: `${rule} city income`, debit: 0, credit: amount }
  ];
}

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
      const description = `${rule} for ${member.id} on simulated day ${day}`;
      const event = {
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
        description
      };
      const lines = eventLines({ rule, direction, amount, member, season, description });
      // Pure callers that only provide cash accounts retain the original
      // two-line shape. The scheduled service supplies the full account set.
      if (lines) event.lines = lines;
      events.push(event);
    }
  }
  return events;
}
