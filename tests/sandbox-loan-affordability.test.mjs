import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  assessLoanRepayment
} from '../src/sandbox/server/loan-service.js';
import { createVenture } from '../src/sandbox/server/venture-service.js';
import { recordSale } from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const SEASON = 'season-1';
const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-20T00:00:00.000Z';
const AS_OF = '2026-12-21T00:00:00.000Z';
const DAY_MS = 86400000;
const ADA = 'affordability-member-ada';
const STEWARD = 'affordability-steward';
const GRACE = 'affordability-member-grace';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t, { openingSupply = 100000, baselineDemand = false } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db,
    seasonId: SEASON,
    openingSupply,
    paths: { earner: { ...zeroPath } },
    baselineDemandEnabled: baselineDemand,
    nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('affordability-ada-membership', '${ADA}', '${SEASON}', 'member', 'active'),
      ('affordability-steward-membership', '${STEWARD}', '${SEASON}', 'steward', 'active');
    INSERT INTO member_paths (season_id, member_id, path) VALUES ('${SEASON}', '${ADA}', 'earner');
  `);
  return db;
}

function makePolicy({
  wage = 0,
  livingCost = 0,
  rent = 0,
  tax = 0,
  baselineDemand = false,
  daysPerRealDay = 3.5
} = {}) {
  return {
    config: {
      daysPerRealDay,
      dayLengthHours: 24 / daysPerRealDay,
      baselineDemandEnabled: baselineDemand,
      paths: { earner: { ...zeroPath, wage, livingCost, rent, tax } }
    }
  };
}

async function assess(db, { policy = makePolicy(), ...overrides } = {}) {
  return assessLoanRepayment({
    db,
    seasonId: SEASON,
    borrowerType: 'resident',
    borrowerId: ADA,
    principal: 100,
    rateAprBps: 0,
    termDays: 30,
    paymentIntervalDays: 30,
    policy,
    asOf: AS_OF,
    ...overrides
  });
}

async function recordReceivable(db, {
  key,
  amount,
  occurredAt = T0,
  memo = 'Receivable income',
  description = 'Income earned',
  code = 'income'
}) {
  const treasury = await db.get(
    "SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'",
    [SEASON]
  );
  const base = { seasonId: SEASON, ownerType: 'member', ownerId: ADA };
  const receivable = await ensureAccount(db, {
    ...base, code: 'receivables', name: 'Receivables', category: 'asset', statementGroup: 'investment'
  });
  const income = await ensureAccount(db, {
    ...base, code, name: 'Member Income', category: 'revenue', statementGroup: 'revenue'
  });
  const cityExpense = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'operating-expenses',
    name: 'City Operating Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  const result = await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: SEASON,
    idempotencyKey: key,
    memo,
    occurredAt,
    lines: [
      { accountId: receivable.id, description: 'Receivable receipt', debit: amount, credit: 0 },
      { accountId: income.id, description, debit: 0, credit: amount },
      { accountId: cityExpense.id, description: 'City income funding', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury income payment', debit: 0, credit: amount }
    ]
  });
  return result.entryId ?? `entry:${key}`;
}

async function reverseEntry(db, entryId, key, occurredAt) {
  const original = await db.get('SELECT * FROM journal_entries WHERE id = ?', [entryId]);
  const lines = await db.all(
    'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id',
    [entryId]
  );
  await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: original.season_id,
    idempotencyKey: key,
    memo: `Reverse ${entryId}`,
    occurredAt,
    reversesEntryId: entryId,
    lines: lines.map((line) => ({
      accountId: line.accountId,
      description: line.description,
      debit: line.credit,
      credit: line.debit
    }))
  });
}

async function fundCash(db, amount, key) {
  const treasury = await db.get(
    "SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'",
    [SEASON]
  );
  const base = { seasonId: SEASON, ownerType: 'member', ownerId: ADA };
  const cash = await ensureAccount(db, {
    ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
  });
  const capital = await ensureAccount(db, {
    ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution'
  });
  const allocation = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'allocation-expenses',
    name: 'Starting Allocation Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: SEASON,
    idempotencyKey: key,
    memo: `Capital funding ${key}`,
    occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Cash allocation', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Capital allocation', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function createBusiness(db, {
  sector = 'professional-services', price = 20, actorId = ADA, key = `business-${sector}`
} = {}) {
  const created = await createVenture({
    db,
    actor: { id: actorId, role: 'member', seasonId: SEASON },
    input: {
      seasonId: SEASON,
      name: `Business ${sector} ${actorId}`,
      sector,
      borough: 'queens',
      offer: 'Advisory',
      price,
      unitCost: sector === 'food' ? 5 : 0,
      operatingCosts: 0,
      status: 'active'
    },
    idempotencyKey: key,
    occurredAt: T0
  });
  return created.ventureId;
}

async function recordMarketSale(db, ventureId, key, occurredAt, day, quantity = 1) {
  const treasury = await db.get(
    "SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'",
    [SEASON]
  );
  const expense = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'operating-expenses',
    name: 'City Operating Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  return recordSale({
    db,
    actor: { id: 'system', seasonId: SEASON },
    ventureId,
    quantity,
    idempotencyKey: key,
    seasonId: SEASON,
    occurredAt,
    internal: true,
    buyer: {
      type: 'market',
      cashAccountId: treasury.id,
      expenseAccountId: expense.id,
      label: 'shared market'
    },
    day
  });
}

test('1.25 coverage boundaries are exact and use monthly obligations', async (t) => {
  const db = await fixture(t);
  const policy = makePolicy({ wage: 10 }); // 10 × 30 = 300 storage units/month.
  const cases = [
    { principal: 300, eligible: false, label: 'income 100 / obligations 100 fails' },
    { principal: 240, eligible: true, label: 'income 100 / obligations 80 reaches boundary' },
    { principal: 237, eligible: true, label: 'income 100 / obligations 79 passes' },
    { principal: 270, eligible: false, label: 'income 100 / obligations 90 fails' }
  ];
  for (const item of cases) {
    const result = await assess(db, { principal: item.principal, policy });
    assert.equal(result.monthlyIncome, 300, item.label);
    assert.equal(result.requiredMonthlyObligations, item.principal, item.label);
    assert.equal(result.bufferBps, 12500, item.label);
    assert.equal(result.recurringEligible, item.eligible, item.label);
    assert.equal(result.eligible, item.eligible, item.label);
  }
  const boundary = await assess(db, { principal: 240, policy });
  assert.equal(boundary.debtServiceCoverageBps, 12500);
});

test('literal income 100 coverage cases match the approved boundaries', async (t) => {
  const db = await fixture(t);
  await recordReceivable(db, {
    key: 'literal-recurring-one', amount: 50, memo: 'Recurring wage evidence', occurredAt: T0
  });
  await recordReceivable(db, {
    key: 'literal-recurring-two', amount: 50, memo: 'Recurring wage evidence', occurredAt: T1
  });
  for (const [principal, eligible] of [[100, false], [80, true], [79, true], [90, false]]) {
    const result = await assess(db, { principal });
    assert.equal(result.monthlyIncome, 100);
    assert.equal(result.requiredMonthlyObligations, principal);
    assert.equal(result.recurringEligible, eligible, `income 100 / obligations ${principal}`);
    assert.equal(result.eligible, eligible, `income 100 / obligations ${principal}`);
  }
});

test('payment intervals and partial terms normalize to 30 simulated days', async (t) => {
  const db = await fixture(t);
  const policy = makePolicy({ wage: 10 });
  const quarterly = await assess(db, { principal: 300, termDays: 90, paymentIntervalDays: 90, policy });
  assert.equal(quarterly.newTotalScheduledPayment, 300);
  assert.equal(quarterly.newScheduledPayment, 100);
  assert.equal(quarterly.requiredMonthlyObligations, 100);
  assert.equal(quarterly.eligible, true);

  const dueWithinMonth = await assess(db, { principal: 300, termDays: 30, paymentIntervalDays: 90, policy });
  assert.equal(dueWithinMonth.newScheduledPayment, 300);
  assert.equal(dueWithinMonth.eligible, false);

  const semiannual = await assess(db, { principal: 300, termDays: 360, paymentIntervalDays: 180, policy });
  assert.equal(semiannual.newScheduledPayment, 25);
  assert.equal(semiannual.eligible, true);
});

test('existing debt reduces remaining repayment capacity', async (t) => {
  const db = await fixture(t);
  const policy = makePolicy({ wage: 100 }); // 3000 storage units/month.
  const before = await assess(db, { principal: 100, policy });
  assert.equal(before.eligible, true);
  db.sqlite.exec(`
    INSERT INTO loans
      (id, season_id, borrower_type, borrower_id, principal, rate_apr_bps, rate_type,
       term_days, payment_interval_days, next_payment_day, last_payment_day, status,
       idempotency_key, created_at)
    VALUES
      ('existing-debt', '${SEASON}', 'resident', '${ADA}', 10000, 0, 'fixed',
       90, 30, 30, 0, 'active', 'existing-debt-key', '${T0}')
  `);
  const after = await assess(db, { principal: 100, policy });
  assert.equal(after.existingDebtPrincipal, 10000);
  assert.ok(after.existingScheduledPayments > 0);
  assert.ok(after.requiredMonthlyObligations > before.requiredMonthlyObligations);
  assert.equal(after.eligible, false);
});

test('one-time and unrelated occasional receipts do not establish recurring income', async (t) => {
  const db = await fixture(t);
  await recordReceivable(db, { key: 'one-time-receipt', amount: 1000, memo: 'One-time gift' });
  const oneTime = await assess(db);
  assert.equal(oneTime.observedIncomeDays, 1);
  assert.equal(oneTime.recurringIncomeDays, 0);
  assert.equal(oneTime.monthlyIncome, 0);
  assert.equal(oneTime.eligible, false);

  const otherDb = await fixture(t);
  await recordReceivable(otherDb, { key: 'occasional-one', amount: 1000, memo: 'First unrelated receipt' });
  await recordReceivable(otherDb, {
    key: 'occasional-two', amount: 2000, memo: 'Second unrelated receipt', occurredAt: T1
  });
  const occasional = await assess(otherDb);
  assert.equal(occasional.observedIncomeDays, 2);
  assert.equal(occasional.recurringIncomeDays, 0);
  assert.equal(occasional.monthlyIncome, 0);
  assert.equal(occasional.eligible, false);
});

test('consistent recurring receipts qualify and reversed receipts do not count', async (t) => {
  const db = await fixture(t);
  const first = await recordReceivable(db, {
    key: 'recurring-one', amount: 1000, memo: 'Recurring wage evidence', occurredAt: T0
  });
  await recordReceivable(db, {
    key: 'recurring-two', amount: 1000, memo: 'Recurring wage evidence', occurredAt: T1
  });
  const recurring = await assess(db, { principal: 100 });
  assert.equal(recurring.recurringIncomeDays, 2);
  assert.equal(recurring.monthlyIncome, 2000);
  assert.equal(recurring.recurringEligible, true);

  await reverseEntry(db, first, 'recurring-one-reversal', AS_OF);
  const reversed = await assess(db);
  assert.equal(reversed.recurringIncomeDays, 0);
  assert.equal(reversed.monthlyIncome, 0);
  assert.equal(reversed.recurringEligible, false);
});

test('liquid cash fallback reserves essential expenses and is not recurring income', async (t) => {
  const db = await fixture(t);
  const policy = makePolicy({ livingCost: 10 }); // 300 storage units/month reserve.
  await fundCash(db, 350, 'cash-350');
  const insufficient = await assess(db, { principal: 100, policy });
  assert.equal(insufficient.monthlyIncome, 0);
  assert.equal(insufficient.recurringEligible, false);
  assert.equal(insufficient.cashFallbackRequired, 400);
  assert.equal(insufficient.liquidEligible, false);

  await fundCash(db, 100, 'cash-100');
  const sufficient = await assess(db, { principal: 100, policy });
  assert.equal(sufficient.availableCash, 450);
  assert.equal(sufficient.cashFallbackRequired, 400);
  assert.equal(sufficient.recurringEligible, false);
  assert.equal(sufficient.liquidEligible, true);
  assert.equal(sufficient.eligible, true);
});

test('overdue debt retains its stored principal and interest in affordability', async (t) => {
  const db = await fixture(t);
  const policy = makePolicy({ wage: 100 });
  db.sqlite.exec(`
    INSERT INTO loans
      (id, season_id, borrower_type, borrower_id, principal, rate_apr_bps, rate_type,
       term_days, payment_interval_days, next_payment_day, last_payment_day, status,
       idempotency_key, created_at)
    VALUES
      ('overdue-debt', '${SEASON}', 'resident', '${ADA}', 10000, 0, 'fixed',
       90, 30, 1, 0, 'overdue', 'overdue-debt-key', '${T0}');
    INSERT INTO loan_payments
      (id, loan_id, season_id, day, kind, status, amount, principal_amount, interest_amount,
       idempotency_key, created_at)
    VALUES
      ('overdue-payment', 'overdue-debt', '${SEASON}', 1, 'scheduled', 'overdue', 3374, 3333, 41,
       'overdue-payment-key', '${T0}');
  `);
  const result = await assess(db, { principal: 100, policy });
  assert.equal(result.existingDebtPrincipal, 10000);
  assert.equal(result.existingTotalScheduledPayments, 10041);
  assert.equal(result.existingScheduledPayments, 3347);
});

test('large values fail safely instead of overflowing', async (t) => {
  const db = await fixture(t);
  await assert.rejects(
    assess(db, { principal: Number.MAX_SAFE_INTEGER, rateAprBps: 500, termDays: 90 }),
    /safe integer range/
  );
});

test('observation window uses simulated days rather than 30 real calendar days', async (t) => {
  const oldDb = await fixture(t);
  await recordReceivable(oldDb, {
    key: 'old-receipt-one', amount: 50, memo: 'Recurring wage evidence', occurredAt: '2026-11-01T00:00:00.000Z'
  });
  await recordReceivable(oldDb, {
    key: 'old-receipt-two', amount: 50, memo: 'Recurring wage evidence', occurredAt: '2026-11-02T00:00:00.000Z'
  });
  const old = await assess(oldDb);
  assert.equal(old.observedIncomeDays, 0);
  assert.equal(old.monthlyIncome, 0);

  const recentDb = await fixture(t);
  await recordReceivable(recentDb, {
    key: 'recent-receipt-one', amount: 50, memo: 'Recurring wage evidence', occurredAt: '2026-12-13T00:00:00.000Z'
  });
  await recordReceivable(recentDb, {
    key: 'recent-receipt-two', amount: 50, memo: 'Recurring wage evidence', occurredAt: '2026-12-14T00:00:00.000Z'
  });
  const recent = await assess(recentDb);
  assert.equal(recent.observedIncomeDays, 2);
  assert.equal(recent.monthlyIncome, 100);
});

test('competing businesses share funded customer cash instead of each receiving the whole pool', async (t) => {
  const db = await fixture(t, { openingSupply: 100, baselineDemand: true });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES ('${GRACE}', 'Grace', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('affordability-grace-membership', '${GRACE}', '${SEASON}', 'member', 'active');
  `);
  const firstId = await createBusiness(db, { key: 'business-one' });
  const secondId = await createBusiness(db, { actorId: GRACE, key: 'business-two' });
  const policy = makePolicy({ baselineDemand: true });
  const first = await assess(db, { borrowerType: 'business', borrowerId: firstId, policy });
  const second = await assess(db, { borrowerType: 'business', borrowerId: secondId, policy });
  assert.ok(first.projectedRevenue > 0);
  assert.ok(second.projectedRevenue > 0);
  assert.ok(first.customerFunds < first.totalCustomerFunds);
  assert.ok(second.customerFunds < second.totalCustomerFunds);
  assert.ok(first.customerFunds + second.customerFunds <= first.totalCustomerFunds);
});

