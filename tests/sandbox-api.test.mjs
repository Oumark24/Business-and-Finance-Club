import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { canReadOwner, canAccessStewardRoom } from '../src/sandbox/server/authorization.js';
import { resolveActor } from '../src/sandbox/server/identity.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';

function seedApiDb(db) {
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-1', 'Test Season', 'active', 1000, '2026-12-19T00:00:00.000Z');
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada (test)', '2026-12-19T00:00:00.000Z'),
      ('${GRACE}', 'Grace (test)', '2026-12-19T00:00:00.000Z'),
      ('${STEWARD}', 'Line (test steward)', '2026-12-19T00:00:00.000Z');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('mship-ada', '${ADA}', 'season-1', 'member'),
      ('mship-grace', '${GRACE}', 'season-1', 'member'),
      ('mship-line', '${STEWARD}', 'season-1', 'steward');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category) VALUES
      ('acc-treasury-cash', 'season-1', 'city', 'city-treasury', 'treasury-cash', 'Treasury Cash', 'asset'),
      ('acc-member-cash-ada', 'season-1', 'member', '${ADA}', 'member-cash', 'Member Cash', 'asset'),
      ('acc-member-cash-grace', 'season-1', 'member', '${GRACE}', 'member-cash', 'Member Cash', 'asset'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity');
  `);
  return db;
}

async function seedBalances(db) {
  await postJournalEntry(db, {
    id: 'entry-ada-500',
    seasonId: 'season-1',
    idempotencyKey: 'issuance-ada-500',
    memo: 'Ada opening issuance',
    occurredAt: '2026-12-19T00:00:00.000Z',
    lines: [
      { accountId: 'acc-member-cash-ada', debit: 500, credit: 0 },
      { accountId: 'acc-orb-control', debit: 0, credit: 500 }
    ]
  });
  await postJournalEntry(db, {
    id: 'entry-grace-300',
    seasonId: 'season-1',
    idempotencyKey: 'issuance-grace-300',
    memo: 'Grace opening issuance',
    occurredAt: '2026-12-19T00:00:00.000Z',
    lines: [
      { accountId: 'acc-member-cash-grace', debit: 300, credit: 0 },
      { accountId: 'acc-orb-control', debit: 0, credit: 300 }
    ]
  });
}

function createEnv(t, { runtime = 'test' } = {}) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0009_sandbox_financial_integrity.sql', '0012_sandbox_ledger_corrections.sql', '0013_sandbox_ownership_consent.sql', '0018_sandbox_venture_applications.sql']
  });
  seedApiDb(db);
  t.after(() => db.sqlite.close());
  return { env: { SANDBOX_RUNTIME: runtime, SANDBOX_SEASON_ID: 'season-1', DB: db }, db };
}

function apiRequest(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(`https://sandbox.local${path}`, { method, headers, body });
}

async function seedIfNeeded(env) {
  const count = env.DB.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n;
  if (count === 0) await seedBalances(env.DB);
}

test('production rejects missing or client-forged identity', async (t) => {
  const { env } = createEnv(t, { runtime: 'production' });
  await seedIfNeeded(env);

  const missing = await handleSandboxApi(apiRequest('/api/sandbox/finances?owner=test-member-ada'), env, {});
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { error: 'authentication_required' });

  const forged = await handleSandboxApi(
    apiRequest('/api/sandbox/finances?owner=test-member-ada', {
      headers: { 'x-sandbox-test-user': ADA }
    }),
    env,
    {}
  );
  assert.equal(forged.status, 401);
  const body = await forged.json();
  assert.deepEqual(body, { error: 'authentication_required' });
  assert.ok(!JSON.stringify(body).includes('500'), 'unauthorized read must disclose no balances');
});

