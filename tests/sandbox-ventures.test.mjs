import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  acceptOwnershipGrant,
  createVenture,
  recordDistribution,
  recordSale,
  requestOwnershipGrant
} from '../src/sandbox/server/venture-service.js';
import { computeProRataDistribution, validateVenture } from '../src/sandbox/domain/ventures.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const ADA = { id: 'ada', role: 'member' };
const GRACE = { id: 'grace', role: 'member' };
const DAVE = { id: 'dave', role: 'member' };
const T0 = '2026-12-19T00:00:00.000Z';

const ORB_CONTROL = 'acc:season-1:city:city-treasury:orb-control';
const accountId = (ownerType, ownerId, code) => `acc:season-1:${ownerType}:${ownerId}:${code}`;

function cacheRow(db, id) {
  return db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [id])[0];
}

function cashBalance(db, id) {
  const row = cacheRow(db, id);
  return row ? row.debit_total - row.credit_total : 0;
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

async function createFixtureDb(t) {
  const db = createNodeSqliteDb({ migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0009_sandbox_financial_integrity.sql', '0012_sandbox_ledger_corrections.sql', '0013_sandbox_ownership_consent.sql'] });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES ('season-1', 'Test Season', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('ada', 'Ada', '${T0}'), ('grace', 'Grace', '${T0}'), ('dave', 'Dave', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('m-ada', 'ada', 'season-1', 'member'),
      ('m-grace', 'grace', 'season-1', 'member'),
      ('m-dave', 'dave', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('${ORB_CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity', 'other'),
      ('${accountId('member', 'ada', 'member-cash')}', 'season-1', 'member', 'ada', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('${accountId('member', 'grace', 'member-cash')}', 'season-1', 'member', 'grace', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('${accountId('member', 'dave', 'member-cash')}', 'season-1', 'member', 'dave', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('${accountId('venture', 'v1', 'cash')}', 'season-1', 'venture', 'v1', 'cash', 'Venture Cash', 'asset', 'cash'),
      ('${accountId('venture', 'v1', 'inventory')}', 'season-1', 'venture', 'v1', 'inventory', 'Inventory', 'asset', 'inventory');
    INSERT INTO ventures (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
      VALUES ('v1', 'season-1', 'Ada’s Bagels', 'food', 'queens', 'Bagel sandwiches', 100, 40, 0, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES
      ('v1', 'ada', 50), ('v1', 'grace', 30);
  `);
  t.after(() => db.sqlite.close());
  await fund(db, accountId('member', 'ada', 'member-cash'), 1000, 'fund-ada');
  await fund(db, accountId('member', 'grace', 'member-cash'), 500, 'fund-grace');
  await fund(db, accountId('member', 'dave', 'member-cash'), 500, 'fund-dave');
  await fund(db, accountId('venture', 'v1', 'cash'), 1000, 'fund-venture-cash');
  await fund(db, accountId('venture', 'v1', 'inventory'), 100, 'fund-venture-inventory');
  return db;
}

function count(db, table) {
  return db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
}

const validVentureInput = () => ({
  id: 'v2',
  seasonId: 'season-1',
  name: 'Queens Tacos',
  sector: 'food',
  borough: 'queens',
  offer: 'Tacos',
  price: 50,
  unitCost: 20,
  operatingCosts: 10,
  status: 'draft',
  ownership: [{ memberId: 'ada', share: 100 }]
});

test('validateVenture returns a bounded normalized model and rejects invalid input', () => {
  const model = validateVenture(validVentureInput());
  assert.equal(model.name, 'Queens Tacos');
  assert.equal(model.price, 50);
  assert.deepEqual(model.ownership, [{ memberId: 'ada', share: 100 }]);

  assert.throws(() => validateVenture({ ...validVentureInput(), sector: 'crypto' }), RangeError);
  assert.throws(() => validateVenture({ ...validVentureInput(), borough: 'moon' }), RangeError);
  assert.throws(() => validateVenture({ ...validVentureInput(), price: -5 }), RangeError);
  assert.throws(() => validateVenture({ ...validVentureInput(), price: 10.5 }), RangeError);
  assert.throws(() => validateVenture({ ...validVentureInput(), name: '' }), TypeError);
  assert.throws(() => validateVenture({ ...validVentureInput(), ownership: [] }), TypeError);
  assert.throws(
    () => validateVenture({ ...validVentureInput(), ownership: [{ memberId: 'ada', share: 60 }, { memberId: 'grace', share: 60 }] }),
    RangeError
  );
  assert.throws(
    () => validateVenture({ ...validVentureInput(), ownership: [{ memberId: 'ada', share: 0 }] }),
    RangeError
  );
});

test('computeProRataDistribution conserves every Orb', () => {
  assert.deepEqual(
    computeProRataDistribution(100, [
      { memberId: 'ada', share: 50 },
      { memberId: 'grace', share: 30 },
      { memberId: 'dave', share: 20 }
    ]),
    [
      { memberId: 'ada', amount: 50 },
      { memberId: 'grace', amount: 30 },
      { memberId: 'dave', amount: 20 }
    ]
  );
  // Remainder goes to the largest share (ties broken by memberId).
  const remainder = computeProRataDistribution(101, [
    { memberId: 'ada', share: 50 },
    { memberId: 'grace', share: 50 }
  ]);
  assert.equal(remainder.reduce((sum, payout) => sum + payout.amount, 0), 101);
  assert.deepEqual(remainder, [
    { memberId: 'ada', amount: 51 },
    { memberId: 'grace', amount: 50 }
  ]);
});

test('venture sale posts payer and venture entries', async (t) => {
  const db = await createFixtureDb(t);
  const result = await recordSale({
    db,
    actor: ADA,
    ventureId: 'v1',
    quantity: 2,
    idempotencyKey: 'sale-ada-2',
    occurredAt: T0
  });
  assert.equal(result.status, 'posted');
  assert.equal(result.amount, 200);
  assert.equal(result.cogs, 80);

  assert.equal(cashBalance(db, accountId('venture', 'v1', 'cash')), 1200, 'venture receives 200');
  assert.equal(cacheRow(db, accountId('venture', 'v1', 'revenue')).credit_total, 200, 'sale is revenue');
  assert.equal(cashBalance(db, accountId('member', 'ada', 'member-cash')), 800, 'payer cash decreases');
  assert.equal(cacheRow(db, accountId('member', 'ada', 'purchases')).debit_total, 200);
  assert.equal(cashBalance(db, accountId('venture', 'v1', 'inventory')), 20, 'inventory decreases by COGS');
  assert.equal(cacheRow(db, accountId('venture', 'v1', 'cogs')).debit_total, 80);
  assert.equal(count(db, 'venture_sales'), 1);

  // Every posted entry balances exactly.
  const entries = db.all('SELECT id FROM journal_entries');
  for (const entry of entries) {
    const lines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [entry.id]);
    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    assert.equal(debits, credits, `entry ${entry.id} must balance`);
  }
});

test('equity contribution via grant consent is not revenue', async (t) => {
  const db = await createFixtureDb(t);
  // Dave requests to join v1 (owners: ada 50, grace 30) at 20%.
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId: 'v1', amount: 300, requestedShare: 20,
    idempotencyKey: 'equity-dave-300', occurredAt: T0
  });
  // Both current owners must consent.
  await acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-dave', occurredAt: T0 });
  const result = await acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'grace-accept-dave', occurredAt: T0 });
  assert.equal(result.status, 'accepted');

  assert.equal(cashBalance(db, accountId('member', 'dave', 'member-cash')), 200);
  assert.equal(cashBalance(db, accountId('member', 'dave', 'investment-v1')), 300, 'investor asset');
  assert.equal(cashBalance(db, accountId('venture', 'v1', 'cash')), 1300);
  assert.equal(cacheRow(db, accountId('venture', 'v1', 'contributed-capital')).credit_total, 300);
  assert.equal(
    cacheRow(db, accountId('venture', 'v1', 'revenue'))?.credit_total ?? 0,
    0,
    'equity contribution must never be revenue'
  );
  // Ownership: existing (ada 50, grace 30 = 80 total) diluted to 80% of remaining 80,
  // dave gets 20. Target existing = 80. A: floor(50*80/80)=50, G: floor(30*80/80)=30.
  // Since total existing (80) + new (20) = 100, no dilution needed.
  const owners = db
    .all('SELECT member_id, share FROM venture_owners ORDER BY member_id')
    .map((row) => ({ member_id: row.member_id, share: row.share }));
  assert.deepEqual(owners, [
    { member_id: 'ada', share: 50 },
    { member_id: 'dave', share: 20 },
    { member_id: 'grace', share: 30 }
  ]);
});

test('distribution is pro rata and cannot exceed available cash', async (t) => {
  const db = await createFixtureDb(t);
  // Dave joins at 20% via grant consent.
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId: 'v1', amount: 300, requestedShare: 20,
    idempotencyKey: 'equity-dave-300', occurredAt: T0
  });
  await acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-dave', occurredAt: T0 });
  await acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'grace-accept-dave', occurredAt: T0 });

  const result = await recordDistribution({
    db,
    actor: ADA,
    ventureId: 'v1',
    amount: 100,
    idempotencyKey: 'distribution-100',
    occurredAt: T0
  });
  assert.equal(result.status, 'posted');
  assert.deepEqual(result.payouts, [
    { memberId: 'ada', amount: 50 },
    { memberId: 'dave', amount: 20 },
    { memberId: 'grace', amount: 30 }
  ]);
  assert.equal(cashBalance(db, accountId('venture', 'v1', 'cash')), 1200, 'venture cash decreases by 100');
  assert.equal(cashBalance(db, accountId('member', 'ada', 'member-cash')), 1050, 'ada receives 50');
  assert.equal(cashBalance(db, accountId('member', 'grace', 'member-cash')), 530, 'grace receives 30');
  assert.equal(cashBalance(db, accountId('member', 'dave', 'member-cash')), 220, 'dave receives 20');

  const entriesBefore = count(db, 'journal_entries');
  await assert.rejects(
    () =>
      recordDistribution({
        db,
        actor: ADA,
        ventureId: 'v1',
        amount: 999999,
        idempotencyKey: 'distribution-too-big',
        occurredAt: T0
      }),
    /available cash/
  );
  assert.equal(count(db, 'journal_entries'), entriesBefore, 'over-cash distribution posts nothing');
});

test('invalid grant requests or negative values are rejected', async (t) => {
  const db = await createFixtureDb(t);
  const entriesBefore = count(db, 'journal_entries');

  await assert.rejects(() =>
    requestOwnershipGrant({
      db, actor: DAVE, ventureId: 'v1', amount: -100, requestedShare: 20,
      idempotencyKey: 'bad-negative', occurredAt: T0
    })
  );
  await assert.rejects(() =>
    requestOwnershipGrant({
      db, actor: DAVE, ventureId: 'v1', amount: 100, requestedShare: 0,
      idempotencyKey: 'bad-zero-share', occurredAt: T0
    })
  );
  await assert.rejects(() =>
    requestOwnershipGrant({
      db, actor: DAVE, ventureId: 'v1', amount: 100, requestedShare: 101,
      idempotencyKey: 'bad-total-share', occurredAt: T0
    }), /cannot exceed 100/);

  assert.equal(count(db, 'journal_entries'), entriesBefore, 'rejected requests post nothing');
  assert.equal(count(db, 'ownership_grants'), 0);

  // Dave is not a recorded owner in this fixture and cannot receive a
  // distribution.
  await assert.rejects(() =>
    recordDistribution({
      db, actor: DAVE, ventureId: 'v1', amount: 10,
      idempotencyKey: 'distribution-non-owner', occurredAt: T0
    }),
    /owners/
  );
  assert.equal(count(db, 'journal_entries'), entriesBefore);
});

test('duplicate sale key cannot charge either side twice', async (t) => {
  const db = await createFixtureDb(t);
  const first = await recordSale({
    db, actor: ADA, ventureId: 'v1', quantity: 2, idempotencyKey: 'sale-ada-2', occurredAt: T0
  });
  assert.equal(first.status, 'posted');
  const second = await recordSale({
    db, actor: ADA, ventureId: 'v1', quantity: 2, idempotencyKey: 'sale-ada-2', occurredAt: T0
  });
  assert.equal(second.status, 'duplicate');

  assert.equal(cashBalance(db, accountId('member', 'ada', 'member-cash')), 800, 'charged exactly once');
  assert.equal(cashBalance(db, accountId('venture', 'v1', 'cash')), 1200, 'credited exactly once');
  assert.equal(count(db, 'venture_sales'), 1);
  assert.equal(
    db.all("SELECT COUNT(*) AS n FROM journal_entries WHERE idempotency_key LIKE 'sale-ada-2%'")[0].n,
    2,
    'one sale entry plus one COGS entry'
  );
});

test('rejected sales leave no partial postings', async (t) => {
  const db = await createFixtureDb(t);
  const entriesBefore = count(db, 'journal_entries');

  // Insufficient inventory: 3 units would cost 120 COGS against 100 inventory.
  await assert.rejects(() =>
    recordSale({ db, actor: ADA, ventureId: 'v1', quantity: 3, idempotencyKey: 'sale-too-many', occurredAt: T0 })
  );
  // Insufficient member cash: 20 units cost 2000 against 1000 cash.
  await assert.rejects(() =>
    recordSale({ db, actor: ADA, ventureId: 'v1', quantity: 20, idempotencyKey: 'sale-too-expensive', occurredAt: T0 })
  );

  assert.equal(count(db, 'journal_entries'), entriesBefore);
  assert.equal(count(db, 'venture_sales'), 0);
  assert.equal(cashBalance(db, accountId('member', 'ada', 'member-cash')), 1000);
});

test('createVenture validates and provisions the venture', async (t) => {
  const db = await createFixtureDb(t);
  const result = await createVenture({ db, actor: ADA, input: validVentureInput(), occurredAt: T0 });
  assert.equal(result.operation, 'created');
  assert.ok(result.ventureId, 'server generates venture ID');
  assert.notEqual(result.ventureId, 'v2', 'client-supplied ID is ignored');
  assert.equal(result.price, 50);
  const venture = db.all('SELECT * FROM ventures WHERE id = ?', [result.ventureId])[0];
  assert.equal(venture.sector, 'food');
  const owners = db
    .all('SELECT * FROM venture_owners WHERE venture_id = ?', [result.ventureId])
    .map((row) => ({ venture_id: row.venture_id, member_id: row.member_id, share: row.share }));
  assert.deepEqual(owners, [{ venture_id: result.ventureId, member_id: 'ada', share: 100 }]);
  const accounts = db.all("SELECT code FROM accounts WHERE owner_type = 'venture' AND owner_id = ? ORDER BY code", [result.ventureId]);
  assert.deepEqual(
    accounts.map((row) => row.code),
    ['cash', 'cogs', 'contributed-capital', 'inventory', 'revenue']
  );
  await assert.rejects(() =>
    createVenture({ db, actor: ADA, input: { ...validVentureInput(), sector: 'invalid' }, occurredAt: T0 })
  );
});
