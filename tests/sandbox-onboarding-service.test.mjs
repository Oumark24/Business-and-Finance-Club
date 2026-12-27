import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import {
  completeAliasPath,
  completeDayReview,
  completeStartingAllocation,
  getOnboarding
} from '../src/sandbox/server/onboarding-service.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';
import { callApi, createAuthContext, loginAs } from './sandbox-auth-test-helpers.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ACTOR = { id: 'member-1', alias: 'Old alias', role: 'member', seasonId: 'season-1' };

async function fixture(t, { openingSupply = 1000 } = {}) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0002_sandbox_economy.sql', '0008_sandbox_engine_reliability.sql', '0010_sandbox_onboarding.sql']
  });
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply, nowUtc: T0 });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES ('member-1', 'Old alias', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES ('m-1', 'member-1', 'season-1', 'member');
  `);
  t.after(() => db.sqlite.close());
  return { db, env: { SANDBOX_SEASON_ID: 'season-1', DB: db } };
}

function cash(db) {
  const row = db.all("SELECT debit_total, credit_total FROM balance_cache WHERE account_id = (SELECT id FROM accounts WHERE owner_id = 'member-1' AND code = 'member-cash')")[0];
  return row ? row.debit_total - row.credit_total : 0;
}

test('onboarding persists all stages and records a balanced Treasury allocation', async (t) => {
  const { db, env } = await fixture(t);
  const initial = await getOnboarding({ db, env, actor: ACTOR });
  assert.deepEqual(initial.completedStages, []);

  const selected = await completeAliasPath({ db, env, actor: ACTOR, alias: 'Ada', path: 'earner', occurredAt: T0 });
  assert.deepEqual(selected.completedStages, ['alias-path']);
  assert.equal(selected.preview.startingCash, 500);
  assert.equal(selected.preview.expectedIncome, 100);
  assert.equal(selected.preview.expectedCosts, 70);

  const allocated = await completeStartingAllocation({ db, env, actor: ACTOR, occurredAt: T0 });
  assert.deepEqual(allocated.completedStages, ['alias-path', 'starting-allocation']);
  assert.equal(cash(db), 500);
  assert.ok(allocated.startingAllocationEntryId);
  const entry = db.all('SELECT * FROM journal_entries WHERE id = ?', [allocated.startingAllocationEntryId])[0];
  const lines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [entry.id]);
  assert.equal(lines.reduce((sum, line) => sum + line.debit, 0), lines.reduce((sum, line) => sum + line.credit, 0));
  assert.equal((await getSupplyProjection(db, 'season-1')).outstandingOrbs, 1000, 'allocation is a transfer, not new issuance');

  await assert.rejects(() => completeAliasPath({ db, env, actor: ACTOR, alias: 'Other', path: 'investor' }), /locked/);
  const reviewed = await completeDayReview({ db, env, actor: ACTOR, occurredAt: T0 });
  assert.deepEqual(reviewed.completedStages, ['alias-path', 'starting-allocation', 'day-review']);
  assert.equal(reviewed.dayReview.availableCash, 500);
  assert.equal(reviewed.dayReview.statements.balanceSheet.reconciles, true);
  const savedSnapshot = db.all('SELECT day_review_snapshot_json FROM onboarding_progress')[0].day_review_snapshot_json;
  const repeated = await completeDayReview({ db, env, actor: ACTOR, occurredAt: '2026-12-20T00:00:00.000Z' });
  assert.equal(repeated.dayReview.capturedAt, T0);
  assert.equal(db.all('SELECT day_review_snapshot_json FROM onboarding_progress')[0].day_review_snapshot_json, savedSnapshot);
  assert.throws(() => db.sqlite.exec("UPDATE onboarding_progress SET alias = 'Changed'"), /immutable/);
});

test('onboarding API routes work with a real session cookie', async (t) => {
  const { db, env } = await createAuthContext(t);
  db.sqlite.exec(loadMigration('0008_sandbox_engine_reliability.sql'));
  db.sqlite.exec(loadMigration('0010_sandbox_onboarding.sql'));
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 1000, nowUtc: T0 });
  const cookie = await loginAs(env, 'alice', 'AlicePassword123!');

  const selected = await callApi(env, '/api/sandbox/onboarding/alias-path', {
    method: 'POST', cookie, body: { alias: 'Alice Club', path: 'earner' }
  });
  assert.equal(selected.status, 200);
  assert.deepEqual(selected.body.completedStages, ['alias-path']);
  const allocated = await callApi(env, '/api/sandbox/onboarding/starting-allocation', { method: 'POST', cookie, body: {} });
  assert.equal(allocated.status, 200);
  assert.deepEqual(allocated.body.completedStages, ['alias-path', 'starting-allocation']);
  const reviewed = await callApi(env, '/api/sandbox/onboarding/day-review', { method: 'POST', cookie, body: {} });
  assert.equal(reviewed.status, 200);
  assert.deepEqual(reviewed.body.completedStages, ['alias-path', 'starting-allocation', 'day-review']);
  const current = await callApi(env, '/api/sandbox/onboarding', { cookie });
  assert.equal(current.status, 200);
  assert.equal(current.body.dayReview.availableCash, 500);
});

test('ambiguous historical cash flow is visible without locking day review', async (t) => {
  const { db, env } = await fixture(t);
  await completeAliasPath({ db, env, actor: ACTOR, alias: 'Ada', path: 'earner', occurredAt: T0 });
  await completeStartingAllocation({ db, env, actor: ACTOR, occurredAt: T0 });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES ('member-2', 'Other', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES ('m-2', 'member-2', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('acc-member-1-second-cash', 'season-1', 'member', 'member-1', 'second-cash', 'Second Cash', 'asset', 'cash'),
      ('acc-member-2-cash', 'season-1', 'member', 'member-2', 'member-cash', 'Other Cash', 'asset', 'cash');
  `);
  const memberCash = db.get("SELECT id FROM accounts WHERE owner_id = 'member-1' AND code = 'member-cash'").id;
  await postJournalEntry(db, {
    id: 'entry-ambiguous-transfer',
    seasonId: 'season-1',
    idempotencyKey: 'ambiguous-transfer',
    memo: 'Transfer between members',
    occurredAt: T0,
    lines: [
      { accountId: memberCash, description: 'Transfer out', debit: 0, credit: 10 },
      { accountId: 'acc-member-2-cash', description: 'Transfer in', debit: 10, credit: 0 }
    ]
  });
  const reviewed = await completeDayReview({ db, env, actor: ACTOR, occurredAt: T0 });
  assert.ok(reviewed.completedStages.includes('day-review'));
  assert.equal(reviewed.dayReview.statementError.code, 'ambiguous_cash_flow_entry');
  assert.equal(reviewed.dayReview.statements, null);
});

