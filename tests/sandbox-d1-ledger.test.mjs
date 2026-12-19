import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = readFileSync(path.join(root, 'migrations/0001_sandbox_core.sql'), 'utf8');

// Minimal db port matching the D1-shaped contract used by the posting service:
//   batch([{ sql, params }])  -> atomic all-or-nothing execution (D1 batch semantics)
//   get(sql, params)          -> first row or undefined
function createNodeSqliteDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(schema);
  return {
    sqlite,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        for (const { sql, params = [] } of statements) {
          sqlite.prepare(sql).run(...params);
        }
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    }
  };
}

function seedCore(db) {
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at)
      VALUES ('season-1', 'Test Season', 'active', '2026-12-19T00:00:00.000Z');
    INSERT INTO members (id, alias, created_at) VALUES
      ('member-1', 'Ada', '2026-12-19T00:00:00.000Z'),
      ('member-2', 'Grace', '2026-12-19T00:00:00.000Z');
    INSERT INTO memberships (id, member_id, season_id, role)
      VALUES ('mship-1', 'member-1', 'season-1', 'member'),
             ('mship-2', 'member-2', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category) VALUES
      ('acc-treasury-cash', 'season-1', 'city', 'city-treasury', 'treasury-cash', 'Treasury Cash', 'asset'),
      ('acc-member-cash', 'season-1', 'member', 'member-1', 'member-cash', 'Member Cash', 'asset'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity');
  `);
}

function issuanceEntry(overrides = {}) {
  return {
    id: 'entry-1',
    seasonId: 'season-1',
    idempotencyKey: 'issuance-season-1-member-1-500',
    memo: 'Opening Orb issuance',
    occurredAt: '2026-12-19T00:00:00.000Z',
    lines: [
      { accountId: 'acc-member-cash', description: 'Member cash in', debit: 500, credit: 0 },
      { accountId: 'acc-orb-control', description: 'Outstanding Orbs', debit: 0, credit: 500 }
    ],
    ...overrides
  };
}

function createSeededDb(t) {
  const db = createNodeSqliteDb();
  seedCore(db);
  t.after(() => db.sqlite.close());
  return db;
}

test('posts a valid balanced entry and reconciles derived balances', async (t) => {
  const db = createSeededDb(t);
  const result = await postJournalEntry(db, issuanceEntry());
  assert.equal(result.status, 'posted');
  assert.equal(result.entryId, 'entry-1');

  assert.equal(db.all('SELECT * FROM journal_entries').length, 1);
  const lines = db.all('SELECT * FROM journal_lines ORDER BY id');
  assert.equal(lines.length, 2);
  const debitTotal = lines.reduce((sum, line) => sum + line.debit, 0);
  const creditTotal = lines.reduce((sum, line) => sum + line.credit, 0);
  assert.equal(debitTotal, 500);
  assert.equal(creditTotal, 500);

  const memberCache = db.all('SELECT * FROM balance_cache WHERE account_id = ?', ['acc-member-cash'])[0];
  assert.deepEqual(
    { debit: memberCache.debit_total, credit: memberCache.credit_total },
    { debit: 500, credit: 0 }
  );
  const controlCache = db.all('SELECT * FROM balance_cache WHERE account_id = ?', ['acc-orb-control'])[0];
  assert.deepEqual(
    { debit: controlCache.debit_total, credit: controlCache.credit_total },
    { debit: 0, credit: 500 }
  );
});

test('duplicate idempotency key does not post twice', async (t) => {
  const db = createSeededDb(t);
  await postJournalEntry(db, issuanceEntry());
  const duplicate = await postJournalEntry(db, issuanceEntry());
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.entryId, 'entry-1');

  assert.equal(db.all('SELECT * FROM journal_entries').length, 1);
  assert.equal(db.all('SELECT * FROM journal_lines').length, 2);
  const memberCache = db.all('SELECT * FROM balance_cache WHERE account_id = ?', ['acc-member-cash'])[0];
  assert.equal(memberCache.debit_total, 500, 'balance cache must not double-count a duplicate');
});

test('rejects updates and deletes to posted records', async (t) => {
  const db = createSeededDb(t);
  await postJournalEntry(db, issuanceEntry());

  assert.throws(() => db.sqlite.exec("UPDATE journal_entries SET memo = 'edited' WHERE id = 'entry-1'"), /immutable/);
  assert.throws(() => db.sqlite.exec("DELETE FROM journal_entries WHERE id = 'entry-1'"), /immutable/);
  assert.throws(() => db.sqlite.exec('UPDATE journal_lines SET debit = 1'), /immutable/);
  assert.throws(() => db.sqlite.exec('DELETE FROM journal_lines'), /immutable/);

  assert.equal(db.all('SELECT * FROM journal_entries').length, 1);
  assert.equal(db.all('SELECT * FROM journal_lines').length, 2);
});

test('a failed insertion rolls back every line and the idempotency record', async (t) => {
  const db = createSeededDb(t);
  const broken = issuanceEntry({
    lines: [
      { accountId: 'acc-member-cash', debit: 500, credit: 0 },
      { accountId: 'acc-does-not-exist', debit: 0, credit: 500 }
    ]
  });
  await assert.rejects(() => postJournalEntry(db, broken));

  assert.equal(db.all('SELECT * FROM journal_entries').length, 0, 'entry insert must roll back');
  assert.equal(db.all('SELECT * FROM journal_lines').length, 0, 'line inserts must roll back');
  assert.equal(db.all('SELECT * FROM balance_cache').length, 0, 'balance cache must roll back');
});

test('invalid entries are rejected before any write', async (t) => {
  const db = createSeededDb(t);
  const unbalanced = issuanceEntry({
    lines: [
      { accountId: 'acc-member-cash', debit: 400, credit: 0 },
      { accountId: 'acc-orb-control', debit: 0, credit: 500 }
    ]
  });
  await assert.rejects(() => postJournalEntry(db, unbalanced), /must equal credits/);

  assert.equal(db.all('SELECT * FROM journal_entries').length, 0);
  assert.equal(db.all('SELECT * FROM journal_lines').length, 0);
  assert.equal(db.all('SELECT * FROM balance_cache').length, 0);
});
