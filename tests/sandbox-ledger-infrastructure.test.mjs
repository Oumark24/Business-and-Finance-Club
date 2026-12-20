import assert from 'node:assert/strict';
import test from 'node:test';

import {
  postJournalEntries,
  postJournalEntry,
  rebuildBalanceCache,
  reconcileBalanceCache
} from '../src/sandbox/server/ledger-service.js';
import { reverseJournalEntry } from '../src/sandbox/server/reversal-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const CASH = 'acc-cash';
const CONTROL = 'acc-control';
const OTHER_CASH = 'acc-other-cash';

function fixture(t, { migrations = ['0001_sandbox_core.sql'] } = {}) {
  const db = createNodeSqliteDb({ migrations });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES
      ('season-1', 'One', 'active', '${T0}'),
      ('season-2', 'Two', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('member-1', 'Ada', '${T0}'), ('steward-1', 'Line', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('m-1', 'member-1', 'season-1', 'member'),
      ('m-steward', 'steward-1', 'season-1', 'steward');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('${CASH}', 'season-1', 'member', 'member-1', 'member-cash', 'Cash', 'asset', 'cash'),
      ('${CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Control', 'equity', 'currency_control'),
      ('${OTHER_CASH}', 'season-2', 'member', 'member-1', 'member-cash', 'Other cash', 'asset', 'cash');
  `);
  t.after(() => db.sqlite.close());
  return db;
}

function entry(id, key, amount = 100, accountId = CASH) {
  return {
    id,
    seasonId: 'season-1',
    idempotencyKey: key,
    memo: `Entry ${id}`,
    occurredAt: T0,
    lines: [
      { accountId, debit: amount, credit: 0 },
      { accountId: CONTROL, debit: 0, credit: amount }
    ]
  };
}

test('multi-entry posting and companion metadata commit or roll back together', async (t) => {
  const db = fixture(t);
  const first = entry('entry-1', 'key-1', 100);
  const second = entry('entry-2', 'key-2', 40);
  await assert.rejects(() => postJournalEntries(db, [first, second], {
    additionalStatements: [{ sql: 'INSERT INTO table_that_does_not_exist VALUES (?)', params: [1] }]
  }));
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 0);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_lines')[0].n, 0);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM balance_cache')[0].n, 0);

  const result = await postJournalEntries(db, [first, second]);
  assert.equal(result.status, 'posted');
  assert.deepEqual(result.entryIds, ['entry-1', 'entry-2']);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 2);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_lines')[0].n, 4);
});

test('posting rejects an account from another season without partial writes', async (t) => {
  const db = fixture(t);
  const invalid = entry('entry-cross-season', 'key-cross-season', 100, OTHER_CASH);
  await assert.rejects(() => postJournalEntry(db, invalid), /another season/);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 0);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM balance_cache')[0].n, 0);
});

test('balance cache rebuild reconciles to immutable journal lines', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-cache', 'key-cache', 100));
  db.sqlite.exec(`UPDATE balance_cache SET debit_total = 999 WHERE account_id = '${CASH}'`);
  const before = await reconcileBalanceCache(db, { seasonId: 'season-1' });
  assert.equal(before.reconciled, false);
  assert.equal(before.mismatches.length, 1);

  await rebuildBalanceCache(db, { seasonId: 'season-1' });
  const after = await reconcileBalanceCache(db, { seasonId: 'season-1' });
  assert.equal(after.reconciled, true);
  const cache = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [CASH])[0];
  assert.deepEqual({ debit: cache.debit_total, credit: cache.credit_total }, { debit: 100, credit: 0 });
});

test('idempotency key reuse with a different payload fails closed', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-original-key', 'shared-key', 100));
  await assert.rejects(() => postJournalEntry(db, entry('entry-different-payload', 'shared-key', 999)), /idempotency_conflict/);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 1);
  const lines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', ['entry-original-key']);
  assert.equal(lines[0].debit, 100);
});

test('authorized reversal preserves history and is idempotent', async (t) => {
  const db = fixture(t, { migrations: [
    '0001_sandbox_core.sql', '0002_sandbox_economy.sql', '0003_sandbox_ventures.sql',
    '0004_sandbox_research_stewardship.sql', '0005_sandbox_identity.sql',
    '0006_sandbox_auth_redemption.sql', '0007_sandbox_verification_lock.sql',
    '0008_sandbox_engine_reliability.sql', '0009_sandbox_financial_integrity.sql',
    '0010_sandbox_onboarding.sql', '0011_sandbox_audit_integrity.sql',
    '0012_sandbox_ledger_corrections.sql'
  ] });
  await postJournalEntry(db, entry('entry-original', 'key-original', 100));
  const originalBefore = db.all('SELECT * FROM journal_entries WHERE id = ?', ['entry-original'])[0];

  await assert.rejects(() => reverseJournalEntry({
    db,
    actor: { id: 'member-1', role: 'member' },
    entryId: 'entry-original',
    idempotencyKey: 'member-attempt'
  }), /steward authorization/);

  const reversed = await reverseJournalEntry({
    db,
    actor: { id: 'steward-1', role: 'steward' },
    entryId: 'entry-original',
    idempotencyKey: 'correction-1',
    occurredAt: T0
  });
  assert.equal(reversed.status, 'posted');
  const originalAfter = db.all('SELECT * FROM journal_entries WHERE id = ?', ['entry-original'])[0];
  assert.deepEqual(originalAfter, originalBefore);
  const reversalLines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id', [reversed.entryId]);
  assert.deepEqual(reversalLines.map((line) => ({ debit: line.debit, credit: line.credit })), [
    { debit: 0, credit: 100 },
    { debit: 100, credit: 0 }
  ]);
  assert.equal(db.all("SELECT COUNT(*) AS n FROM steward_actions WHERE action = 'journal_reversal'")[0].n, 1);
  const duplicate = await reverseJournalEntry({
    db,
    actor: { id: 'steward-1', role: 'steward' },
    entryId: 'entry-original',
    idempotencyKey: 'correction-1',
    occurredAt: T0
  });
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 2);
});