test('business loans require funded demand or actual sale history', async (t) => {
  const emptyDb = await fixture(t, { openingSupply: 0, baselineDemand: true });
  const emptyVenture = await createBusiness(emptyDb);
  const empty = await assess(emptyDb, {
    borrowerType: 'business', borrowerId: emptyVenture, policy: makePolicy({ baselineDemand: true })
  });
  assert.equal(empty.customerFunds, 0);
  assert.equal(empty.projectedRevenue, 0);
  assert.equal(empty.monthlyIncome, 0);
  assert.equal(empty.eligible, false);

  const db = await fixture(t, { openingSupply: 10000, baselineDemand: false });
  const ventureId = await createBusiness(db);
  await recordMarketSale(db, ventureId, 'business-sale-one', T0, 1);
  await recordMarketSale(db, ventureId, 'business-sale-two', T1, 2, 2);
  const history = await assess(db, {
    borrowerType: 'business', borrowerId: ventureId, principal: 100,
    policy: makePolicy({ baselineDemand: false })
  });
  assert.ok(history.observedIncomeDays >= 2);
  assert.ok(history.recurringIncomeDays >= 2);
  assert.ok(history.monthlyIncome > 0);
  assert.equal(history.recurringEligible, true);
});

test('inventory-backed businesses cannot project sales without inventory', async (t) => {
  const db = await fixture(t, { openingSupply: 10000, baselineDemand: true });
  const ventureId = await createBusiness(db, { sector: 'food', price: 20 });
  const result = await assess(db, {
    borrowerType: 'business', borrowerId: ventureId,
    policy: makePolicy({ baselineDemand: true })
  });
  assert.equal(result.inventoryUnits, 0);
  assert.equal(result.projectedRevenue, 0);
  assert.equal(result.monthlyIncome, 0);
  assert.equal(result.eligible, false);
});