test('protected API routes require completed onboarding once the schema exists', async (t) => {
  const { db, env } = await createAuthContext(t);
  db.sqlite.exec(loadMigration('0008_sandbox_engine_reliability.sql'));
  db.sqlite.exec(loadMigration('0010_sandbox_onboarding.sql'));
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 1000, nowUtc: T0 });
  const cookie = await loginAs(env, 'alice', 'AlicePassword123!');

  const locked = await callApi(env, '/api/sandbox/finances?owner=member-alice', { cookie });
  assert.equal(locked.status, 403);
  assert.deepEqual(locked.body, { error: 'onboarding_incomplete' });

  const onboarding = await callApi(env, '/api/sandbox/onboarding', { cookie });
  assert.equal(onboarding.status, 200, 'onboarding stages must remain reachable');

  db.sqlite.prepare(`
    INSERT INTO onboarding_progress
      (season_id, member_id, alias, path, alias_path_completed_at,
       starting_allocation_completed_at, day_review_completed_at, updated_at)
    VALUES ('season-1', 'member-alice', 'Alice', 'earner', ?, ?, ?, ?)
  `).run(T0, T0, T0, T0);
  const unlocked = await callApi(env, '/api/sandbox/finances?owner=member-alice', { cookie });
  assert.equal(unlocked.status, 200);
});

test('onboarding fails closed when Treasury cannot fund the configured allocation', async (t) => {
  const { db, env } = await fixture(t, { openingSupply: 0 });
  await completeAliasPath({ db, env, actor: ACTOR, alias: 'Ada', path: 'earner', occurredAt: T0 });
  await assert.rejects(() => completeStartingAllocation({ db, env, actor: ACTOR, occurredAt: T0 }), /insufficient_treasury_funds/);
  const progress = db.all('SELECT * FROM onboarding_progress')[0];
  assert.equal(progress.starting_allocation_completed_at, null);
  assert.equal(db.all("SELECT COUNT(*) AS n FROM journal_entries WHERE idempotency_key LIKE 'onboarding-start:%'")[0].n, 0);
});

test('failed full-schema allocation does not provision resident or household identities', async (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 0, baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES ('member-1', 'Old alias', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status, school_id)
      VALUES ('m-1', 'member-1', 'season-1', 'member', 'active', 'school:season-1');
  `);
  const env = { SANDBOX_SEASON_ID: 'season-1', DB: db };
  await completeAliasPath({ db, env, actor: ACTOR, alias: 'Ada', path: 'earner', occurredAt: T0 });
  await assert.rejects(() => completeStartingAllocation({ db, env, actor: ACTOR, occurredAt: T0 }), /insufficient_treasury_funds/);
  for (const table of ['residents', 'resident_assignments', 'background_households']) {
    assert.equal((await db.get(`SELECT COUNT(*) AS n FROM ${table}`)).n, 0, `${table} must remain untouched`);
  }
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM accounts WHERE owner_type = 'member'")).n, 0);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM journal_entries WHERE idempotency_key LIKE 'onboarding-start:%'")).n, 0);
  const progress = await db.get('SELECT * FROM onboarding_progress');
  assert.equal(progress.starting_allocation_completed_at, null);
});
