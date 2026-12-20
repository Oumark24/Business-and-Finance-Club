import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  acceptOwnershipGrant,
  createVenture,
  recordDistribution,
  rejectOwnershipGrant,
  requestOwnershipGrant
} from '../src/sandbox/server/venture-service.js';
import { computeDilutedOwnership } from '../src/sandbox/domain/ventures.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T00:00:01.000Z';
const ADA = { id: 'ada', role: 'member' };
const GRACE = { id: 'grace', role: 'member' };
const DAVE = { id: 'dave', role: 'member' };
const ORB_CONTROL = 'acc:season-1:city:city-treasury:orb-control';
const accountId = (ownerType, ownerId, code) => `acc:season-1:${ownerType}:${ownerId}:${code}`;

const ALL_MIGRATIONS = [
  '0001_sandbox_core.sql',
  '0002_sandbox_economy.sql',
  '0003_sandbox_ventures.sql',
  '0004_sandbox_research_stewardship.sql',
  '0005_sandbox_identity.sql',
  '0006_sandbox_auth_redemption.sql',
  '0007_sandbox_verification_lock.sql',
  '0008_sandbox_engine_reliability.sql',
  '0009_sandbox_financial_integrity.sql',
  '0010_sandbox_onboarding.sql',
  '0011_sandbox_audit_integrity.sql',
  '0012_sandbox_ledger_corrections.sql',
  '0013_sandbox_ownership_consent.sql'
];

function cacheRow(db, id) {
  return db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [id])[0];
}

function cashBalance(db, id) {
  const row = cacheRow(db, id);
  return row ? row.debit_total - row.credit_total : 0;
}

function count(db, table) {
  return db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
}

async function fund(db, targetAccountId, amount, key) {
  await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: 'season-1',
    idempotencyKey: key,
    memo: `Funding ${key}`,
    occurredAt: T0,
    lines: [
      { accountId: targetAccountId, debit: amount, credit: 0 },
      { accountId: ORB_CONTROL, debit: 0, credit: amount }
    ]
  });
}

