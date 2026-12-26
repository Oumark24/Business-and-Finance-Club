import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { recordDistribution, recordSale } from '../src/sandbox/server/venture-service.js';
import { listMembers } from '../src/sandbox/server/admin-service.js';
import {
  callApi,
  createAuthContext,
  loginAs
} from './sandbox-auth-test-helpers.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };
const BOB = { identifier: 'bob', password: 'BobPassword12345!' };

function seedMemberAccounts(db) {
  db.sqlite.exec(`
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('acc-alice-cash', 'season-1', 'member', 'member-alice', 'member-cash', 'Alice Cash', 'asset', 'cash'),
      ('acc-bob-cash', 'season-1', 'member', 'member-bob', 'member-cash', 'Bob Cash', 'asset', 'cash'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Control', 'equity', 'other');
  `);
}

function ventureInput(overrides = {}) {
  return {
    id: 'v-new',
    name: 'Audit Venture',
    sector: 'food',
    borough: 'queens',
    offer: 'Audit food',
    price: 100,
    unitCost: 40,
    operatingCosts: 0,
    status: 'active',
    idempotencyKey: 'audit-venture-create',
    ownership: [{ memberId: 'member-alice', share: 100 }],
    ...overrides
  };
}

function seedVentureFixture(db, { seasonId = 'season-1', ventureId = 'v-shared', ownerId = 'member-alice' } = {}) {
  db.sqlite.prepare(`
    INSERT OR IGNORE INTO seasons (id, name, status, opening_supply, created_at)
    VALUES (?, ?, 'active', 1000, ?)
  `).run(seasonId, `Season ${seasonId}`, T0);
  db.sqlite.prepare(`
    INSERT INTO ventures (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
    VALUES (?, ?, 'Shared Venture', 'food', 'queens', 'Shared food', 100, 40, 0, 'active', ?)
  `).run(ventureId, seasonId, T0);
  db.sqlite.prepare('INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, 100)')
    .run(ventureId, ownerId);

  const accountId = (ownerType, owner, code) => `acc:${seasonId}:${ownerType}:${owner}:${code}`;
  const insertAccount = db.sqlite.prepare(`
    INSERT OR IGNORE INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const control = accountId('city', 'city-treasury', 'orb-control');
  const capital = accountId('venture', ventureId, 'contributed-capital');
  const accounts = [
    [accountId('member', 'member-alice', 'member-cash'), seasonId, 'member', 'member-alice', 'member-cash', 'Alice Cash', 'asset', 'cash'],
    [accountId('member', 'member-bob', 'member-cash'), seasonId, 'member', 'member-bob', 'member-cash', 'Bob Cash', 'asset', 'cash'],
    [accountId('venture', ventureId, 'cash'), seasonId, 'venture', ventureId, 'cash', 'Venture Cash', 'asset', 'cash'],
    [accountId('venture', ventureId, 'inventory'), seasonId, 'venture', ventureId, 'inventory', 'Inventory', 'asset', 'inventory'],
    [control, seasonId, 'city', 'city-treasury', 'orb-control', 'Orb Control', 'equity', 'currency_control'],
    [capital, seasonId, 'venture', ventureId, 'contributed-capital', 'Contributed Capital', 'equity', 'contribution']
  ];
  for (const account of accounts) insertAccount.run(...account);

  const insertEntry = db.sqlite.prepare(`
    INSERT INTO journal_entries (id, season_id, idempotency_key, memo, occurred_at, created_at)
    VALUES (?, ?, ?, 'Fixture funding', ?, ?)
  `);
  const insertLine = db.sqlite.prepare(`
    INSERT INTO journal_lines (id, entry_id, account_id, debit, credit) VALUES (?, ?, ?, ?, ?)
  `);
  const postFixture = (suffix, lines) => {
    const id = `fixture:${seasonId}:${suffix}`;
    insertEntry.run(id, seasonId, id, T0, T0);
    lines.forEach(([account, debit, credit], index) => insertLine.run(`${id}:line:${index + 1}`, id, account, debit, credit));
  };
  postFixture('alice', [[accountId('member', 'member-alice', 'member-cash'), 1000, 0], [control, 0, 1000]]);
  postFixture('bob', [[accountId('member', 'member-bob', 'member-cash'), 1000, 0], [control, 0, 1000]]);
  postFixture('inventory', [[accountId('venture', ventureId, 'inventory'), 1000, 0], [control, 0, 1000]]);
  postFixture('capital', [[accountId('venture', ventureId, 'cash'), 1000, 0], [capital, 0, 1000]]);

  const setCache = db.sqlite.prepare(`
    INSERT OR REPLACE INTO balance_cache (account_id, debit_total, credit_total) VALUES (?, ?, ?)
  `);
  setCache.run(accountId('member', 'member-alice', 'member-cash'), 1000, 0);
  setCache.run(accountId('member', 'member-bob', 'member-cash'), 1000, 0);
  setCache.run(accountId('venture', ventureId, 'cash'), 1000, 0);
  setCache.run(accountId('venture', ventureId, 'inventory'), 1000, 0);
  setCache.run(capital, 0, 1000);
  setCache.run(control, 0, 3000);
}

async function seedParticipationEntry(db) {
  await postJournalEntry(db, {
    id: 'entry-alice-bob',
    seasonId: 'season-1',
    idempotencyKey: 'alice-bob-private',
    memo: 'Transfer to member-bob',
    occurredAt: T0,
    lines: [
      {
        accountId: 'acc-alice-cash',
        description: 'Payment to member-bob',
        debit: 0,
        credit: 25
      },
      {
        accountId: 'acc-bob-cash',
        description: 'Account acc-bob-cash for member-bob',
        debit: 25,
        credit: 0
      }
    ]
  });
}

test('research transaction references cannot expose another member\'s ledger', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedMemberAccounts(db);
  await postJournalEntry(db, {
    id: 'entry-bob-only',
    seasonId: 'season-1',
    idempotencyKey: 'bob-only-private',
    memo: 'Bob private entry for member-bob',
    occurredAt: T0,
    lines: [
      { accountId: 'acc-bob-cash', description: 'Bob account acc-bob-cash', debit: 50, credit: 0 },
      { accountId: 'acc-orb-control', description: 'City control', debit: 0, credit: 50 }
    ]
  });
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const result = await callApi(env, '/api/sandbox/research/notes', {
    method: 'POST',
    cookie,
    body: {
      template: 'economic-commentary',
      body: 'Attempt to cite Bob private entry',
      references: [{ type: 'transaction', id: 'entry-bob-only' }]
    }
  });
  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { error: 'not_found' });
  assert.equal(db.get('SELECT COUNT(*) AS n FROM case_notes').n, 0);
});

test('research snapshots and club-wide note responses redact member identifiers', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedMemberAccounts(db);
  await seedParticipationEntry(db);
  const aliceCookie = await loginAs(env, 'alice', ALICE.password);
  const saved = await callApi(env, '/api/sandbox/research/notes', {
    method: 'POST',
    cookie: aliceCookie,
    body: {
      template: 'economic-commentary',
      body: 'Review for member-bob',
      references: [{ type: 'transaction', id: 'entry-alice-bob' }]
    }
  });
  assert.equal(saved.status, 201);

  const bobCookie = await loginAs(env, 'bob', BOB.password);
  const notes = await callApi(env, '/api/sandbox/research/notes', { cookie: bobCookie });
  assert.equal(notes.status, 200);
  const serialized = JSON.stringify(notes.body);
  for (const privateValue of ['member-alice', 'member-bob', 'acc-alice-cash', 'acc-bob-cash']) {
    assert.ok(!serialized.includes(privateValue), `club-wide notes leaked ${privateValue}`);
  }
  assert.equal(notes.body.notes[0].authorId, null);
});

test('ledger pseudonymization redacts IDs embedded in memo and description text', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedMemberAccounts(db);
  await seedParticipationEntry(db);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const result = await callApi(env, '/api/sandbox/finances/ledger?owner=member-alice', { cookie });
  assert.equal(result.status, 200);
  const serialized = JSON.stringify(result.body);
  assert.ok(!serialized.includes('member-bob'));
  assert.ok(!serialized.includes('acc-bob-cash'));
  assert.ok(result.body.lines.some((line) => String(line.accountId).startsWith('external:')));
});

test('venture creation ignores forged co-owners and the directory exposes aliases only', async (t) => {
  const { db, env } = await createAuthContext(t);
  const aliceCookie = await loginAs(env, 'alice', ALICE.password);
  const created = await callApi(env, '/api/sandbox/ventures', {
    method: 'POST',
    cookie: aliceCookie,
    body: ventureInput({
      id: 'v-forged',
      ownership: [
        { memberId: 'member-alice', share: 50 },
        { memberId: 'member-bob', share: 50 }
      ]
    })
  });
  assert.equal(created.status, 201);
  const adminCookie = await loginAs(env, 'admin', 'AdminPassword123!');
  const approved = await callApi(env, `/api/sandbox/ventures/applications/${created.body.applicationId}/review`, {
    method: 'POST', cookie: adminCookie, body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  created.body.ventureId = approved.body.ventureId;
  assert.notEqual(created.body.ventureId, 'v-forged', 'client-supplied venture IDs must be ignored');
  const owners = db.all('SELECT member_id, share FROM venture_owners WHERE venture_id = ?', [created.body.ventureId])
    .map((row) => ({ member_id: row.member_id, share: row.share }));
  assert.deepEqual(owners, [{ member_id: 'member-alice', share: 100 }]);

  const bobCookie = await loginAs(env, 'bob', BOB.password);
  const directory = await callApi(env, '/api/sandbox/ventures', { cookie: bobCookie });
  assert.equal(directory.status, 200);
  const serialized = JSON.stringify(directory.body);
  assert.ok(!serialized.includes('member-alice'));
  assert.ok(!serialized.includes('member-bob'));
  assert.equal(directory.body.ventures[0].owners[0].memberId, null);
  assert.equal(directory.body.ventures[0].owners[0].alias, 'Alice Alias');
});

test('venture actions cannot cross season boundaries', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedVentureFixture(db, { seasonId: 'season-2', ventureId: 'v-season-2', ownerId: 'member-bob' });
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const before = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const result = await callApi(env, '/api/sandbox/ventures/v-season-2/sales', {
    method: 'POST',
    cookie,
    body: { quantity: 1, idempotencyKey: 'cross-season-sale' }
  });
  assert.equal(result.status, 404);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, before);
});

test('API idempotency keys are isolated per member and non-owners cannot replay distributions', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedVentureFixture(db);
  const aliceCookie = await loginAs(env, 'alice', ALICE.password);
  const bobCookie = await loginAs(env, 'bob', BOB.password);
  const aliceActor = { id: 'member-alice', role: 'member', seasonId: 'season-1' };

  // Seed pre-scoping entries to verify that upgrades do not double-charge
  // legacy retries while still isolating a different member's key.
  await recordSale({
    db, actor: aliceActor, ventureId: 'v-shared', quantity: 1,
    idempotencyKey: 'shared-sale', seasonId: 'season-1', occurredAt: T0
  });
  const aliceSale = await callApi(env, '/api/sandbox/ventures/v-shared/sales', {
    method: 'POST', cookie: aliceCookie, body: { quantity: 1, idempotencyKey: 'shared-sale' }
  });
  const bobSale = await callApi(env, '/api/sandbox/ventures/v-shared/sales', {
    method: 'POST', cookie: bobCookie, body: { quantity: 1, idempotencyKey: 'shared-sale' }
  });
  assert.equal(aliceSale.body.status, 'duplicate');
  assert.equal(bobSale.body.status, 'posted');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_sales').n, 2);

  const cogsCollision = await callApi(env, '/api/sandbox/ventures/v-shared/sales', {
    method: 'POST', cookie: bobCookie, body: { quantity: 1, idempotencyKey: 'shared-sale:cogs' }
  });
  assert.equal(cogsCollision.body.status, 'posted', 'client keys must not collide with internal COGS keys');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_sales').n, 3);

  await recordDistribution({
    db, actor: aliceActor, ventureId: 'v-shared', amount: 10,
    idempotencyKey: 'shared-distribution', seasonId: 'season-1', occurredAt: T0
  });
  const distribution = await callApi(env, '/api/sandbox/ventures/v-shared/distributions', {
    method: 'POST', cookie: aliceCookie, body: { amount: 10, idempotencyKey: 'shared-distribution' }
  });
  assert.equal(distribution.status, 409);
  assert.deepEqual(distribution.body, { error: 'idempotency_conflict' });
  const nonOwnerReplay = await callApi(env, '/api/sandbox/ventures/v-shared/distributions', {
    method: 'POST', cookie: bobCookie, body: { amount: 10, idempotencyKey: 'shared-distribution' }
  });
  assert.equal(nonOwnerReplay.status, 403);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM distributions').n, 1);
});

test('distribution responses pseudonymize every owner and legacy conflicts allow fresh keys', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedVentureFixture(db);
  db.sqlite.exec(`
    UPDATE venture_owners SET share = 50 WHERE venture_id = 'v-shared' AND member_id = 'member-alice';
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('v-shared', 'member-bob', 50);
  `);
  const bobCookie = await loginAs(env, 'bob', BOB.password);
  await recordDistribution({
    db,
    actor: { id: 'member-alice', role: 'member', seasonId: 'season-1' },
    ventureId: 'v-shared',
    amount: 5,
    idempotencyKey: 'legacy-shared-distribution',
    seasonId: 'season-1',
    occurredAt: T0
  });

  const conflict = await callApi(env, '/api/sandbox/ventures/v-shared/distributions', {
    method: 'POST', cookie: bobCookie, body: { amount: 5, idempotencyKey: 'legacy-shared-distribution' }
  });
  assert.equal(conflict.status, 409);
  assert.deepEqual(conflict.body, { error: 'idempotency_conflict' });

  const result = await callApi(env, '/api/sandbox/ventures/v-shared/distributions', {
    method: 'POST',
    cookie: bobCookie,
    body: { amount: 10, idempotencyKey: 'private-distribution' }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.payouts.length, 2);
  assert.ok(result.body.payouts.every((payout) => payout.memberId === null));
  const serialized = JSON.stringify(result.body);
  assert.ok(!serialized.includes('member-alice'));
  assert.ok(!serialized.includes('member-bob'));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM distributions').n, 2);
});

test('suspended members cannot change their password through an existing session', async (t) => {
  const { db, env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const before = db.get("SELECT password_hash FROM members WHERE id = 'member-alice'").password_hash;
  db.sqlite.exec("UPDATE memberships SET status = 'suspended' WHERE member_id = 'member-alice'");
  const result = await callApi(env, '/api/sandbox/auth/change-password', {
    method: 'POST',
    cookie,
    body: {
      currentPassword: ALICE.password,
      newPassword: 'SuspendedNewPassword123!',
      passwordConfirmation: 'SuspendedNewPassword123!'
    }
  });
  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'account_suspended');
  assert.equal(db.get("SELECT password_hash FROM members WHERE id = 'member-alice'").password_hash, before);
});

test('malformed session cookies fail closed instead of throwing', async (t) => {
  const { env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/me', {
    headers: { cookie: 'sb_session=%E0%A4%A' }
  });
  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { error: 'not_authenticated' });
});

test('admin service checks current database role and suspension', async (t) => {
  const { db, env } = await createAuthContext(t);
  const suspendedAdmin = await listMembers({
    db,
    env,
    actor: { id: 'member-admin', role: 'admin', membershipStatus: 'suspended', seasonId: 'season-1', synthetic: false }
  });
  assert.equal(suspendedAdmin.status, 403);
  const forgedRole = await listMembers({
    db,
    env,
    actor: { id: 'member-alice', role: 'admin', membershipStatus: 'active', seasonId: 'season-1', synthetic: false }
  });
  assert.equal(forgedRole.status, 403);
});

test('venture services reject suspended actors even without the API gate', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedVentureFixture(db);
  const before = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  await assert.rejects(
    () => recordSale({
      db,
      actor: { id: 'member-alice', role: 'member', membershipStatus: 'suspended', seasonId: 'season-1' },
      ventureId: 'v-shared',
      quantity: 1,
      idempotencyKey: 'suspended-direct-sale',
      seasonId: 'season-1',
      occurredAt: T0
    }),
    /forbidden/
  );
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, before);
});

test('suspended stewards cannot use Steward Room endpoints', async (t) => {
  const { db, env } = await createAuthContext(t);
  db.sqlite.exec("UPDATE memberships SET role = 'steward' WHERE member_id = 'member-alice'");
  const cookie = await loginAs(env, 'alice', ALICE.password);
  db.sqlite.exec("UPDATE memberships SET status = 'suspended' WHERE member_id = 'member-alice'");
  const result = await callApi(env, '/api/sandbox/steward/overview', { cookie });
  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'account_suspended');
});

test('teachers retain steward access without receiving admin access', async (t) => {
  const { db, env } = await createAuthContext(t);
  db.sqlite.exec("UPDATE memberships SET role = 'teacher' WHERE member_id = 'member-alice'");
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const steward = await callApi(env, '/api/sandbox/steward/overview', { cookie });
  assert.equal(steward.status, 200);
  const admin = await callApi(env, '/api/sandbox/admin/members', { cookie });
  assert.equal(admin.status, 403);
});

test('unexpected venture database errors do not expose SQL details', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedVentureFixture(db, { ventureId: 'v-existing' });
  db.sqlite.exec(`CREATE TRIGGER fail_venture_insert BEFORE INSERT ON ventures
    BEGIN SELECT RAISE(ABORT, 'forced venture insert failure'); END;`);
  const cookie = await loginAs(env, 'bob', BOB.password);
  const result = await callApi(env, '/api/sandbox/ventures', {
    method: 'POST',
    cookie,
    body: ventureInput()
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const adminCookie = await loginAs(env, 'admin', 'AdminPassword123!');
  const review = await callApi(env, `/api/sandbox/ventures/applications/${result.body.applicationId}/review`, {
    method: 'POST', cookie: adminCookie, body: { decision: 'approve' }
  });
  assert.equal(review.status, 500);
  assert.deepEqual(review.body, { error: 'request_failed' });
  assert.ok(!JSON.stringify(review.body).includes('UNIQUE'));
  assert.ok(!JSON.stringify(review.body).includes('SQL'));
  assert.ok(!JSON.stringify(review.body).includes('forced venture'));
});