test('a forged x-user-id header cannot produce an authenticated actor', async (t) => {
  const { env: prodEnv } = createEnv(t, { runtime: 'production' });
  const actor = await resolveActor(
    apiRequest('/api/sandbox/me', { headers: { 'x-user-id': ADA } }),
    prodEnv
  );
  assert.equal(actor, null);

  const { env: testEnv } = createEnv(t, { runtime: 'test' });
  // Even in the local runtime, only the explicit synthetic test header counts;
  // a generic identity header is ignored.
  const testActor = await resolveActor(
    apiRequest('/api/sandbox/me', { headers: { 'x-user-id': ADA } }),
    testEnv
  );
  assert.equal(testActor, null);
});

test('local synthetic member can read only matching member finances', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const own = await handleSandboxApi(
    apiRequest(`/api/sandbox/finances?owner=${ADA}`, { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(own.status, 200);
  const ownBody = await own.json();
  assert.equal(ownBody.ownerId, ADA);
  assert.equal(ownBody.availableCash, 500);

  const other = await handleSandboxApi(
    apiRequest(`/api/sandbox/finances?owner=${GRACE}`, { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(other.status, 403);
  const otherBody = await other.json();
  assert.deepEqual(otherBody, { error: 'forbidden' });
  const serialized = JSON.stringify(otherBody);
  assert.ok(!serialized.includes('300'), 'cross-member read must disclose no balances');
  assert.ok(!serialized.includes('journal'), 'cross-member read must disclose no journal details');
});

test('member ledger endpoint returns only the matching member journal lines', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const own = await handleSandboxApi(
    apiRequest(`/api/sandbox/finances/ledger?owner=${ADA}`, { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(own.status, 200);
  const ownBody = await own.json();
  assert.equal(ownBody.ownerId, ADA);
  assert.ok(ownBody.lines.length > 0);
  const serialized = JSON.stringify(ownBody);
  assert.ok(!serialized.includes(GRACE), 'ledger discloses no other member identifiers');
  assert.ok(!serialized.includes('acc-member-cash-grace'));

  const other = await handleSandboxApi(
    apiRequest(`/api/sandbox/finances/ledger?owner=${GRACE}`, { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(other.status, 403);
  assert.deepEqual(await other.json(), { error: 'forbidden' });
});

test('stewards receive aggregate projections only', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const pulse = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/overview', { headers: { 'x-sandbox-test-user': STEWARD } }),
    env,
    {}
  );
  assert.equal(pulse.status, 200);
  const pulseBody = await pulse.json();
  assert.equal(pulseBody.aggregateOnly, true);
  assert.ok(Array.isArray(pulseBody.cashByOwnerType));
  const memberAggregate = pulseBody.cashByOwnerType.find((row) => row.ownerType === 'member');
  assert.equal(memberAggregate.netCash, 800, 'aggregate member cash = 500 + 300');
  const serialized = JSON.stringify(pulseBody);
  assert.ok(!serialized.includes(ADA), 'steward payload must not include member identifiers');
  assert.ok(!serialized.includes('acc-member-cash'), 'steward payload must not include member accounts');

  // Stewards still cannot read individual member finances (open owner decision).
  const individual = await handleSandboxApi(
    apiRequest(`/api/sandbox/finances?owner=${ADA}`, { headers: { 'x-sandbox-test-user': STEWARD } }),
    env,
    {}
  );
  assert.equal(individual.status, 403);
});

test('non-steward cannot call steward endpoints', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const response = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/overview', { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'forbidden' });
});

test('sensitive live operations remain disabled', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const reset = await handleSandboxApi(
    apiRequest('/api/sandbox/steward/season-reset', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': STEWARD, 'content-type': 'application/json' },
      body: '{}'
    }),
    env,
    {}
  );
  assert.equal(reset.status, 403);
  assert.deepEqual(await reset.json(), { error: 'operation_disabled_pending_owner_approval' });

  const entriesBefore = env.DB.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n;
  assert.equal(entriesBefore, 2, 'disabled operation must not mutate state');
});

test('unknown routes return 404 and missing owner parameter returns 400', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);

  const unknown = await handleSandboxApi(
    apiRequest('/api/sandbox/does-not-exist', { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(unknown.status, 404);

  const missingOwner = await handleSandboxApi(
    apiRequest('/api/sandbox/finances', { headers: { 'x-sandbox-test-user': ADA } }),
    env,
    {}
  );
  assert.equal(missingOwner.status, 400);
});

test('members can create ventures and post sales through the API with authorization', async (t) => {
  const { env } = createEnv(t);
  await seedIfNeeded(env);
  const adaCash = 'acc-member-cash-ada';
  const orbControl = 'acc-orb-control';
  await postJournalEntry(env.DB, {
    id: 'entry-fund-ada',
    seasonId: 'season-1',
    idempotencyKey: 'fund-ada-api',
    memo: 'Fund Ada',
    occurredAt: '2026-12-19T00:00:00.000Z',
    lines: [
      { accountId: adaCash, debit: 1000, credit: 0 },
      { accountId: orbControl, debit: 0, credit: 1000 }
    ]
  });

  const created = await handleSandboxApi(
    apiRequest('/api/sandbox/ventures', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Ada’s Bagels',
        sector: 'food',
        borough: 'queens',
        offer: 'Bagels',
        price: 50,
        unitCost: 20,
        status: 'active',
        idempotencyKey: 'api-venture-create',
        ownership: [{ memberId: ADA, share: 100 }]
      })
    }),
    env,
    {}
  );
  assert.equal(created.status, 201);
  const application = await created.json();
  assert.ok(application.applicationId);
  const approved = await handleSandboxApi(
    apiRequest(`/api/sandbox/ventures/applications/${application.applicationId}/review`, {
      method: 'POST',
      headers: { 'x-sandbox-test-user': STEWARD, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' })
    }),
    env,
    {}
  );
  assert.equal(approved.status, 200);
  const { ventureId } = await approved.json();
  assert.ok(ventureId);

  // Fund the new venture's inventory so a sale can post COGS.
  const inventoryId = `acc:season-1:venture:${ventureId}:inventory`;
  await postJournalEntry(env.DB, {
    id: 'entry-fund-inventory',
    seasonId: 'season-1',
    idempotencyKey: 'fund-inventory-api',
    memo: 'Fund inventory',
    occurredAt: '2026-12-19T00:00:00.000Z',
    lines: [
      { accountId: inventoryId, debit: 500, credit: 0 },
      { accountId: orbControl, debit: 0, credit: 500 }
    ]
  });

  const sale = await handleSandboxApi(
    apiRequest(`/api/sandbox/ventures/${ventureId}/sales`, {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: JSON.stringify({ quantity: 2, idempotencyKey: 'api-sale-1' })
    }),
    env,
    {}
  );
  assert.equal(sale.status, 200);
  const saleBody = await sale.json();
  assert.equal(saleBody.status, 'posted');
  assert.equal(saleBody.amount, 100);

  const directory = await handleSandboxApi(
    apiRequest('/api/sandbox/ventures', { headers: { 'x-sandbox-test-user': GRACE } }),
    env,
    {}
  );
  assert.equal(directory.status, 200);
  const { ventures } = await directory.json();
  assert.equal(ventures.length, 1);
  assert.equal(ventures[0].name, 'Ada’s Bagels');

  // A non-owner cannot receive a distribution.
  const distribution = await handleSandboxApi(
    apiRequest(`/api/sandbox/ventures/${ventureId}/distributions`, {
      method: 'POST',
      headers: { 'x-sandbox-test-user': GRACE, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 10, idempotencyKey: 'api-dist-1' })
    }),
    env,
    {}
  );
  assert.equal(distribution.status, 403);

  // Malformed JSON and unknown ventures are rejected safely.
  const badJson = await handleSandboxApi(
    apiRequest(`/api/sandbox/ventures/${ventureId}/sales`, {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: '{not json'
    }),
    env,
    {}
  );
  assert.equal(badJson.status, 400);
  const unknownVenture = await handleSandboxApi(
    apiRequest('/api/sandbox/ventures/does-not-exist/sales', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: JSON.stringify({ quantity: 1, idempotencyKey: 'api-sale-unknown' })
    }),
    env,
    {}
  );
  assert.equal(unknownVenture.status, 404);
});

test('D1 adapter maps the db port onto D1 batch/prepare semantics', async () => {
  const { createD1Db } = await import('../src/sandbox/server/d1.js');
  const calls = [];
  const fakeD1 = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            sql,
            params,
            async first() {
              calls.push({ sql, params, method: 'first' });
              return { id: 'row-1' };
            },
            async all() {
              calls.push({ sql, params, method: 'all' });
              return { results: [{ id: 'row-1' }, { id: 'row-2' }] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ method: 'batch', statements: statements.map((statement) => statement.sql) });
    }
  };
  const db = createD1Db(fakeD1);
  await db.batch([{ sql: 'INSERT INTO t VALUES (?)', params: [1] }]);
  assert.equal(calls[0].method, 'batch');
  assert.deepEqual(calls[0].statements, ['INSERT INTO t VALUES (?)']);

  const row = await db.get('SELECT * FROM t WHERE id = ?', [1]);
  assert.deepEqual(row, { id: 'row-1' });
  const rows = await db.all('SELECT * FROM t');
  assert.equal(rows.length, 2);
  assert.throws(() => createD1Db(null), TypeError);
});

