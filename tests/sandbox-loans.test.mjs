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

async function fixture(t, { livingCost = 0, monetaryPolicy = {} } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 1000,
    paths: { earner: { ...zeroPath, livingCost } }, baselineDemandEnabled: false,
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

async function applyAndApprove(call, { principal = 100, key = 'loan-1' } = {}) {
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
}

test('resident loan origination, additional payment, early payoff, and supply records reconcile', async (t) => {
  const { db, call } = await fixture(t);
  const { applied, approved } = await applyAndApprove(call);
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
  const { db, call } = await fixture(t, { livingCost: 90 });
  const { applied } = await applyAndApprove(call, { key: 'loan-priority' });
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
  await db.batch([{
    sql: `INSERT INTO engine_snapshots
            (id, season_id, day, outstanding_orbs, total_cash, issued_orbs, destroyed_orbs, policy_version_id, created_at)
          VALUES ('snapshot-baseline', 'season-1', 1, 50000, 50000, 0, 0, ?, ?)`,
    params: [policy.id, T0]
  }]);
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
