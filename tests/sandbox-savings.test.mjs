import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { processSavingsInterestDay } from '../src/sandbox/server/savings-service.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 1000,
    paths: { earner: zeroPath }, baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('savings-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('savings-m-grace', '${GRACE}', 'season-1', 'member', 'active');
  `);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  async function call(path, user = ADA, { method = 'GET', body } = {}) {
    const response = await handleSandboxApi(new Request(`https://sandbox.local${path}`, {
      method,
      headers: { 'x-sandbox-test-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, {});
    return { status: response.status, body: await response.json() };
  }
  return { db, call };
}

async function fundMember(db, memberId, amount, key) {
  const base = { seasonId: 'season-1', ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, { ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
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

function balance(db, memberId, code) {
  const account = db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = ?", [memberId, code]);
  if (!account) return 0;
  const row = db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  return row ? row.debit_total - row.credit_total : 0;
}

test('savings transfers and goal earmarks preserve total value and protect goal funds', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 10000, 'savings-fund');
  const moved = await call('/api/sandbox/finances/savings/transfer', ADA, {
    method: 'POST', body: { direction: 'wallet_to_savings', amount: 40, idempotencyKey: 'save-move-1' }
  });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  assert.equal(balance(db, ADA, 'member-cash'), 6000);
  assert.equal(balance(db, ADA, 'savings-cash'), 4000);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const goal = await call('/api/sandbox/finances/savings/goals', ADA, {
    method: 'POST', body: { name: 'Laptop', targetAmount: 100, monthlyContribution: 10, idempotencyKey: 'goal-1' }
  });
  assert.equal(goal.status, 201, JSON.stringify(goal.body));
  assert.equal(goal.body.targetAmount, 10000);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  const contributed = await call(`/api/sandbox/finances/savings/goals/${goal.body.goalId}/contributions`, ADA, {
    method: 'POST', body: { amount: 30.50, idempotencyKey: 'goal-contribution-1' }
  });
  assert.equal(contributed.status, 201, JSON.stringify(contributed.body));
  assert.equal(contributed.body.amount, 3050);
  assert.equal(balance(db, ADA, 'savings-cash'), 950);
  assert.equal(balance(db, ADA, `goal-${goal.body.goalId}`), 3050);
  const replay = await call(`/api/sandbox/finances/savings/goals/${goal.body.goalId}/contributions`, ADA, {
    method: 'POST', body: { amount: 30.50, idempotencyKey: 'goal-contribution-1' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  const tooMuch = await call(`/api/sandbox/finances/savings/goals/${goal.body.goalId}/contributions`, ADA, {
    method: 'POST', body: { amount: 100, idempotencyKey: 'goal-contribution-too-much' }
  });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.error, 'goal_target_exceeded');
  const goalAccount = db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = ?", [ADA, `goal-${goal.body.goalId}`]);
  const protectedTransfer = await call('/api/sandbox/finances/transfers', ADA, {
    method: 'POST', body: { fromAccountId: goalAccount.id, toAccountId: db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'member-cash'", [ADA]).id, amount: 1, idempotencyKey: 'goal-protected-transfer' }
  });
  assert.equal(protectedTransfer.status, 409, JSON.stringify(protectedTransfer.body));
  assert.equal(protectedTransfer.body.error, 'goal_funds_protected');
  const back = await call('/api/sandbox/finances/savings/transfer', ADA, {
    method: 'POST', body: { direction: 'savings_to_wallet', amount: 5, idempotencyKey: 'save-move-2' }
  });
  assert.equal(back.status, 201, JSON.stringify(back.body));
  const savings = await call('/api/sandbox/finances/savings', ADA);
  assert.equal(savings.body.savingsBalance, 450);
  assert.equal(savings.body.totalSaved, 3500);
  assert.equal(savings.body.goals[0].savedAmount, 3050);
  assert.equal(savings.body.goals[0].plan.remainingCents, 6950);
});

test('monthly savings interest is exact, audited, and idempotent', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 10000, 'interest-fund');
  const moved = await call('/api/sandbox/finances/savings/transfer', ADA, {
    method: 'POST', body: { direction: 'wallet_to_savings', amount: 100, idempotencyKey: 'interest-move' }
  });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  const before = await getSupplyProjection(db, 'season-1');
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const first = await processSavingsInterestDay({ db, seasonId: 'season-1', day: 30, occurredAt: '2027-01-01T00:00:00.000Z', policy });
  assert.equal(first.posted, 1, JSON.stringify(first));
  // 100.00 Orbs at 2% APR for one month rounds to 0.17 Orbs = 17 minor units.
  assert.equal(balance(db, ADA, 'savings-cash'), 10017);
  const after = await getSupplyProjection(db, 'season-1');
  assert.equal(after.outstandingOrbs, before.outstandingOrbs + 17);
  assert.equal(after.reconciled, true);
  assert.equal(db.get("SELECT amount FROM engine_events WHERE rule = 'savings-interest'").amount, 17);
  assert.equal(db.get('SELECT last_interest_day FROM member_savings WHERE season_id = ? AND member_id = ?', ['season-1', ADA]).last_interest_day, 30);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const replay = await processSavingsInterestDay({ db, seasonId: 'season-1', day: 30, occurredAt: '2027-01-01T00:00:00.000Z', policy });
  assert.equal(replay.posted, 0, JSON.stringify(replay));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  const savings = await call('/api/sandbox/finances/savings', ADA);
  assert.equal(savings.body.lastInterestDay, 30);
  assert.equal(savings.body.nextInterestDay, 60);
});

test('savings interest catch-up processes every missed monthly boundary once', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 10000, 'catch-up-fund');
  const moved = await call('/api/sandbox/finances/savings/transfer', ADA, {
    method: 'POST', body: { direction: 'wallet_to_savings', amount: 100, idempotencyKey: 'catch-up-move' }
  });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const caughtUp = await processSavingsInterestDay({ db, seasonId: 'season-1', day: 60, occurredAt: '2027-02-01T00:00:00.000Z', policy });
  assert.equal(caughtUp.posted, 2, JSON.stringify(caughtUp));
  assert.equal(db.get('SELECT last_interest_day FROM member_savings WHERE season_id = ? AND member_id = ?', ['season-1', ADA]).last_interest_day, 60);
  const events = db.all("SELECT day FROM engine_events WHERE rule = 'savings-interest' ORDER BY day", []);
  assert.deepEqual(events.map((event) => event.day), [30, 60]);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const replay = await processSavingsInterestDay({ db, seasonId: 'season-1', day: 60, occurredAt: '2027-02-01T00:00:00.000Z', policy });
  assert.equal(replay.posted, 0, JSON.stringify(replay));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
});
