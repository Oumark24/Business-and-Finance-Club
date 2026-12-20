import assert from 'node:assert/strict';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { createEconomyPolicy } from '../src/sandbox/server/policy.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const migrations = [
  '0001_sandbox_core.sql',
  '0002_sandbox_economy.sql',
  '0003_sandbox_ventures.sql',
  '0004_sandbox_research_stewardship.sql',
  '0005_sandbox_identity.sql',
  '0008_sandbox_engine_reliability.sql'
];

async function context(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 0, nowUtc: T0 });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('test-steward-line', 'Steward', '${T0}'),
      ('test-member-ada', 'Member', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('mship-steward', 'test-steward-line', 'season-1', 'steward'),
      ('mship-member', 'test-member-ada', 'season-1', 'member');
  `);
  return { db };
}

test('authorized policy creation is immutable, idempotent, and read-only through steward API', async (t) => {
  const { db } = await context(t);
  const input = {
    db,
    seasonId: 'season-1',
    actor: { id: 'test-steward-line', seasonId: 'season-1' },
    config: { dayLengthHours: 12, paths: { earner: { wage: 20 } } },
    effectiveFromDay: 1,
    occurredAt: T0,
    idempotencyKey: 'policy-request-1'
  };
  const created = await createEconomyPolicy(input);
  assert.equal(created.status, 'posted');
  assert.equal(created.policy.version, 2);
  assert.equal(created.policy.effective_from_day, 1);
  const duplicate = await createEconomyPolicy(input);
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM policy_versions')[0].n, 2);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM steward_actions')[0].n, 1);
  assert.throws(() => db.sqlite.exec("UPDATE policy_versions SET version = 9 WHERE id = 'policy:season-1:2'"), /immutable/);
  await assert.rejects(
    createEconomyPolicy({ ...input, actor: { id: 'test-member-ada', seasonId: 'season-1' }, idempotencyKey: 'member-policy' }),
    (error) => error.status === 403
  );
  await assert.rejects(
    createEconomyPolicy({ ...input, effectiveFromDay: 0, idempotencyKey: 'past-policy' }),
    /after the last completed day/
  );

  const env = { SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1', DB: db };
  const stewardResponse = await handleSandboxApi(
    new Request('https://sandbox.local/api/sandbox/steward/policies', {
      headers: { 'x-sandbox-test-user': 'test-steward-line' }
    }),
    env,
    {}
  );
  assert.equal(stewardResponse.status, 200);
  const body = await stewardResponse.json();
  assert.equal(body.policies.length, 2);
  assert.equal(body.policies[1].config.dayLengthHours, 12);
  const memberResponse = await handleSandboxApi(
    new Request('https://sandbox.local/api/sandbox/steward/policies', {
      headers: { 'x-sandbox-test-user': 'test-member-ada' }
    }),
    env,
    {}
  );
  assert.equal(memberResponse.status, 403);
});
