import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { processLoanDay } from '../src/sandbox/server/loan-service.js';
import { createVenture } from '../src/sandbox/server/venture-service.js';
import { getMonetaryPolicyStatus, runMonetaryPolicyDay } from '../src/sandbox/server/monetary-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fundMember(db, memberId, amount, key) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const base = { seasonId: 'season-1', ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, { ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  const allocation = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: `Fund ${memberId}`, occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Cash allocation', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Capital allocation', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
  return `entry:${key}`;
}

async function fundMemberIncome(db, memberId, amount, key, occurredAt = T0) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const base = { seasonId: 'season-1', ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, {
    ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
  });
  const income = await ensureAccount(db, {
    ...base, code: 'income', name: 'Member Income', category: 'revenue', statementGroup: 'revenue'
  });
  const cityExpense = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id, code: 'operating-expenses',
    name: 'City Operating Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: `Temporary income for ${memberId}`, occurredAt,
    lines: [
      { accountId: cash.id, description: 'Income receipt', debit: amount, credit: 0 },
      { accountId: income.id, description: 'Income earned', debit: 0, credit: amount },
      { accountId: cityExpense.id, description: 'City income funding', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury income payment', debit: 0, credit: amount }
    ]
  });
  return `entry:${key}`;
}

async function fundRecurringMemberIncome(db, memberId, amount, key) {
  const first = await fundMemberIncome(db, memberId, amount, `${key}:first`, T0);
  const second = await fundMemberIncome(
    db, memberId, amount, `${key}:second`, new Date(Date.parse(T0) + 86400000).toISOString()
  );
  return [first, second];
}

async function reverseJournalEntry(db, entryId, key) {
  const original = await db.get('SELECT * FROM journal_entries WHERE id = ?', [entryId]);
  const lines = await db.all('SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id', [entryId]);
  await postJournalEntry(db, {
    id: `entry:${key}:reversal`, seasonId: original.season_id, idempotencyKey: `${key}:reversal`,
    memo: `Reverse temporary fixture entry ${entryId}`, occurredAt: T0, reversesEntryId: entryId,
    lines: lines.map((line) => ({
      accountId: line.accountId, description: line.description, debit: line.credit, credit: line.debit
    }))
  });
}

async function moveCashToSavings(db, memberId, amount, key) {
  const cash = await db.get(
    "SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'member-cash'",
    [memberId]
  );
  const savings = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'member', ownerId: memberId, code: 'savings-cash',
    name: 'Savings Cash', category: 'asset', statementGroup: 'savings'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: 'Move cash to savings', occurredAt: T0,
    lines: [
      { accountId: savings.id, description: 'Savings deposit', debit: amount, credit: 0 },
      { accountId: cash.id, description: 'Cash moved to savings', debit: 0, credit: amount }
    ]
  });
  return `entry:${key}`;
}

