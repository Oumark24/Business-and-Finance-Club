import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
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
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('cash-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('cash-m-grace', '${GRACE}', 'season-1', 'member', 'active'),
      ('cash-m-steward', '${STEWARD}', 'season-1', 'steward', 'active');
  `);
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

function balance(db, memberId) {
  const account = db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'member-cash'", [memberId]);
  if (!account) return 0;
  const row = db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  return row ? row.debit_total - row.credit_total : 0;
}

test('fractional deposits are inert until leadership approval and reconcile supply on replay', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 10000, 'cash-deposit-fund');
  const before = await getSupplyProjection(db, 'season-1');
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const requested = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'deposit', amount: 10.50, memo: 'Simulated deposit', idempotencyKey: 'deposit-1' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  assert.equal(requested.body.status, 'pending');
  assert.equal(requested.body.amount, 1050);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  const ownList = await call('/api/sandbox/finances/cash-requests', ADA);
  assert.equal(ownList.body.requests.length, 1);
  const otherList = await call('/api/sandbox/finances/cash-requests', GRACE);
  assert.deepEqual(otherList.body.requests, []);
  const denied = await call(`/api/sandbox/finances/cash-requests/${requested.body.requestId}/review`, ADA, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(denied.status, 403);
  const approved = await call(`/api/sandbox/finances/cash-requests/${requested.body.requestId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'approved');
  assert.equal(balance(db, ADA), 11050);
  const after = await getSupplyProjection(db, 'season-1');
  assert.equal(after.outstandingOrbs, before.outstandingOrbs + 1050);
  assert.equal(after.reconciled, true);
  assert.equal(db.get("SELECT amount FROM engine_events WHERE event_type = 'issuance' AND rule = 'member-cash-deposit'").amount, 1050);
  const replay = await call(`/api/sandbox/finances/cash-requests/${requested.body.requestId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount + 1);
  const requestReplay = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'deposit', amount: 10.50, memo: 'Simulated deposit', idempotencyKey: 'deposit-1' }
  });
  assert.equal(requestReplay.status, 200);
  assert.equal(requestReplay.body.duplicate, true);
});

test('withdrawals destroy recorded supply and insufficient cash fails without approval', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 10000, 'cash-withdrawal-fund');
  const before = await getSupplyProjection(db, 'season-1');
  const requested = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'withdrawal', amount: 2.25, memo: 'Simulated withdrawal', idempotencyKey: 'withdrawal-1' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  const approved = await call(`/api/sandbox/finances/cash-requests/${requested.body.requestId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(balance(db, ADA), 9775);
  const after = await getSupplyProjection(db, 'season-1');
  assert.equal(after.outstandingOrbs, before.outstandingOrbs - 225);
  assert.equal(after.reconciled, true);
  assert.equal(db.get("SELECT amount FROM engine_events WHERE event_type = 'destruction' AND rule = 'member-cash-withdrawal'").amount, 225);

  const tooLarge = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'withdrawal', amount: 999, memo: 'Cannot fund', idempotencyKey: 'withdrawal-too-large' }
  });
  assert.equal(tooLarge.status, 201);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const denied = await call(`/api/sandbox/finances/cash-requests/${tooLarge.body.requestId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(denied.status, 409, JSON.stringify(denied.body));
  assert.equal(denied.body.error, 'insufficient_cash');
  assert.equal(db.get('SELECT status FROM member_cash_requests WHERE id = ?', [tooLarge.body.requestId]).status, 'pending');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);

  const overLimit = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'deposit', amount: 1000.01, idempotencyKey: 'deposit-over-limit' }
  });
  assert.equal(overLimit.status, 409);
  assert.equal(overLimit.body.error, 'deposit_limit_exceeded');
});
