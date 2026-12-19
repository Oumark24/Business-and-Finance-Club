import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { canAccessStewardRoom, canAdminister } from '../src/sandbox/server/authorization.js';
import {
  callApi,
  createAuthContext,
  loginAs
} from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };
const ADMIN = { identifier: 'admin', password: 'AdminPassword123!' };

function seedLedger(db) {
  db.sqlite.exec(`
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('acc-alice-cash', 'season-1', 'member', 'member-alice', 'member-cash', 'Alice Cash', 'asset', 'cash'),
      ('acc-bob-cash', 'season-1', 'member', 'member-bob', 'member-cash', 'Bob Cash', 'asset', 'cash'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Control', 'equity', 'equity');
  `);
}

async function seedTransfer(db) {
  await postJournalEntry(db, {
    id: 'entry-alice-to-bob',
    seasonId: 'season-1',
    idempotencyKey: 'alice-to-bob-1',
    memo: 'Alice pays Bob',
    occurredAt: '2026-12-19T01:00:00.000Z',
    lines: [
      { accountId: 'acc-alice-cash', debit: 0, credit: 100 },
      { accountId: 'acc-bob-cash', debit: 100, credit: 0 }
    ]
  });
}

test('member cannot read another member\'s finances through any owner parameter', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  for (const owner of ['member-bob', 'member-admin']) {
    const result = await callApi(env, `/api/sandbox/finances?owner=${owner}`, { cookie });
    assert.equal(result.status, 403, owner);
    assert.deepEqual(result.body, { error: 'forbidden' });
    const ledger = await callApi(env, `/api/sandbox/finances/ledger?owner=${owner}`, { cookie });
    assert.equal(ledger.status, 403, owner);
  }
  // Own finances still work.
  const own = await callApi(env, '/api/sandbox/finances?owner=member-alice', { cookie });
  assert.equal(own.status, 200);
});

test('client-forged owner ids, roles, or aliases in request bodies are ignored', async (t) => {
  const { db, env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  // Attempt to create a note while forging a different author id: the
  // server uses the session actor, never the body.
  const result = await callApi(env, '/api/sandbox/research/notes', {
    method: 'POST',
    cookie,
    body: {
      template: 'economic-commentary',
      body: 'forged author attempt',
      references: [{ type: 'indicator', id: 'economy-pulse' }],
      authorId: 'member-bob',
      authorAlias: 'Bob Alias',
      role: 'admin'
    }
  });
  assert.equal(result.status, 201);
  const note = db.get('SELECT * FROM case_notes WHERE id = ?', [result.body.noteId]);
  assert.equal(note.author_id, 'member-alice', 'author must come from the session, not the body');
});

test('member cannot access steward or admin endpoints; role checks are server-side', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const steward = await callApi(env, '/api/sandbox/steward/overview', { cookie });
  assert.equal(steward.status, 403);
  const adminList = await callApi(env, '/api/sandbox/admin/members', { cookie });
  assert.equal(adminList.status, 403);
  const adminAudit = await callApi(env, '/api/sandbox/admin/audit', { cookie });
  assert.equal(adminAudit.status, 403);
  const roleChange = await callApi(env, '/api/sandbox/admin/members/member-alice/role', {
    method: 'POST',
    cookie,
    body: { role: 'admin' }
  });
  assert.equal(roleChange.status, 403);

  // Anonymous requests are 401, not 403.
  const anonymous = await callApi(env, '/api/sandbox/admin/members');
  assert.equal(anonymous.status, 401);
});

