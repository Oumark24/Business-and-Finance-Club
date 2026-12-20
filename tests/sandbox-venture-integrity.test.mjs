import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  acceptOwnershipGrant,
  recordDistribution,
  recordOperatingExpense,
  recordRestock,
  recordSale,
  requestOwnershipGrant
} from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = { id: 'ada', role: 'member' };
const GRACE = { id: 'grace', role: 'member' };
const DAVE = { id: 'dave', role: 'member' };
const CONTROL = 'acc:season-1:city:city-treasury:orb-control';
const accountId = (ownerType, ownerId, code) => `acc:season-1:${ownerType}:${ownerId}:${code}`;

async function fixture(t) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0009_sandbox_financial_integrity.sql', '0012_sandbox_ledger_corrections.sql', '0013_sandbox_ownership_consent.sql']
  });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES ('season-1', 'Test', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('ada', 'Ada', '${T0}'), ('grace', 'Grace', '${T0}'), ('dave', 'Dave', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('m-ada', 'ada', 'season-1', 'member'), ('m-grace', 'grace', 'season-1', 'member'),
      ('m-dave', 'dave', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('${CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Control', 'equity', 'currency_control'),
      ('${accountId('member', 'ada', 'member-cash')}', 'season-1', 'member', 'ada', 'member-cash', 'Ada Cash', 'asset', 'cash'),
      ('${accountId('member', 'grace', 'member-cash')}', 'season-1', 'member', 'grace', 'member-cash', 'Grace Cash', 'asset', 'cash'),
      ('${accountId('member', 'dave', 'member-cash')}', 'season-1', 'member', 'dave', 'member-cash', 'Dave Cash', 'asset', 'cash'),
      ('${accountId('venture', 'v1', 'cash')}', 'season-1', 'venture', 'v1', 'cash', 'Venture Cash', 'asset', 'cash'),
      ('${accountId('venture', 'v1', 'inventory')}', 'season-1', 'venture', 'v1', 'inventory', 'Inventory', 'asset', 'inventory');
    INSERT INTO ventures (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
      VALUES ('v1', 'season-1', 'Test Venture', 'food', 'queens', 'Food', 100, 40, 0, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('v1', 'ada', 50), ('v1', 'grace', 30);
  `);
  t.after(() => db.sqlite.close());
  for (const [member, amount] of [['ada', 1000], ['grace', 500], ['dave', 500]]) {
    await postJournalEntry(db, {
      id: `entry:fund-${member}`, seasonId: 'season-1', idempotencyKey: `fund-${member}`,
      memo: 'Fixture funding', occurredAt: T0,
      lines: [
        { accountId: accountId('member', member, 'member-cash'), debit: amount, credit: 0 },
        { accountId: CONTROL, debit: 0, credit: amount }
      ]
    });
  }
  for (const [code, amount] of [['cash', 1000], ['inventory', 100]]) {
    await postJournalEntry(db, {
      id: `entry:fund-venture-${code}`, seasonId: 'season-1', idempotencyKey: `fund-venture-${code}`,
      memo: 'Fixture venture funding', occurredAt: T0,
      lines: [
        { accountId: accountId('venture', 'v1', code), debit: amount, credit: 0 },
        { accountId: CONTROL, debit: 0, credit: amount }
      ]
    });
  }
  return db;
}

function balance(db, id) {
  const row = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [id])[0];
  return row ? row.debit_total - row.credit_total : 0;
}

function creditBalance(db, id) {
  const row = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [id])[0];
  return row ? row.credit_total - row.debit_total : 0;
}

function count(db, table) {
  return db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
}

test('sale metadata failure rolls back sale, COGS, and all balance changes', async (t) => {
  const db = await fixture(t);
  db.sqlite.exec(`CREATE TRIGGER fail_sale_metadata BEFORE INSERT ON venture_sales
    WHEN NEW.idempotency_key = 'fail-sale'
    BEGIN SELECT RAISE(ABORT, 'forced sale metadata failure'); END;`);
  const entriesBefore = count(db, 'journal_entries');
  const cashBefore = balance(db, accountId('member', 'ada', 'member-cash'));
  const inventoryBefore = balance(db, accountId('venture', 'v1', 'inventory'));
  await assert.rejects(() => recordSale({
    db, actor: ADA, ventureId: 'v1', quantity: 1, idempotencyKey: 'fail-sale', occurredAt: T0
  }), /forced sale metadata failure/);
  assert.equal(count(db, 'journal_entries'), entriesBefore);
  assert.equal(count(db, 'venture_sales'), 0);
  assert.equal(balance(db, accountId('member', 'ada', 'member-cash')), cashBefore);
  assert.equal(balance(db, accountId('venture', 'v1', 'inventory')), inventoryBefore);
});

test('restock and operating expenses are ledger-backed and idempotent', async (t) => {
  const db = await fixture(t);
  const first = await recordRestock({ db, actor: ADA, ventureId: 'v1', amount: 100, idempotencyKey: 'restock-1', occurredAt: T0 });
  assert.equal(first.status, 'posted');
  const duplicate = await recordRestock({ db, actor: ADA, ventureId: 'v1', amount: 100, idempotencyKey: 'restock-1', occurredAt: T0 });
  assert.equal(duplicate.status, 'duplicate');
  const expense = await recordOperatingExpense({ db, actor: ADA, ventureId: 'v1', amount: 25, category: 'rent', memo: 'Rent', idempotencyKey: 'expense-1', occurredAt: T0 });
  assert.equal(expense.status, 'posted');
  assert.equal(count(db, 'venture_restocks'), 1);
  assert.equal(count(db, 'venture_expenses'), 1);
  assert.equal(balance(db, accountId('venture', 'v1', 'inventory')), 200);
  assert.equal(balance(db, accountId('venture', 'v1', 'cash')), 875);
  assert.equal(balance(db, accountId('venture', 'v1', 'rent-expenses')), 25);
});

test('distribution never drives investment assets negative and distinguishes earnings', async (t) => {
  const db = await fixture(t);
  // Dave joins at 20% via grant consent (both current owners must accept).
  const grant = await requestOwnershipGrant({
    db, actor: DAVE, ventureId: 'v1', amount: 300, requestedShare: 20,
    idempotencyKey: 'equity-dave', occurredAt: T0
  });
  await acceptOwnershipGrant({ db, actor: ADA, grantId: grant.grantId, idempotencyKey: 'ada-accept-dave-i', occurredAt: T0 });
  await acceptOwnershipGrant({ db, actor: GRACE, grantId: grant.grantId, idempotencyKey: 'grace-accept-dave-i', occurredAt: T0 });
  const result = await recordDistribution({ db, actor: ADA, ventureId: 'v1', amount: 100, idempotencyKey: 'distribution-1', occurredAt: T0 });
  assert.equal(result.status, 'posted');
  assert.ok(balance(db, accountId('member', 'dave', 'investment-v1')) >= 0);
  assert.equal(balance(db, accountId('member', 'dave', 'investment-v1')), 280);
  assert.equal(creditBalance(db, accountId('member', 'ada', 'distribution-income')), 50);
  assert.equal(creditBalance(db, accountId('member', 'grace', 'distribution-income')), 30);
  for (const entry of db.all('SELECT id FROM journal_entries')) {
    const lines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [entry.id]);
    assert.equal(lines.reduce((sum, line) => sum + line.debit, 0), lines.reduce((sum, line) => sum + line.credit, 0));
  }
});

test('ownership cap and dilution remain exact during sequential grant acceptances', async (t) => {
  const db = await fixture(t);
  // Start at 50% (ada), remove grace to simplify.
  db.sqlite.exec('DELETE FROM venture_owners WHERE member_id = \'grace\'');

  // Grace and Dave both request to join at 30% each.
  const grantGrace = await requestOwnershipGrant({
    db, actor: GRACE, ventureId: 'v1', amount: 100, requestedShare: 30,
    idempotencyKey: 'race-grace', occurredAt: T0
  });
  const grantDave = await requestOwnershipGrant({
    db, actor: DAVE, ventureId: 'v1', amount: 100, requestedShare: 30,
    idempotencyKey: 'race-dave', occurredAt: T0
  });

  // Ada accepts Grace's grant first. Now A=70, G=30 (total 100).
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantGrace.grantId, idempotencyKey: 'ada-accept-race-grace', occurredAt: T0
  });

  // Ada accepts Dave's grant. Grace is now an owner and must also consent.
  // Ada accepts first (partial), then Grace accepts (finalizes with dilution).
  await acceptOwnershipGrant({
    db, actor: ADA, grantId: grantDave.grantId, idempotencyKey: 'ada-accept-race-dave', occurredAt: T0
  });
  await acceptOwnershipGrant({
    db, actor: GRACE, grantId: grantDave.grantId, idempotencyKey: 'grace-accept-race-dave', occurredAt: T0
  });

  // Total must be exactly conserved after both accepted grants.
  const total = db.all('SELECT COALESCE(SUM(share), 0) AS total FROM venture_owners WHERE venture_id = \'v1\'')[0].total;
  assert.equal(total, 100);
  assert.deepEqual(
    db.all('SELECT member_id, share FROM venture_owners WHERE venture_id = \'v1\' ORDER BY member_id').map((row) => ({ ...row })),
    [
      { member_id: 'ada', share: 44 },
      { member_id: 'dave', share: 30 },
      { member_id: 'grace', share: 26 }
    ]
  );
  assert.equal(count(db, 'ownership_grant_outcomes'), 2);
  assert.equal(count(db, 'equity_contributions'), 2);
});