async function createFixtureDb(t, { migrations = ALL_MIGRATIONS } = {}) {
  const db = createNodeSqliteDb({ migrations });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES ('season-1', 'Test Season', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('ada', 'Ada', '${T0}'), ('grace', 'Grace', '${T0}'), ('dave', 'Dave', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('m-ada', 'ada', 'season-1', 'member', 'active'),
      ('m-grace', 'grace', 'season-1', 'member', 'active'),
      ('m-dave', 'dave', 'season-1', 'member', 'active');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('${ORB_CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity', 'other'),
      ('${accountId('member', 'ada', 'member-cash')}', 'season-1', 'member', 'ada', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('${accountId('member', 'grace', 'member-cash')}', 'season-1', 'member', 'grace', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('${accountId('member', 'dave', 'member-cash')}', 'season-1', 'member', 'dave', 'member-cash', 'Member Cash', 'asset', 'cash');
  `);
  t.after(() => db.sqlite.close());
  await fund(db, accountId('member', 'ada', 'member-cash'), 1000, 'fund-ada');
  await fund(db, accountId('member', 'grace', 'member-cash'), 500, 'fund-grace');
  await fund(db, accountId('member', 'dave', 'member-cash'), 500, 'fund-dave');
  return db;
}

function validVentureInput(overrides = {}) {
  return {
    seasonId: 'season-1',
    name: 'Queens Tacos',
    sector: 'food',
    borough: 'queens',
    offer: 'Tacos',
    price: 50,
    unitCost: 20,
    operatingCosts: 10,
    status: 'active',
    ...overrides
  };
}

function getOwners(db, ventureId) {
  return db
    .all('SELECT member_id, share FROM venture_owners WHERE venture_id = ? ORDER BY member_id', [ventureId])
    .map((row) => ({ memberId: row.member_id, share: row.share }));
}

function totalShares(db, ventureId) {
  return db
    .get('SELECT COALESCE(SUM(share), 0) AS total FROM venture_owners WHERE venture_id = ?', [ventureId])
    .total;
}

// ---------------------------------------------------------------------------
// Domain: largest-remainder dilution math
// ---------------------------------------------------------------------------

test('computeDilutedOwnership: no dilution when total fits within 100', () => {
  const result = computeDilutedOwnership(
    [{ memberId: 'ada', share: 50 }, { memberId: 'grace', share: 30 }],
    10
  );
  assert.deepEqual(result.diluted, [
    { memberId: 'ada', share: 50 },
    { memberId: 'grace', share: 30 }
  ]);
  assert.equal(result.newShare, 10);
  assert.equal(result.total, 90);
  assert.deepEqual(result.removed, []);
});

test('computeDilutedOwnership: pro-rata dilution with largest-remainder', () => {
  // A=100, B requests 10 → A diluted to 90, B gets 10, total 100.
  const result = computeDilutedOwnership([{ memberId: 'ada', share: 100 }], 10);
  assert.deepEqual(result.diluted, [{ memberId: 'ada', share: 90 }]);
  assert.equal(result.total, 100);

  // A=60, C=40, B requests 20 → target existing = 80.
  // A: floor(60*80/100) = 48, C: floor(40*80/100) = 32. Total = 80. Exact.
  const result2 = computeDilutedOwnership(
    [{ memberId: 'ada', share: 60 }, { memberId: 'grace', share: 40 }],
    20
  );
  assert.deepEqual(result2.diluted, [
    { memberId: 'ada', share: 48 },
    { memberId: 'grace', share: 32 }
  ]);
  assert.equal(result2.total, 100);
});

test('computeDilutedOwnership: largest-remainder distributes fractional remainder', () => {
  // A=33, B=33, C=34 (total 100), new=33 → target existing = 67.
  // A: floor(33*67/100) = floor(22.11) = 22, rem 0.11
  // B: floor(22.11) = 22, rem 0.11
  // C: floor(34*67/100) = floor(22.78) = 22, rem 0.78
  // Distributed = 66, remainder = 1 → C gets +1 (largest remainder 0.78)
  // Result: A=22, B=22, C=23. Total existing = 67. Plus new 33 = 100.
  const result = computeDilutedOwnership(
    [
      { memberId: 'ada', share: 33 },
      { memberId: 'grace', share: 33 },
      { memberId: 'dave', share: 34 }
    ],
    33
  );
  const total = result.diluted.reduce((sum, d) => sum + d.share, 0);
  assert.equal(total, 67, 'diluted existing owners must sum to 67');
  assert.equal(result.total, 100);
  // C should have the largest remainder and receive the extra point.
  const dave = result.diluted.find((d) => d.memberId === 'dave');
  assert.equal(dave.share, 23);
});

test('computeDilutedOwnership: full dilution to zero removes owners', () => {
  // A=1, B=99, new=100 → target existing = 0. Both diluted to 0, removed.
  const result = computeDilutedOwnership(
    [{ memberId: 'ada', share: 1 }, { memberId: 'grace', share: 99 }],
    100
  );
  assert.deepEqual(result.diluted, []);
  assert.deepEqual(result.removed.sort(), ['ada', 'grace']);
  assert.equal(result.total, 100);
});

test('computeDilutedOwnership: empty existing owners', () => {
  const result = computeDilutedOwnership([], 50);
  assert.deepEqual(result.diluted, []);
  assert.equal(result.newShare, 50);
  assert.equal(result.total, 50);
});

// ---------------------------------------------------------------------------
// Service: grant request flow
// ---------------------------------------------------------------------------

test('A creates (100%) -> B requests -> A accepts -> B capital + 10%, A diluted to 90%, total 100, balanced ledger', async (t) => {
  const db = await createFixtureDb(t);

  // A creates a venture (server assigns 100% to creator).
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  assert.equal(created.operation, 'created');
  const ventureId = created.ventureId;
  assert.deepEqual(getOwners(db, ventureId), [{ memberId: 'ada', share: 100 }]);

  const entriesBefore = count(db, 'journal_entries');

  // B requests to join with 300 Orbs for 10%.
  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-join-1', occurredAt: T0
  });
  assert.equal(grant.status, 'pending');
  assert.equal(count(db, 'journal_entries'), entriesBefore, 'request posts no money');
  assert.deepEqual(getOwners(db, ventureId), [{ memberId: 'ada', share: 100 }], 'request changes no ownership');

  // A (the only owner) accepts.
  const accepted = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-1', occurredAt: T0
  });
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.granteeId, 'grace');
  assert.equal(accepted.amount, 300);
  assert.equal(accepted.requestedShare, 10);

  // Ownership: A diluted to 90, B at 10, total 100.
  const owners = getOwners(db, ventureId);
  assert.deepEqual(owners, [
    { memberId: 'ada', share: 90 },
    { memberId: 'grace', share: 10 }
  ]);
  assert.equal(totalShares(db, ventureId), 100);

  // Financial: B's cash decreased by 300, B has investment asset of 300,
  // venture cash increased by 300, contributed capital increased by 300.
  assert.equal(cashBalance(db, accountId('member', 'grace', 'member-cash')), 200, 'B cash 500-300');
  assert.equal(cashBalance(db, accountId('member', 'grace', `investment-${ventureId}`)), 300, 'B investment asset');
  assert.equal(cashBalance(db, accountId('venture', ventureId, 'cash')), 300, 'venture cash');
  assert.equal(cacheRow(db, accountId('venture', ventureId, 'contributed-capital')).credit_total, 300);

  // Revenue must NOT include the contribution.
  assert.equal(cacheRow(db, accountId('venture', ventureId, 'revenue'))?.credit_total ?? 0, 0);

  // Equity contribution record exists.
  assert.equal(count(db, 'equity_contributions'), 1);

  // Grant outcome recorded.
  assert.equal(count(db, 'ownership_grant_outcomes'), 1);
  const outcome = db.get('SELECT * FROM ownership_grant_outcomes WHERE grant_id = ?', [grant.grantId]);
  assert.equal(outcome.decision, 'accepted');
  assert.ok(outcome.journal_entry_id);

  // Consent evidence recorded.
  assert.equal(count(db, 'ownership_grant_consents'), 1);

  // Every journal entry balances.
  for (const entry of db.all('SELECT id FROM journal_entries')) {
    const lines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [entry.id]);
    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    assert.equal(debits, credits, `entry ${entry.id} must balance`);
  }
});

test('rejection posts nothing and changes no ownership', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;
  const entriesBefore = count(db, 'journal_entries');

  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-join-2', occurredAt: T0
  });
  assert.equal(grant.status, 'pending');

  // A rejects.
  const rejected = await rejectOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, occurredAt: T0 });
  assert.equal(rejected.status, 'rejected');

  // Nothing posted, no ownership change.
  assert.equal(count(db, 'journal_entries'), entriesBefore);
  assert.deepEqual(getOwners(db, ventureId), [{ memberId: 'ada', share: 100 }]);
  assert.equal(count(db, 'equity_contributions'), 0);

  const outcome = db.get('SELECT * FROM ownership_grant_outcomes WHERE grant_id = ?', [grant.grantId]);
  assert.equal(outcome.decision, 'rejected');
  assert.equal(outcome.journal_entry_id, null);
});

test('non-owner accept is denied', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-join-3', occurredAt: T0
  });

  // Dave is not an owner; he cannot accept.
  await assert.rejects(
    () => acceptOwnershipGrant({ db, actor: DAVE, grantId: grant.grantId, idempotencyKey: 'dave-accept', occurredAt: T0 }),
    /forbidden|owners/
  );
  assert.equal(count(db, 'ownership_grant_consents'), 0);
  assert.equal(count(db, 'journal_entries'), 3, 'only the three funding entries exist');
});

test('self-inflation blocked: grantee cannot request to join their own venture', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  // Ada is already the owner; she cannot request to join her own venture.
  await assert.rejects(
    () => requestOwnershipGrant({
      db, actor: ADA, ventureId, amount: 100, requestedShare: 10,
      idempotencyKey: 'ada-self-join', occurredAt: T0
    }),
    /already a recorded venture owner/
  );
  assert.equal(count(db, 'ownership_grants'), 0);
});

test('multiple grants preserve the ownership cap and exact dilution', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  // Grace and Dave both request to join.
  const grantGrace = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 100, requestedShare: 30,
    idempotencyKey: 'grace-join-cap', occurredAt: T0
  });
  const grantDave = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 30,
    idempotencyKey: 'dave-join-cap', occurredAt: T0
  });

  // Ada accepts Grace's grant first.
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantGrace.grantId, idempotencyKey: 'ada-accept-grace', occurredAt: T0
  });

  // Now A=70, G=30 (total 100). Dave's grant requests 30% more.
  // Ada accepts Dave's grant: existing (A=70, G=30) diluted to 70 total,
  // Dave gets 30. A: floor(70*70/100)=49, G: floor(30*70/100)=21.
  // 49+21=70, remainder 0. Total: 49+21+30=100.
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantDave.grantId, idempotencyKey: 'ada-accept-dave', occurredAt: T0
  });

  // Grace must also consent before Dave's grant can finalize.
  await acceptOwnershipGrant({
    db, actor: GRACE, grantId: grantDave.grantId, idempotencyKey: 'grace-accept-dave', occurredAt: T0
  });
  const owners = getOwners(db, ventureId);
  assert.deepEqual(owners, [
    { memberId: 'ada', share: 49 },
    { memberId: 'dave', share: 30 },
    { memberId: 'grace', share: 21 }
  ]);
  assert.equal(totalShares(db, ventureId), 100);
  assert.equal(count(db, 'ownership_grant_outcomes'), 2);
  assert.equal(count(db, 'equity_contributions'), 2);
});

test('unanimous consent required: all owners must accept before finalization', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  // Grace joins first (Ada is sole owner).
  const grantGrace = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 100, requestedShare: 20,
    idempotencyKey: 'grace-join-unanimous', occurredAt: T0
  });
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantGrace.grantId, idempotencyKey: 'ada-accept-grace-u', occurredAt: T0
  });
  // Now A=80, G=20.

  // Dave requests to join.
  const grantDave = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'dave-join-unanimous', occurredAt: T0
  });

  // Only Ada accepts - Grace hasn't yet. Grant should NOT finalize.
  const partial = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantDave.grantId, idempotencyKey: 'ada-accept-dave-u', occurredAt: T0
  });
  assert.equal(partial.status, 'consent_recorded');
  assert.equal(partial.grantStatus, 'pending');

  // Ownership unchanged: still A=80, G=20.
  assert.deepEqual(getOwners(db, ventureId), [
    { memberId: 'ada', share: 80 },
    { memberId: 'grace', share: 20 }
  ]);
  assert.equal(count(db, 'journal_entries'), 4, 'no new journal entry yet (3 funding + 1 grace acceptance)');

  // Now Grace accepts too.
  const finalized = await acceptOwnershipGrant({
    db, actor: GRACE, grantId: grantDave.grantId, idempotencyKey: 'grace-accept-dave-u', occurredAt: T0
  });
  assert.equal(finalized.status, 'accepted');

  // Now A, G diluted, D added. Total must be 100.
  const owners = getOwners(db, ventureId);
  assert.equal(owners.reduce((sum, o) => sum + o.share, 0), 100);
  assert.equal(owners.find((o) => o.memberId === 'dave').share, 10);
});

test('replay/conflict: grant request idempotency', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  const first = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-replay', occurredAt: T0
  });
  assert.equal(first.status, 'pending');

  // Exact replay returns duplicate.
  const replay = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-replay', occurredAt: T1
  });
  assert.equal(replay.status, 'duplicate');
  assert.equal(replay.grantId, first.grantId);
  assert.equal(count(db, 'ownership_grants'), 1);

  // Changed payload conflicts.
  await assert.rejects(
    () => requestOwnershipGrant({
      db, actor: GRACE, ventureId, amount: 999, requestedShare: 10,
      idempotencyKey: 'grace-replay', occurredAt: T0
    }),
    /idempotency_conflict/
  );
});

test('replay/conflict: acceptance posting idempotency', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-replay-accept', occurredAt: T0
  });

  const first = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-replay', occurredAt: T0
  });
  assert.equal(first.status, 'accepted');

  // Replay returns duplicate.
  const replay = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-replay', occurredAt: T1
  });
  assert.equal(replay.status, 'duplicate');
  assert.equal(replay.grantStatus, 'accepted');

  // Ownership unchanged after replay.
  assert.deepEqual(getOwners(db, ventureId), [
    { memberId: 'ada', share: 90 },
    { memberId: 'grace', share: 10 }
  ]);
  assert.equal(count(db, 'equity_contributions'), 1);
});

test('creation idempotency: server-generated venture IDs', async (t) => {
  const db = await createFixtureDb(t);

  const first = await createVenture({
    db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-v1', occurredAt: T0
  });
  assert.equal(first.operation, 'created');
  assert.match(first.ventureId, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, 'server generates a UUID');

  // Replay with same key returns existing venture.
  const replay = await createVenture({
    db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-v1', occurredAt: T1
  });
  assert.equal(replay.operation, 'duplicate');
  assert.equal(replay.ventureId, first.ventureId);
  assert.equal(count(db, 'ventures'), 1);

  // Client-supplied ID is ignored; server always generates.
  const second = await createVenture({
    db, actor: ADA, input: validVentureInput({ id: 'client-supplied-id' }), occurredAt: T0
  });
  assert.notEqual(second.ventureId, 'client-supplied-id', 'client ID is ignored');
});

test('creation replay returns current ownership after dilution', async (t) => {
  const db = await createFixtureDb(t);
  const first = await createVenture({
    db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-current-owners', occurredAt: T0
  });
  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId: first.ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'current-owner-join', occurredAt: T0
  });
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'current-owner-accept', occurredAt: T0
  });
  const replay = await createVenture({
    db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-current-owners', occurredAt: T1
  });
  assert.equal(replay.operation, 'duplicate');
  assert.deepEqual(replay.ownership, getOwners(db, first.ventureId));
});

test('pro-rata distributions after dilution', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  // Fund the venture with cash.
  await fund(db, accountId('venture', ventureId, 'cash'), 1000, 'fund-venture-cash');

  // Grace joins at 10%, Ada diluted to 90%.
  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-join-dist', occurredAt: T0
  });
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-dist', occurredAt: T0
  });

  // Now A=90, G=10. Distribute 100 Orbs.
  const result = await recordDistribution({
    db, actor: ADA, ventureId, amount: 100,
    idempotencyKey: 'dist-after-dilution', occurredAt: T0
  });
  assert.equal(result.status, 'posted');
  assert.deepEqual(result.payouts, [
    { memberId: 'ada', amount: 90 },
    { memberId: 'grace', amount: 10 }
  ]);

  // Verify cash movements.
  assert.equal(cashBalance(db, accountId('member', 'ada', 'member-cash')), 1090); // 1000 + 90
  assert.equal(cashBalance(db, accountId('member', 'grace', 'member-cash')), 210); // 500 - 300 + 10
});

test('migration preservation: pre-0013 rows untouched', async (t) => {
  // Create a DB with migrations up to 0012 (no 0013).
  const db = createNodeSqliteDb({
    migrations: ALL_MIGRATIONS.filter((m) => m !== '0013_sandbox_ownership_consent.sql')
  });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES ('season-1', 'Test', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES ('ada', 'Ada', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES ('m-ada', 'ada', 'season-1', 'member', 'active');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category) VALUES
      ('${ORB_CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Control', 'equity');
    INSERT INTO ventures (id, season_id, name, sector, borough, offer, price, unit_cost, status, created_at)
      VALUES ('v-legacy', 'season-1', 'Legacy Venture', 'food', 'queens', 'Food', 50, 20, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('v-legacy', 'ada', 100);
    INSERT INTO equity_contributions (id, venture_id, season_id, investor_id, amount, ownership_share, idempotency_key, created_at)
      VALUES ('eq-legacy', 'v-legacy', 'season-1', 'ada', 500, 100, 'legacy-equity', '${T0}');
  `);
  t.after(() => db.sqlite.close());

  const ownersBefore = db.all('SELECT * FROM venture_owners').map((r) => ({ ...r }));
  const venturesBefore = db.all('SELECT * FROM ventures').map((r) => ({ ...r }));
  const contributionsBefore = db.all('SELECT * FROM equity_contributions').map((r) => ({ ...r }));

  // Apply migration 0013.
  const { loadMigration } = await import('./sandbox-test-db.mjs');
  db.sqlite.exec(loadMigration('0013_sandbox_ownership_consent.sql'));

  // All pre-existing rows are preserved.
  assert.deepEqual(db.all('SELECT * FROM venture_owners').map((r) => ({ ...r })), ownersBefore);
  assert.deepEqual(db.all('SELECT * FROM ventures').map((r) => ({ ...r })), venturesBefore);
  assert.deepEqual(db.all('SELECT * FROM equity_contributions').map((r) => ({ ...r })), contributionsBefore);

  // New tables exist.
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
  assert.ok(tables.has('ownership_grants'));
  assert.ok(tables.has('ownership_grant_consents'));
  assert.ok(tables.has('ownership_grant_outcomes'));

  // Immutable triggers exist.
  const triggers = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'trigger'").map((r) => r.name));
  assert.ok(triggers.has('ownership_grants_immutable_update'));
  assert.ok(triggers.has('ownership_grant_consents_immutable_update'));
  assert.ok(triggers.has('ownership_grant_outcomes_immutable_update'));
});

test('immutable triggers prevent UPDATE/DELETE on grant tables', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;

  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-immutable', occurredAt: T0
  });

  assert.throws(
    () => db.sqlite.exec(`UPDATE ownership_grants SET amount = 999 WHERE id = '${grant.grantId}'`),
    /immutable/
  );
  assert.throws(
    () => db.sqlite.exec(`DELETE FROM ownership_grants WHERE id = '${grant.grantId}'`),
    /immutable/
  );
});

