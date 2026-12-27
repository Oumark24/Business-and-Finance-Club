import assert from 'node:assert/strict';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { recordStewardAction } from '../src/sandbox/server/research-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
const T0 = '2026-12-19T00:00:00.000Z';

function apiRequest(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(`https://sandbox.local${path}`, { method, headers, body });
}

async function createStewardEnv(t) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0004_sandbox_research_stewardship.sql']
  });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-1', 'Test Season', 'active', 1000, '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada (test)', '${T0}'),
      ('${GRACE}', 'Grace (test)', '${T0}'),
      ('${STEWARD}', 'Line (test steward)', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('mship-ada', '${ADA}', 'season-1', 'member'),
      ('mship-grace', '${GRACE}', 'season-1', 'member'),
      ('mship-line', '${STEWARD}', 'season-1', 'steward');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('acc-treasury-cash', 'season-1', 'city', 'city-treasury', 'treasury-cash', 'Treasury Cash', 'asset', 'cash'),
      ('acc-member-cash-ada', 'season-1', 'member', '${ADA}', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('acc-member-cash-grace', 'season-1', 'member', '${GRACE}', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity', 'other');
  `);
  t.after(() => db.sqlite.close());
  for (const [member, account, amount, key] of [
    [ADA, 'acc-member-cash-ada', 500, 'fund-ada-steward'],
    [GRACE, 'acc-member-cash-grace', 300, 'fund-grace-steward']
  ]) {
    await postJournalEntry(db, {
      id: `entry:${key}`,
      seasonId: 'season-1',
      idempotencyKey: key,
      memo: `Fund ${member}`,
      occurredAt: T0,
      lines: [
        { accountId: account, debit: amount, credit: 0 },
        { accountId: 'acc-orb-control', debit: 0, credit: amount }
      ]
    });
  }
  const env = { SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1', DB: db };
  return { env, db };
}

test('steward aggregate excludes member-level balances', async (t) => {
  const { env } = await createStewardEnv(t);
  const response = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/overview', { headers: { 'x-sandbox-test-user': STEWARD } }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.aggregateOnly, true);
  assert.ok(Array.isArray(body.cashByOwnerType));
  const memberAggregate = body.cashByOwnerType.find((row) => row.ownerType === 'member');
  assert.equal(memberAggregate.netCash, 800, 'aggregate member cash only');

  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes(ADA), 'no member identifiers in steward payload');
  assert.ok(!serialized.includes(GRACE));
  assert.ok(!serialized.includes('acc-member-cash'), 'no member account rows in steward payload');
  assert.ok(!serialized.includes('journal_lines'), 'no journal details in steward payload');
});

test('sensitive actions stay disabled without an approved matrix', async (t) => {
  const { env, db } = await createStewardEnv(t);
  const entriesBefore = db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n;

  for (const action of ['season-reset', 'treasury-policy', 'member-balance-adjust']) {
    const response = await handleSandboxApi(
      apiRequest(`/api/sandbox/steward/${action}`, {
        method: 'POST',
        headers: { 'x-sandbox-test-user': STEWARD, 'content-type': 'application/json' },
        body: '{}'
      }),
      env,
      {}
    );
    assert.equal(response.status, 403, `${action} must stay disabled`);
    assert.deepEqual(await response.json(), { error: 'operation_disabled_pending_owner_approval' });
  }

  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, entriesBefore, 'no state mutated');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM approvals')[0].n, 0, 'no approval matrix is inferred');

  // Members cannot invoke steward actions either.
  const memberAttempt = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/season-reset', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: '{}'
    }),
    env,
    {}
  );
  assert.equal(memberAttempt.status, 403);
});

test('non-stewards cannot access steward endpoints', async (t) => {
  const { env } = await createStewardEnv(t);
  for (const path of ['/api/sandbox/steward/overview', '/api/sandbox/steward/audit']) {
    const response = await handleSandboxApi(
      apiRequest(path, { headers: { 'x-sandbox-test-user': ADA } }),
      env,
      {}
    );
    assert.equal(response.status, 403, `${path} requires the steward role`);
    assert.deepEqual(await response.json(), { error: 'forbidden' });
  }
});

test('steward audit endpoint returns audit actions without private finances', async (t) => {
  const { env, db } = await createStewardEnv(t);
  await recordStewardAction({
    db,
    seasonId: 'season-1',
    actorId: STEWARD,
    action: 'policy-viewed',
    detail: { aggregateOnly: true }
  });

  const response = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/audit', { headers: { 'x-sandbox-test-user': STEWARD } }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.actions.length, 1);
  assert.equal(body.actions[0].action, 'policy-viewed');
  const serialized = JSON.stringify(body);
  const detail = JSON.stringify(body.actions[0].detail);
  assert.ok(!serialized.includes('acc-member-cash'), 'audit payload discloses no member accounts');
  assert.ok(!serialized.includes(ADA) && !serialized.includes(GRACE), 'audit payload discloses no member identities');
  assert.deepEqual(body.actions[0].detail, { aggregateOnly: true });
  assert.ok(!detail.includes('500'), 'audit detail discloses no member balances');
});