async function fundVenture(db, ventureId, amount, key) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const base = { seasonId: 'season-1', ownerType: 'venture', ownerId: ventureId };
  const cash = await ensureAccount(db, { ...base, code: 'cash', name: 'Venture Cash', category: 'asset', statementGroup: 'cash' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  const allocation = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: `Fund ${ventureId}`, occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Cash allocation', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Capital allocation', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function fixture(t, { livingCost = 0, monetaryPolicy = {}, openingSupply = 1000 } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T00:00:00.000Z') });
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply,
    paths: { earner: { ...zeroPath, livingCost } }, baselineDemandEnabled: true,
    monetaryPolicy, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('loan-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('loan-m-grace', '${GRACE}', 'season-1', 'member', 'active'),
      ('loan-m-steward', '${STEWARD}', 'season-1', 'steward', 'active');
    INSERT INTO member_paths (season_id, member_id, path) VALUES ('season-1', '${ADA}', 'earner');
  `);
  await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'member', ownerId: ADA,
    code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
  });
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  async function call(path, user, { method = 'GET', body } = {}) {
    const response = await handleSandboxApi(new Request(`https://sandbox.local${path}`, {
      method,
      headers: { 'x-sandbox-test-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, {});
    return { status: response.status, body: await response.json() };
  }
  return { db, call };
}

function balance(db, ownerType, ownerId, code) {
  const account = db.get('SELECT id, category FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?', ['season-1', ownerType, ownerId, code]);
  if (!account) return 0;
  const row = db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  if (!row) return 0;
  return account.category === 'asset' || account.category === 'expense'
    ? row.debit_total - row.credit_total
    : row.credit_total - row.debit_total;
}

async function applyAndApprove(call, { principal = 100, key = 'loan-1', db = null, capacityIncome = 25000 } = {}) {
  // These legacy member-scoped fixtures intentionally use a zero-income path
  // for scheduler assertions. Temporarily record income for application and
  // approval, then reverse that exact journal entry before scheduled events.
  const incomeEntryIds = db ? await fundRecurringMemberIncome(db, ADA, capacityIncome, `${key}:capacity`) : [];
  try {
    const applied = await call('/api/sandbox/loans/applications', ADA, {
      method: 'POST', body: { borrowerType: 'resident', principal, rateType: 'fixed', termDays: 90, idempotencyKey: key }
    });
    assert.equal(applied.status, 201, JSON.stringify(applied.body));
    assert.equal(applied.body.status, 'pending');
    const approved = await call(`/api/sandbox/loans/applications/${applied.body.loanId}/review`, STEWARD, {
      method: 'POST', body: { decision: 'approve' }
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    return { applied, approved };
  } finally {
    for (const entryId of incomeEntryIds) await reverseJournalEntry(db, entryId, entryId.slice(6));
  }
}

test('resident loan origination, additional payment, early payoff, and supply records reconcile', async (t) => {
  const { db, call } = await fixture(t);
  const { applied, approved } = await applyAndApprove(call, { db });
  const loanId = applied.body.loanId;
  assert.equal(approved.body.status, 'active');
  assert.equal(approved.body.principal, 10000);
  assert.equal(balance(db, 'member', ADA, 'member-cash'), 10000);
  assert.equal(balance(db, 'member', ADA, 'loan-liability'), 10000);
  assert.equal(balance(db, 'city', 'city:season-1:treasury', 'loans-receivable'), 10000);
  assert.equal((await getSupplyProjection(db, 'season-1')).reconciled, true);
  const denied = await call(`/api/sandbox/loans/applications/${loanId}/review`, GRACE, { method: 'POST', body: { decision: 'approve' } });
  assert.equal(denied.status, 403);

  const nowUtc = new Date(Date.parse(T0) + 7 * 60 * 60 * 1000).toISOString();
  const tick = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(tick.daysProcessed, 1, JSON.stringify(tick));
  const payment = await call(`/api/sandbox/loans/${loanId}/payments`, ADA, {
    method: 'POST', body: { amount: 10, idempotencyKey: 'additional-1' }
  });
  assert.equal(payment.status, 201, JSON.stringify(payment.body));
  assert.equal(payment.body.payment.principalAmount, 999);
  assert.equal(payment.body.payment.interestAmount, 1);
  const replay = await call(`/api/sandbox/loans/${loanId}/payments`, ADA, {
    method: 'POST', body: { amount: 10, idempotencyKey: 'additional-1' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE status = \'posted\'').n, 1);

  await fundMember(db, ADA, 10000, 'early-payoff-fund');
  const early = await call(`/api/sandbox/loans/${loanId}/payments`, ADA, {
    method: 'POST', body: { amount: 90.01, idempotencyKey: 'early-1' }
  });
  assert.equal(early.status, 201, JSON.stringify(early.body));
  assert.equal(early.body.payment.kind, 'early');
  assert.equal(early.body.nextStatus, 'repaid');
  assert.equal(balance(db, 'member', ADA, 'loan-liability'), 0);
  assert.equal((await getSupplyProjection(db, 'season-1')).reconciled, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE status = \'posted\'').n, 2);
});

test('essential living expenses precede scheduled loan payments and overdue retries are idempotent', async (t) => {
  const { db, call } = await fixture(t, { livingCost: 90, openingSupply: 10000 });
  const { applied } = await applyAndApprove(call, { key: 'loan-priority', db, capacityIncome: 200000 });
  const loanId = applied.body.loanId;
  db.sqlite.exec(`UPDATE loans SET next_payment_day = 1 WHERE id = '${loanId}'`);
  const nowUtc = new Date(Date.parse(T0) + 7 * 60 * 60 * 1000).toISOString();
  const first = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(first.daysProcessed, 1, JSON.stringify(first));
  assert.equal(first.seasons[0]?.failure ?? null, null);
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [loanId]).status, 'overdue');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ? AND status = \'overdue\'', [loanId]).n, 1);
  assert.ok(balance(db, 'member', ADA, 'living-expenses') > 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ? AND status = \'posted\'', [loanId]).n, 0);

  await fundMember(db, ADA, 10000, 'loan-retry-fund');
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const retry = await processLoanDay({ db, seasonId: 'season-1', day: 1, occurredAt: nowUtc, policy });
  assert.equal(retry.errors.length, 0, JSON.stringify(retry));
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [loanId]).status, 'active');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ? AND status = \'posted\'', [loanId]).n, 1);
  const replay = await processLoanDay({ db, seasonId: 'season-1', day: 1, occurredAt: nowUtc, policy });
  assert.equal(replay.posted, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ?', [loanId]).n, 1);
});