test('authorization helpers enforce matching-member privacy and steward aggregate-only reads', () => {
  const member = { id: ADA, role: 'member' };
  const steward = { id: STEWARD, role: 'steward' };
  assert.equal(canReadOwner(member, ADA), true);
  assert.equal(canReadOwner(member, GRACE), false);
  assert.equal(canReadOwner(steward, ADA), false, 'stewards never read individual owner records');
  assert.equal(canReadOwner(null, ADA), false);
  assert.equal(canAccessStewardRoom(steward), true);
  assert.equal(canAccessStewardRoom(member), false);
  assert.equal(canAccessStewardRoom(null), false);
});

test('venture creation requires an idempotency key', async (t) => {
  const { env } = createEnv(t);
  const response = await handleSandboxApi(
    apiRequest('/api/sandbox/ventures', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': ADA, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Missing key', sector: 'food', borough: 'queens', offer: 'Food',
        price: 50, unitCost: 20, status: 'active'
      })
    }),
    env,
    {}
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'idempotency_key_required' });
});

test('grant consent routes enforce venture scope and pending visibility includes grantee without raw IDs', async (t) => {
  const { env, db } = createEnv(t);
  await seedIfNeeded(env);
  const post = (path, user, body) => handleSandboxApi(
    apiRequest(path, {
      method: 'POST',
      headers: { 'x-sandbox-test-user': user, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    env,
    {}
  );
  const get = (path, user) => handleSandboxApi(
    apiRequest(path, { headers: { 'x-sandbox-test-user': user } }),
    env,
    {}
  );
  const ventureInput = (name, key) => ({
    name,
    sector: 'food',
    borough: 'queens',
    offer: 'Food',
    price: 50,
    unitCost: 20,
    status: 'active',
    idempotencyKey: key
  });

  const createdResponse = await post('/api/sandbox/ventures', ADA, ventureInput('API Venture', 'api-create-venture'));
  assert.equal(createdResponse.status, 201);
  const application = await createdResponse.json();
  const approved = await post(`/api/sandbox/ventures/applications/${application.applicationId}/review`, STEWARD, { decision: 'approve' });
  assert.equal(approved.status, 200);
  const { ventureId } = await approved.json();
  const otherResponse = await post('/api/sandbox/ventures', GRACE, ventureInput('Other Venture', 'api-create-other'));
  assert.equal(otherResponse.status, 201);
  const otherApplication = await otherResponse.json();
  const otherApproved = await post(`/api/sandbox/ventures/applications/${otherApplication.applicationId}/review`, STEWARD, { decision: 'approve' });
  assert.equal(otherApproved.status, 200);
  const { ventureId: otherVentureId } = await otherApproved.json();

  const grantResponse = await post(`/api/sandbox/ventures/${ventureId}/grants`, GRACE, {
    amount: 100,
    requestedShare: 10,
    idempotencyKey: 'api-grant-request'
  });
  assert.equal(grantResponse.status, 201);
  const { grantId } = await grantResponse.json();

  const granteeDirectory = await get('/api/sandbox/ventures', GRACE);
  assert.equal(granteeDirectory.status, 200);
  const granteeBody = await granteeDirectory.json();
  const granteeVenture = granteeBody.ventures.find((venture) => venture.id === ventureId);
  assert.equal(granteeVenture.currentMemberOwner, false);
  assert.equal(granteeVenture.currentMemberGrantee, true);
  assert.equal(granteeVenture.pendingGrants.length, 1);
  assert.equal(granteeVenture.pendingGrants[0].canRespond, false);
  assert.ok(!JSON.stringify(granteeBody).includes(ADA), 'grantee projection exposes no owner raw ID');
  assert.ok(!JSON.stringify(granteeBody).includes(GRACE), 'grantee projection exposes no grantee raw ID');

  const ownerDirectory = await get('/api/sandbox/ventures', ADA);
  const ownerBody = await ownerDirectory.json();
  const ownerVenture = ownerBody.ventures.find((venture) => venture.id === ventureId);
  assert.equal(ownerVenture.pendingGrants.length, 1);
  assert.equal(ownerVenture.pendingGrants[0].canRespond, true);

  const stewardDirectory = await get('/api/sandbox/ventures', STEWARD);
  const stewardBody = await stewardDirectory.json();
  const stewardVenture = stewardBody.ventures.find((venture) => venture.id === ventureId);
  assert.deepEqual(stewardVenture.pendingGrants, [], 'unrelated members do not receive grant participant data');

  const entriesBefore = db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n;
  const mismatch = await post(`/api/sandbox/ventures/${otherVentureId}/grants/${grantId}/accept`, ADA, {
    idempotencyKey: 'wrong-venture-accept'
  });
  assert.equal(mismatch.status, 404);
  assert.deepEqual(await mismatch.json(), { error: 'grant_venture_mismatch' });
  assert.equal(db.all('SELECT COUNT(*) AS n FROM ownership_grant_outcomes')[0].n, 0);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, entriesBefore);

  const rejectMismatch = await post(`/api/sandbox/ventures/${otherVentureId}/grants/${grantId}/reject`, ADA, {});
  assert.equal(rejectMismatch.status, 404);
  assert.deepEqual(await rejectMismatch.json(), { error: 'grant_venture_mismatch' });
  assert.equal(db.all('SELECT COUNT(*) AS n FROM ownership_grant_outcomes')[0].n, 0);

  const accepted = await post(`/api/sandbox/ventures/${ventureId}/grants/${grantId}/accept`, ADA, {
    idempotencyKey: 'correct-venture-accept'
  });
  assert.equal(accepted.status, 200);
  const acceptedBody = await accepted.json();
  assert.equal(acceptedBody.status, 'accepted');
  assert.ok(!JSON.stringify(acceptedBody).includes(ADA), 'accept response exposes owner raw ID');
  assert.ok(!JSON.stringify(acceptedBody).includes(GRACE), 'accept response exposes grantee raw ID');
  const afterDirectory = await get('/api/sandbox/ventures', GRACE);
  const afterBody = await afterDirectory.json();
  assert.deepEqual(afterBody.ventures.find((venture) => venture.id === ventureId).pendingGrants, []);
});
