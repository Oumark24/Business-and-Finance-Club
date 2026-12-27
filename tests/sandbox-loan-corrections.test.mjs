import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  applyForLoan,
  assessLoanRepayment,
  processLoanDay,
  requestRefinancing,
  reviewLoanApplication
} from '../src/sandbox/server/loan-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const SEASON = 'season-1';
const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T07:00:00.000Z';
const T2 = '2026-12-19T14:00:00.000Z';
const ADA = 'correction-member-ada';
const GRACE = 'correction-member-grace';
const STEWARD = 'correction-steward';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t, { resident = false, maxResidentLoan = 1000, wage = 100, baselineDemand = false } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db,
    seasonId: SEASON,
    openingSupply: 10000,
    // Loan fixtures need a real recurring income source; the borrowing-limit
    // and repayment-priority assertions still exercise their original rules.
    paths: { earner: { ...zeroPath, wage } },
    baselineDemandEnabled: baselineDemand,
    maxResidentLoan,
    nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'),
      ('${GRACE}', 'Grace', '${T0}'),
      ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('correction-ada-membership', '${ADA}', '${SEASON}', 'member', 'active'),
      ('correction-grace-membership', '${GRACE}', '${SEASON}', 'member', 'active'),
      ('correction-steward-membership', '${STEWARD}', '${SEASON}', 'steward', 'active');
    INSERT INTO member_paths (season_id, member_id, path) VALUES ('${SEASON}', '${ADA}', 'earner');
  `);
  if (resident) {
    db.sqlite.exec(`
      INSERT INTO residents (id, season_id, alias, population_tier, path, status, created_at)
      VALUES ('resident-one', '${SEASON}', 'Resident One', 'detailed', 'earner', 'active', '${T0}');
      INSERT INTO resident_assignments
        (id, season_id, resident_id, member_id, assignment_index, status, assigned_at)
      VALUES ('assignment-one', '${SEASON}', 'resident-one', '${ADA}', 1, 'active', '${T0}');
    `);
  }
  return {
    db,
    actor: { id: ADA, seasonId: SEASON },
    leader: { id: STEWARD, seasonId: SEASON }
  };
}

function applicationInput(overrides = {}) {
  return {
    borrowerType: 'resident', principal: 100, rateType: 'fixed', termDays: 90,
    ...overrides
  };
}

async function apply(db, actor, key, overrides = {}) {
  return applyForLoan({
    db, actor, seasonId: SEASON, input: applicationInput(overrides),
    idempotencyKey: key, occurredAt: T0
  });
}

async function review(db, leader, applicationId, occurredAt = T1) {
  return reviewLoanApplication({
    db, actor: leader, seasonId: SEASON, applicationId,
    decision: 'approve', occurredAt
  });
}

async function rejectsCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

function originationCount(db, loanId) {
  return db.get('SELECT COUNT(*) AS n FROM journal_entries WHERE idempotency_key = ?', [`loan-origination:${loanId}`]).n;
}

async function fundMember(db, memberId, amount, key, cashCode = 'member-cash') {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [SEASON]);
  const base = { seasonId: SEASON, ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, {
    ...base, code: cashCode,
    name: cashCode === 'resident-cash' ? 'Resident Cash' : 'Member Cash',
    category: 'asset', statementGroup: 'cash'
  });
  const capital = await ensureAccount(db, {
    ...base, code: 'contributed-capital', name: 'Contributed Capital',
    category: 'equity', statementGroup: 'contribution'
  });
  const allocation = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses',
    category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: SEASON, idempotencyKey: key,
    memo: `Fund ${memberId}`, occurredAt: T1,
    lines: [
      { accountId: cash.id, description: 'Cash allocation', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Capital allocation', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function recordReceivableIncome(db, memberId, amount, key) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [SEASON]);
  const base = { seasonId: SEASON, ownerType: 'member', ownerId: memberId };
  const receivable = await ensureAccount(db, {
    ...base, code: 'receivables', name: 'Receivables', category: 'asset', statementGroup: 'investment'
  });
  const income = await ensureAccount(db, {
    ...base, code: 'income', name: 'Member Income', category: 'revenue', statementGroup: 'revenue'
  });
  const cityExpense = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'city', ownerId: treasury.owner_id, code: 'operating-expenses',
    name: 'City Operating Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: SEASON, idempotencyKey: key,
    memo: 'One-time receivable income', occurredAt: T0,
    lines: [
      { accountId: receivable.id, description: 'Receivable income', debit: amount, credit: 0 },
      { accountId: income.id, description: 'Income earned', debit: 0, credit: amount },
      { accountId: cityExpense.id, description: 'City income funding', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury income payment', debit: 0, credit: amount }
    ]
  });
}

async function drainMemberCash(db, memberId, key, cashCode = 'member-cash') {
  const cash = await db.get(
    'SELECT * FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?',
    [SEASON, 'member', memberId, cashCode]
  );
  const totals = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [cash.id]);
  const amount = totals.debit_total - totals.credit_total;
  assert.ok(amount > 0, 'expected cash to drain');
  const living = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'member', ownerId: memberId, code: 'living-expenses',
    name: 'Living Expenses', category: 'expense', statementGroup: 'operating'
  });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [SEASON]);
  const income = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'city', ownerId: treasury.owner_id, code: 'income',
    name: 'City Income', category: 'revenue', statementGroup: 'revenue'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: SEASON, idempotencyKey: key,
    memo: 'Drain cash before scheduled payment', occurredAt: T1,
    lines: [
      { accountId: living.id, description: 'Essential expense', debit: amount, credit: 0 },
      { accountId: cash.id, description: 'Cash payment', debit: 0, credit: amount },
      { accountId: treasury.id, description: 'Treasury receipt', debit: amount, credit: 0 },
      { accountId: income.id, description: 'City income', debit: 0, credit: amount }
    ]
  });
}

test('approval fails closed after season closure, borrower suspension, and a non-pending transition', async (t) => {
  const { db, actor, leader } = await fixture(t);
  const application = await apply(db, actor, 'closure-loan');
  const loanId = application.loanId;

  db.sqlite.exec(`UPDATE seasons SET status = 'closed' WHERE id = '${SEASON}'`);
  await rejectsCode(review(db, leader, loanId), 'season_not_active');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [loanId]).status, 'pending');

  db.sqlite.exec(`
    UPDATE seasons SET status = 'active' WHERE id = '${SEASON}';
    UPDATE memberships SET status = 'suspended' WHERE member_id = '${ADA}' AND season_id = '${SEASON}';
  `);
  await rejectsCode(review(db, leader, loanId), 'forbidden');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [loanId]).status, 'pending');

  db.sqlite.exec(`
    UPDATE memberships SET status = 'active' WHERE member_id = '${ADA}' AND season_id = '${SEASON}';
    UPDATE loans SET status = 'repaid' WHERE id = '${loanId}';
  `);
  await rejectsCode(review(db, leader, loanId), 'application_not_pending');
  assert.equal(originationCount(db, loanId), 0);
  assert.equal(db.get('SELECT approved_by FROM loans WHERE id = ?', [loanId]).approved_by, null);
});

test('rejection records one audit event and cannot be approved afterward', async (t) => {
  const { db, actor, leader } = await fixture(t);
  const application = await apply(db, actor, 'rejection-loan');
  const rejected = await reviewLoanApplication({
    db, actor: leader, seasonId: SEASON, applicationId: application.loanId,
    decision: 'reject', reviewNote: 'Not eligible', occurredAt: T1
  });
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectionNote, 'Not eligible');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM loan_events WHERE loan_id = ? AND event_type = 'rejected'", [application.loanId]).n, 1);
  await rejectsCode(review(db, leader, application.loanId), 'application_already_rejected');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM loan_events WHERE loan_id = ? AND event_type = 'rejected'", [application.loanId]).n, 1);
});

test('concurrent approvals cannot exceed the borrower borrowing limit', async (t) => {
  const { db, actor, leader } = await fixture(t, { maxResidentLoan: 1000 });
  const first = await apply(db, actor, 'concurrent-loan-one', { principal: 600 });
  const second = await apply(db, actor, 'concurrent-loan-two', { principal: 600 });

  const results = await Promise.allSettled([
    review(db, leader, first.loanId),
    review(db, leader, second.loanId)
  ]);
  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  const rejected = results.filter((result) => result.status === 'rejected');
  assert.equal(fulfilled.length, 1, JSON.stringify(results.map((result) => result.status === 'rejected' ? result.reason.message : result.value)));
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'borrowing_limit_exceeded');

  const rows = await db.all('SELECT * FROM loans WHERE id IN (?, ?) ORDER BY id', [first.loanId, second.loanId]);
  assert.equal(rows.filter((row) => row.status === 'active').length, 1);
  assert.equal(rows.filter((row) => row.status === 'pending').length, 1);
  assert.equal(rows.find((row) => row.status === 'pending').approved_by, null);
  assert.equal(originationCount(db, first.loanId) + originationCount(db, second.loanId), 1);
});

test('overdue retry posts the immutable stored amounts after the variable rate changes', async (t) => {
  const { db, actor, leader } = await fixture(t);
  const application = await apply(db, actor, 'changed-rate-loan', { principal: 100, rateType: 'variable' });
  const loanId = application.loanId;
  await review(db, leader, loanId);
  await drainMemberCash(db, ADA, 'changed-rate-drain');
  db.sqlite.exec(`UPDATE loans SET next_payment_day = 1 WHERE id = '${loanId}'`);

  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', [SEASON]);
  const missed = await processLoanDay({ db, seasonId: SEASON, day: 1, occurredAt: T1, policy });
  assert.equal(missed.overdue, 1, JSON.stringify(missed));
  const overdue = await db.get("SELECT * FROM loan_payments WHERE loan_id = ? AND status = 'overdue'", [loanId]);
  assert.ok(overdue);
  assert.equal(overdue.interest_amount, 1);

  await fundMember(db, ADA, 10000, 'changed-rate-retry-fund');
  const changedPolicy = {
    ...policy,
    config_json: JSON.stringify({ ...JSON.parse(policy.config_json), loanAprBps: 2500 })
  };
  const retry = await processLoanDay({ db, seasonId: SEASON, day: 1, occurredAt: T2, policy: changedPolicy });
  assert.equal(retry.posted, 1, JSON.stringify(retry));
  assert.deepEqual(retry.errors, []);

  const posted = await db.get('SELECT * FROM loan_payments WHERE loan_id = ? AND idempotency_key = ?', [loanId, overdue.idempotency_key]);
  assert.equal(posted.status, 'posted');
  assert.equal(posted.amount, overdue.amount);
  assert.equal(posted.principal_amount, overdue.principal_amount);
  assert.equal(posted.interest_amount, overdue.interest_amount);
  assert.equal(posted.amount, posted.principal_amount + posted.interest_amount);

  const replay = await processLoanDay({ db, seasonId: SEASON, day: 1, occurredAt: T2, policy: changedPolicy });
  assert.equal(replay.posted, 0);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ?', [loanId]).n, 1);
});

test('resident binding and original requester survive reassignment while approval revalidates the assignment', async (t) => {
  const { db, actor, leader } = await fixture(t, { resident: true });
  const first = await apply(db, actor, 'resident-binding-one', { principal: 50 });
  const second = await apply(db, actor, 'resident-binding-two', { principal: 50 });
  assert.equal(first.subjectResidentId, 'resident-one');
  assert.equal(db.get('SELECT resident_id FROM loans WHERE id = ?', [first.loanId]).resident_id, 'resident-one');
  assert.equal(db.get("SELECT actor_id FROM loan_events WHERE loan_id = ? AND event_type = 'application_requested'", [first.loanId]).actor_id, ADA);
  await review(db, leader, first.loanId);

  db.sqlite.exec(`
    UPDATE resident_assignments SET status = 'completed', ended_at = '${T1}'
    WHERE id = 'assignment-one';
    INSERT INTO residents (id, season_id, alias, population_tier, path, status, created_at)
    VALUES ('resident-two', '${SEASON}', 'Resident Two', 'detailed', 'earner', 'active', '${T1}');
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, assignment_index, status, assigned_at)
    VALUES ('assignment-two', '${SEASON}', 'resident-two', '${ADA}', 2, 'active', '${T2}');
  `);

  const oldLoan = await db.get('SELECT * FROM loans WHERE id = ?', [first.loanId]);
  assert.equal(oldLoan.borrower_id, 'resident-one');
  assert.equal(oldLoan.resident_id, 'resident-one');
  assert.equal(oldLoan.status, 'active');
  await rejectsCode(review(db, leader, second.loanId, T2), 'forbidden');
  const pending = await db.get('SELECT * FROM loans WHERE id = ?', [second.loanId]);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.resident_id, 'resident-one');
  assert.equal(pending.approved_by, null);
  assert.equal(originationCount(db, second.loanId), 0);
  assert.equal(db.get("SELECT actor_id FROM loan_events WHERE loan_id = ? AND event_type = 'application_requested'", [second.loanId]).actor_id, ADA);
});

test('resident refinancing carries the immutable resident and requester bindings', async (t) => {
  const { db, actor, leader } = await fixture(t, { resident: true });
  const application = await apply(db, actor, 'resident-refi-original', { principal: 50 });
  await review(db, leader, application.loanId);
  db.sqlite.exec(`UPDATE simulation_clock SET last_completed_day = 1 WHERE season_id = '${SEASON}'`);
  const refinance = await requestRefinancing({
    db, actor, seasonId: SEASON, loanId: application.loanId,
    input: { rateType: 'fixed', termDays: 180 }, idempotencyKey: 'resident-refi-request', occurredAt: T1
  });
  assert.equal(refinance.subjectResidentId, 'resident-one');
  assert.equal(db.get('SELECT resident_id FROM loans WHERE id = ?', [refinance.loanId]).resident_id, 'resident-one');
  assert.equal(db.get("SELECT actor_id FROM loan_events WHERE loan_id = ? AND event_type = 'refinance_requested'", [refinance.loanId]).actor_id, ADA);

  const approved = await review(db, leader, refinance.loanId);
  assert.equal(approved.status, 'active');
  assert.equal(approved.oldLoan.status, 'refinanced');
  assert.equal(approved.subjectResidentId, 'resident-one');
  assert.equal(db.get('SELECT resident_id FROM loans WHERE id = ?', [refinance.loanId]).resident_id, 'resident-one');
});

test('approval rechecks venture closure and current ownership', async (t) => {
  const { db, actor, leader } = await fixture(t);
  db.sqlite.exec(`
    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
    VALUES ('venture-one', '${SEASON}', 'Loan Venture', 'professional-services', 'queens',
            'Advisory', 20, 0, 0, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('venture-one', '${ADA}', 100);
  `);
  const application = await apply(db, actor, 'venture-eligibility-loan', {
    borrowerType: 'business', ventureId: 'venture-one', principal: 100
  });
  const loanId = application.loanId;

  db.sqlite.exec(`UPDATE ventures SET status = 'closed' WHERE id = 'venture-one'`);
  await rejectsCode(review(db, leader, loanId), 'venture_not_active');
  db.sqlite.exec(`
    UPDATE ventures SET status = 'active' WHERE id = 'venture-one';
    DELETE FROM venture_owners WHERE venture_id = 'venture-one';
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('venture-one', '${GRACE}', 100);
  `);
  await rejectsCode(review(db, leader, loanId), 'forbidden');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [loanId]).status, 'pending');
  assert.equal(originationCount(db, loanId), 0);
});

test('approval rejects a borrower without repayment capacity', async (t) => {
  const { db, actor, leader } = await fixture(t, { wage: 0 });
  const application = await apply(db, actor, 'unaffordable-resident-loan');
  assert.equal(application.repaymentEligible, false);
  assert.equal(application.repaymentAssessment.monthlyIncome, 0);
  await rejectsCode(review(db, leader, application.loanId), 'repayment_unaffordable');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [application.loanId]).status, 'pending');
  assert.equal(originationCount(db, application.loanId), 0);
});

test('approval revalidates current income instead of trusting the application snapshot', async (t) => {
  const { db, actor, leader } = await fixture(t);
  const application = await apply(db, actor, 'revalidated-income-loan');
  assert.equal(application.repaymentEligible, true);
  db.sqlite.exec(`UPDATE member_paths SET path = 'operator' WHERE season_id = '${SEASON}' AND member_id = '${ADA}'`);
  await rejectsCode(review(db, leader, application.loanId), 'repayment_unaffordable');
  assert.equal(db.get('SELECT status FROM loans WHERE id = ?', [application.loanId]).status, 'pending');
  db.sqlite.exec(`UPDATE member_paths SET path = 'earner' WHERE season_id = '${SEASON}' AND member_id = '${ADA}'`);
  const approved = await review(db, leader, application.loanId);
  assert.equal(approved.status, 'active');
});

test('business borrowing limit alone does not establish repayment ability', async (t) => {
  const { db, actor, leader } = await fixture(t, { baselineDemand: false });
  db.sqlite.exec(`
    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
    VALUES ('venture-one', '${SEASON}', 'Loan Venture', 'professional-services', 'queens',
            'Advisory', 2000, 0, 0, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('venture-one', '${ADA}', 100);
  `);
  const application = await apply(db, actor, 'unaffordable-business-loan', {
    borrowerType: 'business', ventureId: 'venture-one', principal: 100
  });
  assert.equal(application.repaymentEligible, false);
  await rejectsCode(review(db, leader, application.loanId), 'repayment_unaffordable');
  assert.equal(originationCount(db, application.loanId), 0);
});

test('affordability rejects unsafe aggregate math instead of rounding it', async (t) => {
  const { db } = await fixture(t);
  const row = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', [SEASON]);
  const policy = { ...row, config: JSON.parse(row.config_json) };
  await assert.rejects(
    assessLoanRepayment({
      db, seasonId: SEASON, borrowerType: 'resident', borrowerId: ADA,
      principal: Number.MAX_SAFE_INTEGER, rateAprBps: 500, termDays: 90, policy
    }),
    /safe integer range/
  );
});

test('a one-time income receipt does not establish recurring repayment ability', async (t) => {
  const { db, actor, leader } = await fixture(t, { wage: 0 });
  await recordReceivableIncome(db, ADA, 1000000, 'one-time-income');
  const application = await apply(db, actor, 'one-time-income-loan');
  assert.equal(application.repaymentAssessment.observedIncomeDays, 1);
  assert.equal(application.repaymentAssessment.monthlyIncome, 0);
  assert.equal(application.repaymentEligible, false);
  await rejectsCode(review(db, leader, application.loanId), 'repayment_unaffordable');
  assert.equal(originationCount(db, application.loanId), 0);
});

test('applications persist and revalidate a custom payment interval', async (t) => {
  const { db, actor, leader } = await fixture(t, { wage: 100 });
  const application = await apply(db, actor, 'custom-interval-loan', {
    principal: 100, termDays: 90, paymentIntervalDays: 90
  });
  assert.equal(application.paymentIntervalDays, 90);
  assert.equal(application.repaymentAssessment.newScheduledPayment > 0, true);
  const approved = await review(db, leader, application.loanId);
  assert.equal(approved.status, 'active');
  assert.equal(approved.paymentIntervalDays, 90);
  assert.equal(db.get('SELECT next_payment_day FROM loans WHERE id = ?', [application.loanId]).next_payment_day, 90);
});