test('business loans fund the authorized venture and remain visible only to its owner and leadership', async (t) => {
  const { db, call } = await fixture(t);
  const created = await createVenture({
    db,
    actor: { id: ADA, role: 'member', seasonId: 'season-1' },
    input: {
      seasonId: 'season-1', name: 'Loan Services', sector: 'professional-services', borough: 'queens',
      offer: 'Advisory', price: 20, unitCost: 0, operatingCosts: 0, status: 'active'
    },
    idempotencyKey: 'business-loan-venture', occurredAt: T0
  });
  const ventureId = created.ventureId;
  await fundVenture(db, ventureId, 10000, 'business-loan-fund');
  const applied = await call('/api/sandbox/loans/applications', ADA, {
    method: 'POST',
    body: { borrowerType: 'business', ventureId, principal: 200, rateType: 'variable', termDays: 180, idempotencyKey: 'business-loan-1' }
  });
  assert.equal(applied.status, 201, JSON.stringify(applied.body));
  const approved = await call(`/api/sandbox/loans/applications/${applied.body.loanId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.borrowerType, 'business');
  assert.equal(balance(db, 'venture', ventureId, 'cash'), 30000);
  assert.equal(balance(db, 'venture', ventureId, 'loan-liability'), 20000);
  assert.equal((await getSupplyProjection(db, 'season-1')).reconciled, true);
  const ownLoans = await call('/api/sandbox/loans', ADA);
  assert.equal(ownLoans.status, 200);
  assert.equal(ownLoans.body.loans.length, 1);
  assert.equal(ownLoans.body.loans[0].borrowerType, 'business');
  const otherLoans = await call('/api/sandbox/loans', GRACE);
  assert.equal(otherLoans.body.loans.length, 0);
  const leadershipLoans = await call('/api/sandbox/loans', STEWARD);
  assert.equal(leadershipLoans.body.loans.length, 1);
});

test('leadership can version monetary policy and audited supply while members cannot mutate them', async (t) => {
  const { db, call } = await fixture(t);
  const status = await call('/api/sandbox/economy/monetary-policy', ADA);
  assert.equal(status.status, 200);
  assert.equal(status.body.policy.loanAprBps, 500);
  const deniedPolicy = await call('/api/sandbox/steward/policies', ADA, {
    method: 'POST', body: { config: { loanAprBps: 600 }, effectiveFromDay: 1, idempotencyKey: 'denied-policy' }
  });
  assert.equal(deniedPolicy.status, 403);
  const created = await call('/api/sandbox/steward/policies', STEWARD, {
    method: 'POST',
    body: { config: { loanAprBps: 600, maxResidentLoan: 2000 }, effectiveFromDay: 1, idempotencyKey: 'policy-1' }
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const replay = await call('/api/sandbox/steward/policies', STEWARD, {
    method: 'POST',
    body: { config: { loanAprBps: 600, maxResidentLoan: 2000 }, effectiveFromDay: 1, idempotencyKey: 'policy-1' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.status, 'duplicate');
  const issued = await call('/api/sandbox/steward/supply', STEWARD, {
    method: 'POST', body: { type: 'issuance', amount: 10, idempotencyKey: 'supply-issue' }
  });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  assert.equal((await getSupplyProjection(db, 'season-1')).outstandingOrbs, 101000);
  const destroyed = await call('/api/sandbox/steward/supply', STEWARD, {
    method: 'POST', body: { type: 'destruction', amount: 5, idempotencyKey: 'supply-destroy' }
  });
  assert.equal(destroyed.status, 201, JSON.stringify(destroyed.body));
  assert.equal((await getSupplyProjection(db, 'season-1')).outstandingOrbs, 100500);
  const deniedSupply = await call('/api/sandbox/steward/supply', ADA, {
    method: 'POST', body: { type: 'issuance', amount: 1, idempotencyKey: 'denied-supply' }
  });
  assert.equal(deniedSupply.status, 403);
});

test('automatic monetary policy records a safeguarded action once and replays without duplication', async (t) => {
  const { db } = await fixture(t, {
    monetaryPolicy: {
      monetaryPolicyIntervalDays: 1,
      inflationThresholdBps: 500,
      slowdownThresholdBps: -500,
      rateStepBps: 100,
      supplyStepBps: 100
    }
  });
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  await db.batch([
    {
      sql: `INSERT INTO engine_snapshots
              (id, season_id, day, outstanding_orbs, total_cash, issued_orbs, destroyed_orbs, policy_version_id, created_at)
            VALUES ('snapshot-baseline', 'season-1', 1, 50000, 50000, 0, 0, ?, ?)`,
      params: [policy.id, T0]
    },
    // Monetary policy requires a transparent price index, not supply growth.
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES ('observation-baseline', 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: [JSON.stringify({ day: 1, priceIndexBps: 10000 }), T0]
    },
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES ('observation-current', 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: [JSON.stringify({ day: 2, priceIndexBps: 11000 }), T0]
    }
  ]);
  const first = await runMonetaryPolicyDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal(first.status, 'posted', JSON.stringify(first));
  assert.equal(first.type, 'destruction');
  assert.equal(first.amount, 500);
  assert.equal(first.toRate, 600);
  assert.equal((await getSupplyProjection(db, 'season-1')).outstandingOrbs, 99500);
  const nextPolicy = await db.get('SELECT * FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1', ['season-1']);
  assert.equal(JSON.parse(nextPolicy.config_json).loanAprBps, 600);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM engine_events WHERE event_type = 'destruction'").n, 1);
  const replay = await runMonetaryPolicyDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal(replay.status, 'duplicate');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM engine_events WHERE event_type = 'destruction'").n, 1);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', ['season-1']).n, 2);
});

test('refinancing atomically replaces principal, preserves history, and reconciles supply', async (t) => {
  const { db, call } = await fixture(t);
  const { applied } = await applyAndApprove(call, { principal: 1000, key: 'refi-original', db });
  const oldLoanId = applied.body.loanId;
  const nowUtc = '2026-12-19T07:00:00.000Z';
  const tick = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(tick.daysProcessed, 1, JSON.stringify(tick));
  const requested = await call(`/api/sandbox/loans/${oldLoanId}/refinance`, ADA, {
    method: 'POST', body: { rateType: 'fixed', termDays: 180, idempotencyKey: 'refi-request' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  assert.equal(requested.body.status, 'pending');
  assert.equal(requested.body.principal, 100000);
  assert.equal(requested.body.refinanceOfId, oldLoanId);
  const newLoanId = requested.body.loanId;
  const requestReplay = await call(`/api/sandbox/loans/${oldLoanId}/refinance`, ADA, {
    method: 'POST', body: { rateType: 'fixed', termDays: 180, idempotencyKey: 'refi-request' }
  });
  assert.equal(requestReplay.status, 200);
  assert.equal(requestReplay.body.duplicate, true);
  const denied = await call(`/api/sandbox/loans/${oldLoanId}/refinance`, GRACE, {
    method: 'POST', body: { rateType: 'fixed', termDays: 180, idempotencyKey: 'refi-denied' }
  });
  assert.equal(denied.status, 403);

  const incomeEntryIds = await fundRecurringMemberIncome(db, ADA, 25000, 'refi-capacity');
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const approved = await call(`/api/sandbox/loans/applications/${newLoanId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'active');
  assert.equal(approved.body.oldLoan.status, 'refinanced');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount + 1);
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [oldLoanId]).status, 'refinanced');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [newLoanId]).status, 'active');
  const payoff = db.get('SELECT * FROM loan_payments WHERE loan_id = ? AND kind = \'refinance\'', [oldLoanId]);
  assert.equal(payoff.principal_amount, 100000);
  assert.equal(payoff.interest_amount, 13);
  assert.equal(payoff.amount, 100013);
  for (const entryId of incomeEntryIds) await reverseJournalEntry(db, entryId, entryId.slice(6));
  const settledJournalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  assert.equal(balance(db, 'member', ADA, 'member-cash'), 99987);
  assert.equal(balance(db, 'member', ADA, 'loan-liability'), 100000);
  assert.equal((await getSupplyProjection(db, 'season-1')).reconciled, true);
  const oldPayment = await call(`/api/sandbox/loans/${oldLoanId}/payments`, ADA, {
    method: 'POST', body: { amount: 1, idempotencyKey: 'old-loan-payment' }
  });
  assert.equal(oldPayment.status, 409);
  const approvalReplay = await call(`/api/sandbox/loans/applications/${newLoanId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approvalReplay.status, 200);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, settledJournalCount);
});

test('small hardship reductions are automatic and change future scheduled principal', async (t) => {
  const { db, call } = await fixture(t);
  const { applied } = await applyAndApprove(call, { principal: 100, key: 'hardship-small-loan', db });
  const loanId = applied.body.loanId;
  db.sqlite.exec("UPDATE simulation_clock SET last_completed_day = 10 WHERE season_id = 'season-1'");
  const requested = await call(`/api/sandbox/loans/${loanId}/adjustments`, ADA, {
    method: 'POST',
    body: { adjustmentType: 'reduce_payment', amount: 32, reason: 'Temporary income reduction', idempotencyKey: 'hardship-small' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  assert.equal(requested.body.status, 'approved');
  assert.equal(requested.body.automatic, true);
  assert.equal(requested.body.loan.nextPaymentDay, 40);
  const replay = await call(`/api/sandbox/loans/${loanId}/adjustments`, ADA, {
    method: 'POST',
    body: { adjustmentType: 'reduce_payment', amount: 32, reason: 'Temporary income reduction', idempotencyKey: 'hardship-small' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const processed = await processLoanDay({ db, seasonId: 'season-1', day: 40, occurredAt: '2026-12-20T00:00:00.000Z', policy });
  assert.equal(processed.posted, 1, JSON.stringify(processed));
  const payment = db.get('SELECT * FROM loan_payments WHERE loan_id = ? AND kind = \'scheduled\'', [loanId]);
  assert.equal(payment.principal_amount, 3200);
  assert.equal(db.get('SELECT next_payment_day FROM loans WHERE id = ?', [loanId]).next_payment_day, 70);
  const loanList = await call('/api/sandbox/loans', ADA);
  assert.equal(loanList.body.loans.find((loan) => loan.loanId === loanId).adjustments.length, 1);
});

test('large hardship changes need leadership and pauses preserve debt and interest history', async (t) => {
  const { db, call } = await fixture(t);
  const { applied } = await applyAndApprove(call, { principal: 100, key: 'hardship-major-loan', db });
  const loanId = applied.body.loanId;
  db.sqlite.exec("UPDATE simulation_clock SET last_completed_day = 5 WHERE season_id = 'season-1'");
  const extended = await call(`/api/sandbox/loans/${loanId}/adjustments`, ADA, {
    method: 'POST',
    body: { adjustmentType: 'extend_term', termDays: 360, reason: 'Need a longer recovery period', idempotencyKey: 'hardship-extend' }
  });
  assert.equal(extended.status, 201, JSON.stringify(extended.body));
  assert.equal(extended.body.status, 'pending');
  assert.equal(extended.body.automatic, false);
  const denied = await call(`/api/sandbox/loans/adjustments/${extended.body.adjustmentId}/review`, GRACE, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(denied.status, 403);
  const approved = await call(`/api/sandbox/loans/adjustments/${extended.body.adjustmentId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve', reviewNote: 'Approved recovery plan' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'approved');
  assert.equal(approved.body.loan.nextPaymentDay, 35);
  const paused = await call(`/api/sandbox/loans/${loanId}/adjustments`, ADA, {
    method: 'POST',
    body: { adjustmentType: 'pause', pauseDays: 7, reason: 'Temporary hardship', idempotencyKey: 'hardship-pause' }
  });
  assert.equal(paused.status, 201, JSON.stringify(paused.body));
  assert.equal(paused.body.status, 'approved');
  assert.equal(paused.body.loan.nextPaymentDay, 13);
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const beforePauseEnds = await processLoanDay({ db, seasonId: 'season-1', day: 12, occurredAt: '2026-12-20T00:00:00.000Z', policy });
  assert.equal(beforePauseEnds.posted, 0, JSON.stringify(beforePauseEnds));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ?', [loanId]).n, 0);
  const afterPause = await processLoanDay({ db, seasonId: 'season-1', day: 13, occurredAt: '2026-12-21T00:00:00.000Z', policy });
  assert.equal(afterPause.posted, 1, JSON.stringify(afterPause));
  const payment = db.get('SELECT * FROM loan_payments WHERE loan_id = ? AND kind = \'scheduled\'', [loanId]);
  assert.equal(payment.principal_amount, 833);
  assert.ok(payment.interest_amount >= 0);
  assert.equal(db.get('SELECT principal FROM loans WHERE id = ?', [loanId]).principal, 10000);
});

test('refinancing fails closed when accrued interest cannot be funded', async (t) => {
  const { db, call } = await fixture(t);
  const { applied } = await applyAndApprove(call, { principal: 1000, key: 'refi-insufficient-loan', db });
  const oldLoanId = applied.body.loanId;
  const nowUtc = '2026-12-19T07:00:00.000Z';
  await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  await moveCashToSavings(db, ADA, 99990, 'refi-insufficient-drain');
  const requested = await call(`/api/sandbox/loans/${oldLoanId}/refinance`, ADA, {
    method: 'POST', body: { rateType: 'fixed', termDays: 180, idempotencyKey: 'refi-insufficient-request' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  await fundRecurringMemberIncome(db, ADA, 25000, 'refi-insufficient-capacity');
  await moveCashToSavings(db, ADA, 50000, 'refi-insufficient-savings');
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const approved = await call(`/api/sandbox/loans/applications/${requested.body.loanId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 409, JSON.stringify(approved.body));
  assert.equal(approved.body.error, 'insufficient_funds');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [oldLoanId]).status, 'active');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [requested.body.loanId]).status, 'pending');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE kind = \'refinance\'').n, 0);
});