test('admin can list members without ever seeing password hashes', async (t) => {
  const { env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', ADMIN.password);
  const result = await callApi(env, '/api/sandbox/admin/members', { cookie: adminCookie });
  assert.equal(result.status, 200);
  assert.equal(result.body.members.length, 3);
  const serialized = JSON.stringify(result.body);
  assert.ok(!serialized.includes('password_hash'));
  assert.ok(!serialized.includes('pbkdf2$'));
  const alice = result.body.members.find((member) => member.username === 'alice');
  assert.equal(alice.alias, 'Alice Alias');
  assert.equal(alice.emailVerified, true);
  assert.equal(alice.role, 'member');

  const search = await callApi(env, '/api/sandbox/admin/members?q=bob', { cookie: adminCookie });
  assert.equal(search.status, 200);
  assert.equal(search.body.members.length, 1);
  assert.equal(search.body.members[0].username, 'bob');
});

test('admin can change roles; admins cannot change their own role', async (t) => {
  const { db, env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', ADMIN.password);

  const promote = await callApi(env, '/api/sandbox/admin/members/member-alice/role', {
    method: 'POST',
    cookie: adminCookie,
    body: { role: 'steward' }
  });
  assert.equal(promote.status, 200);
  const membership = db.get("SELECT role FROM memberships WHERE member_id = 'member-alice'");
  assert.equal(membership.role, 'steward');

  const invalid = await callApi(env, '/api/sandbox/admin/members/member-alice/role', {
    method: 'POST',
    cookie: adminCookie,
    body: { role: 'superuser' }
  });
  assert.equal(invalid.status, 400);

  const selfChange = await callApi(env, '/api/sandbox/admin/members/member-admin/role', {
    method: 'POST',
    cookie: adminCookie,
    body: { role: 'member' }
  });
  assert.equal(selfChange.status, 400);
  assert.equal(selfChange.body.error, 'cannot_change_own_role');

  const audit = await callApi(env, '/api/sandbox/admin/audit', { cookie: adminCookie });
  assert.equal(audit.status, 200);
  assert.ok(audit.body.events.some((event) => event.action === 'role_changed'));
});

test('suspending a member revokes sessions, blocks access, and is audited; reactivation restores access', async (t) => {
  const { env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', ADMIN.password);
  const aliceCookie = await loginAs(env, 'alice', ALICE.password);

  const suspend = await callApi(env, '/api/sandbox/admin/members/member-alice/suspend', {
    method: 'POST',
    cookie: adminCookie
  });
  assert.equal(suspend.status, 200);

  // Existing session is revoked by the suspension, so it can no longer
  // authenticate at all (401); logging in is separately blocked (403).
  const finances = await callApi(env, '/api/sandbox/finances?owner=member-alice', { cookie: aliceCookie });
  assert.equal(finances.status, 401);

  const relogin = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(relogin.status, 403);
  assert.equal(relogin.body.error, 'account_suspended');

  const reactivate = await callApi(env, '/api/sandbox/admin/members/member-alice/reactivate', {
    method: 'POST',
    cookie: adminCookie
  });
  assert.equal(reactivate.status, 200);
  const reloginAfter = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(reloginAfter.status, 200);

  const audit = await callApi(env, '/api/sandbox/admin/audit', { cookie: adminCookie });
  const actions = audit.body.events.map((event) => event.action);
  assert.ok(actions.includes('member_suspended'));
  assert.ok(actions.includes('member_reactivated'));
});

test('admins cannot suspend or reactivate their own account', async (t) => {
  const { env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', ADMIN.password);
  const suspend = await callApi(env, '/api/sandbox/admin/members/member-admin/suspend', {
    method: 'POST',
    cookie: adminCookie
  });
  assert.equal(suspend.status, 400);
});

test('steward room roles: steward and teacher allowed, member and suspended denied', () => {
  assert.equal(canAccessStewardRoom({ role: 'steward', membershipStatus: 'active' }), true);
  assert.equal(canAccessStewardRoom({ role: 'teacher', membershipStatus: 'active' }), true);
  assert.equal(canAccessStewardRoom({ role: 'member', membershipStatus: 'active' }), false);
  assert.equal(canAccessStewardRoom({ role: 'steward', membershipStatus: 'suspended' }), false);
  assert.equal(canAccessStewardRoom(null), false);
  assert.equal(canAdminister({ role: 'admin', membershipStatus: 'active' }), true);
  assert.equal(canAdminister({ role: 'steward', membershipStatus: 'active' }), false);
  assert.equal(canAdminister({ role: 'admin', membershipStatus: 'suspended' }), false);
});

test('ledger responses pseudonymize other members\' lines while preserving statement data', async (t) => {
  const { db, env } = await createAuthContext(t);
  seedLedger(db);
  await seedTransfer(db);
  const cookie = await loginAs(env, 'alice', ALICE.password);

  const result = await callApi(env, '/api/sandbox/finances/ledger?owner=member-alice', { cookie });
  assert.equal(result.status, 200);
  const serialized = JSON.stringify(result.body);
  const bobLine = result.body.lines.find((line) => line.description !== null && line.accountId.startsWith('external:'));
  assert.ok(bobLine, 'expected a pseudonymized counterparty line');
  assert.equal(bobLine.ownerId, null, 'internal member id must be stripped');
  assert.equal(bobLine.ownerAlias, 'Bob Alias');
  assert.equal(bobLine.debit, 100, 'amounts preserved for statements');
  assert.equal(bobLine.category, 'asset');
  assert.ok(!serialized.includes('acc-bob-cash'), 'other members\' account ids must not leak');
  assert.ok(!serialized.includes('member-bob'), 'other members\' internal ids must not leak');

  const ownLine = result.body.lines.find((line) => line.accountId === 'acc-alice-cash');
  assert.ok(ownLine, 'own lines keep their account ids');
  assert.equal(ownLine.credit, 100);
});