test('UI-independent service behavior: grant request posts no money, accept posts atomically', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;
  const entriesBefore = count(db, 'journal_entries');

  // Request: no journal entries, no ownership change, no equity contribution.
  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 10,
    idempotencyKey: 'grace-ui-independent', occurredAt: T0
  });
  assert.equal(count(db, 'journal_entries'), entriesBefore);
  assert.equal(count(db, 'equity_contributions'), 0);
  assert.deepEqual(getOwners(db, ventureId), [{ memberId: 'ada', share: 100 }]);

  // Accept: exactly one new journal entry, one equity contribution, ownership changed.
  const accepted = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-ui', occurredAt: T0
  });
  assert.equal(accepted.status, 'accepted');
  assert.equal(count(db, 'journal_entries'), entriesBefore + 1);
  assert.equal(count(db, 'equity_contributions'), 1);
  assert.deepEqual(getOwners(db, ventureId), [
    { memberId: 'ada', share: 90 },
    { memberId: 'grace', share: 10 }
  ]);
});

test('creation idempotency compares canonical payload, actor, and season', async (t) => {
  const db = await createFixtureDb(t);
  const first = await createVenture({
    db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-canonical', occurredAt: T0
  });
  assert.equal(first.operation, 'created');
  assert.ok(!first.ventureId.includes('create-canonical'), 'venture ID is not derived from the key');

  const replay = await createVenture({
    db, actor: ADA, input: validVentureInput({ id: 'ignored-client-id' }), idempotencyKey: 'create-canonical', occurredAt: T1
  });
  assert.equal(replay.operation, 'duplicate');
  assert.equal(replay.ventureId, first.ventureId);

  await assert.rejects(
    () => createVenture({
      db, actor: ADA, input: validVentureInput({ name: 'Changed name' }), idempotencyKey: 'create-canonical', occurredAt: T0
    }),
    /idempotency_conflict/
  );
  await assert.rejects(
    () => createVenture({
      db, actor: GRACE, input: validVentureInput(), idempotencyKey: 'create-canonical', occurredAt: T0
    }),
    /idempotency_conflict/
  );

  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES ('season-2', 'Other', 'active', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES ('m-ada-2', 'ada', 'season-2', 'member', 'active');
  `);
  await assert.rejects(
    () => createVenture({
      db, actor: ADA, input: validVentureInput({ seasonId: 'season-2' }), idempotencyKey: 'create-canonical', occurredAt: T0
    }),
    /idempotency_conflict/
  );
  assert.equal(count(db, 'ventures'), 1);
  assert.equal(count(db, 'venture_creation_requests'), 1);
});

test('concurrent identical creation has one winner and exact replay', async (t) => {
  const db = await createFixtureDb(t);
  const results = await Promise.allSettled([
    createVenture({ db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-race', occurredAt: T0 }),
    createVenture({ db, actor: ADA, input: validVentureInput(), idempotencyKey: 'create-race', occurredAt: T1 })
  ]);
  assert.ok(results.every((result) => result.status === 'fulfilled'), JSON.stringify(results));
  assert.deepEqual(results.map((result) => result.value.operation).sort(), ['created', 'duplicate']);
  assert.equal(results[0].value.ventureId, results[1].value.ventureId);
  assert.equal(count(db, 'ventures'), 1);
  assert.equal(count(db, 'venture_creation_requests'), 1);
});

test('concurrent creation with changed payload cannot duplicate or misclassify', async (t) => {
  const db = await createFixtureDb(t);
  const results = await Promise.allSettled([
    createVenture({ db, actor: ADA, input: validVentureInput({ name: 'First' }), idempotencyKey: 'create-race-conflict', occurredAt: T0 }),
    createVenture({ db, actor: ADA, input: validVentureInput({ name: 'Second' }), idempotencyKey: 'create-race-conflict', occurredAt: T0 })
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.ok(rejected, 'changed concurrent payload must conflict');
  assert.match(rejected.reason.message, /idempotency_conflict/);
  assert.equal(count(db, 'ventures'), 1);
  assert.equal(count(db, 'venture_creation_requests'), 1);
});

async function createTwoOwnerVenture(db) {
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  db.sqlite.exec(`
    DELETE FROM venture_owners WHERE venture_id = '${created.ventureId}';
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES
      ('${created.ventureId}', 'ada', 50), ('${created.ventureId}', 'grace', 50);
  `);
  return created.ventureId;
}

test('two-owner concurrent acceptance finalizes exactly once', async (t) => {
  const db = await createFixtureDb(t);
  const ventureId = await createTwoOwnerVenture(db);
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'dave-concurrent-join', occurredAt: T0
  });
  const entriesBefore = count(db, 'journal_entries');
  const results = await Promise.allSettled([
    acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'race-ada', occurredAt: T0 }),
    acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'race-grace', occurredAt: T0 })
  ]);
  assert.ok(results.every((result) => result.status === 'fulfilled'), JSON.stringify(results));
  assert.equal(count(db, 'ownership_grant_outcomes'), 1);
  assert.equal(count(db, 'equity_contributions'), 1);
  assert.equal(count(db, 'journal_entries'), entriesBefore + 1);
  assert.deepEqual(getOwners(db, ventureId), [
    { memberId: 'ada', share: 45 },
    { memberId: 'dave', share: 10 },
    { memberId: 'grace', share: 45 }
  ]);
  assert.equal(totalShares(db, ventureId), 100);

  const replays = await Promise.all([
    acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'race-ada', occurredAt: T1 }),
    acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'race-grace', occurredAt: T1 })
  ]);
  assert.ok(replays.every((result) => result.status === 'duplicate'));
  assert.equal(count(db, 'journal_entries'), entriesBefore + 1);
  assert.equal(count(db, 'equity_contributions'), 1);
});

test('already-recorded consent can trigger finalization after a stale read', async (t) => {
  const db = await createFixtureDb(t);
  const ventureId = await createTwoOwnerVenture(db);
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'dave-stale-join', occurredAt: T0
  });
  const first = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'stale-ada', occurredAt: T0
  });
  assert.equal(first.status, 'consent_recorded');
  // Simulate the other owner's concurrent consent having committed while the
  // first request was in flight. Replaying Ada's consent must now finalize.
  db.sqlite.exec(`
    INSERT INTO ownership_grant_consents (grant_id, owner_id, decision, created_at)
    VALUES ('${grant.grantId}', 'grace', 'accepted', '${T0}');
  `);
  const finalized = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'stale-ada', occurredAt: T1
  });
  assert.equal(finalized.status, 'accepted');
  assert.equal(count(db, 'ownership_grant_outcomes'), 1);
  assert.equal(count(db, 'equity_contributions'), 1);
  assert.equal(totalShares(db, ventureId), 100);
});

test('requestedShare 100 removes prior owners and preserves distribution', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;
  const grant = await requestOwnershipGrant({
    db, actor: GRACE, ventureId, amount: 300, requestedShare: 100,
    idempotencyKey: 'grace-full-join', occurredAt: T0
  });
  const accepted = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-full-accept', occurredAt: T0
  });
  assert.equal(accepted.status, 'accepted');
  assert.deepEqual(getOwners(db, ventureId), [{ memberId: 'grace', share: 100 }]);
  assert.equal(totalShares(db, ventureId), 100);
  assert.equal(count(db, 'equity_contributions'), 1);

  const distribution = await recordDistribution({
    db, actor: GRACE, ventureId, amount: 100, idempotencyKey: 'full-dilution-dist', occurredAt: T0
  });
  assert.equal(distribution.status, 'posted');
  assert.deepEqual(distribution.payouts, [{ memberId: 'grace', amount: 100 }]);

  // The diluted-out creator can still replay their own acceptance without a
  // second posting, despite no longer being a current owner.
  const replay = await acceptOwnershipGrant({
    db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-full-accept', occurredAt: T1
  });
  assert.equal(replay.status, 'duplicate');
  assert.equal(count(db, 'equity_contributions'), 1);
});

test('zero-share dilution deletes only fully diluted owners and preserves pro-rata distribution', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const ventureId = created.ventureId;
  db.sqlite.exec(`
    DELETE FROM venture_owners WHERE venture_id = '${ventureId}';
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES
      ('${ventureId}', 'ada', 1), ('${ventureId}', 'grace', 1);
  `);
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 99,
    idempotencyKey: 'dave-zero-share-join', occurredAt: T0
  });
  await acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'zero-ada', occurredAt: T0 });
  await acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'zero-grace', occurredAt: T0 });
  assert.deepEqual(getOwners(db, ventureId), [
    { memberId: 'ada', share: 1 },
    { memberId: 'dave', share: 99 }
  ]);
  assert.equal(totalShares(db, ventureId), 100);

  const distribution = await recordDistribution({
    db, actor: DAVE, ventureId, amount: 100, idempotencyKey: 'zero-share-dist', occurredAt: T0
  });
  assert.equal(distribution.status, 'posted');
  assert.deepEqual(distribution.payouts, [
    { memberId: 'ada', amount: 1 },
    { memberId: 'dave', amount: 99 }
  ]);
});

test('two-owner concurrent acceptance with a shared key has one clean winner', async (t) => {
  const db = await createFixtureDb(t);
  const ventureId = await createTwoOwnerVenture(db);
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'dave-shared-race-join', occurredAt: T0
  });
  const results = await Promise.allSettled([
    acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'shared-race', occurredAt: T0 }),
    acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'shared-race', occurredAt: T0 })
  ]);
  assert.ok(results.every((result) => result.status === 'fulfilled'), JSON.stringify(results));
  assert.equal(count(db, 'ownership_grant_outcomes'), 1);
  assert.equal(count(db, 'equity_contributions'), 1);
  assert.equal(totalShares(db, ventureId), 100);
});

test('concurrent grant requests replay one stored grant', async (t) => {
  const db = await createFixtureDb(t);
  const created = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  const results = await Promise.allSettled([
    requestOwnershipGrant({
      db, actor: GRACE, ventureId: created.ventureId, amount: 100, requestedShare: 10,
      idempotencyKey: 'grant-request-race', occurredAt: T0
    }),
    requestOwnershipGrant({
      db, actor: GRACE, ventureId: created.ventureId, amount: 100, requestedShare: 10,
      idempotencyKey: 'grant-request-race', occurredAt: T1
    })
  ]);
  assert.ok(results.every((result) => result.status === 'fulfilled'), JSON.stringify(results));
  assert.deepEqual(results.map((result) => result.value.status).sort(), ['duplicate', 'pending']);
  assert.equal(results[0].value.grantId, results[1].value.grantId);
  assert.equal(count(db, 'ownership_grants'), 1);
});

test('accepted grant replay with a reused key by another owner conflicts', async (t) => {
  const db = await createFixtureDb(t);
  const ventureId = await createTwoOwnerVenture(db);
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId, amount: 100, requestedShare: 10,
    idempotencyKey: 'dave-replay-conflict-join', occurredAt: T0
  });
  await acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'replay-ada', occurredAt: T0 });
  await acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'replay-grace', occurredAt: T0 });
  await assert.rejects(
    () => acceptOwnershipGrant({
      db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'replay-grace', occurredAt: T1
    }),
    /idempotency_conflict/
  );
  assert.equal(count(db, 'ownership_grant_outcomes'), 1);
  assert.equal(count(db, 'equity_contributions'), 1);
});
