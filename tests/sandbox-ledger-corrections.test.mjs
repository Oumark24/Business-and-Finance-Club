import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry, postJournalEntries, rebuildBalanceCache, reconcileBalanceCache, verifyIdempotencyMatch } from '../src/sandbox/server/ledger-service.js';
import { reverseJournalEntry } from '../src/sandbox/server/reversal-service.js';
import { runSeasonReconciliation, repairBalanceCache, listReconciliationResults } from '../src/sandbox/server/reconciliation-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T00:00:01.000Z'; // different occurredAt for concurrency tests
const CASH = 'acc-cash';
const CONTROL = 'acc-control';
const REVENUE = 'acc-revenue';
const EXPENSE = 'acc-expense';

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

function fixture(t, { migrations = ALL_MIGRATIONS } = {}) {
  const db = createNodeSqliteDb({ migrations });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES
      ('season-1', 'One', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('member-1', 'Ada', '${T0}'), ('steward-1', 'Line', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('m-1', 'member-1', 'season-1', 'member'),
      ('m-steward', 'steward-1', 'season-1', 'steward');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('${CASH}', 'season-1', 'member', 'member-1', 'member-cash', 'Cash', 'asset', 'cash'),
      ('${CONTROL}', 'season-1', 'city', 'city-treasury', 'orb-control', 'Control', 'equity', 'currency_control'),
      ('${REVENUE}', 'season-1', 'member', 'member-1', 'revenue', 'Revenue', 'revenue', 'revenue'),
      ('${EXPENSE}', 'season-1', 'member', 'member-1', 'expenses', 'Expenses', 'expense', 'operating');
  `);
  t.after(() => db.sqlite.close());
  return db;
}

function entry(id, key, amount = 100, overrides = {}) {
  return {
    id,
    seasonId: 'season-1',
    idempotencyKey: key,
    memo: `Entry ${id}`,
    occurredAt: T0,
    lines: [
      { accountId: CASH, debit: amount, credit: 0 },
      { accountId: CONTROL, debit: 0, credit: amount }
    ],
    ...overrides
  };
}

// ---------------------------------------------------------------------------
// 1. Canonical idempotency
// ---------------------------------------------------------------------------

test('exact replay with same payload returns duplicate', async (t) => {
  const db = fixture(t);
  const e = entry('entry-1', 'key-1', 100, {
    metadata: { actorId: 'member-1', operation: 'test', entityType: 'member', entityId: 'member-1' },
    requestPayload: { operation: 'test', amount: 100 }
  });
  const first = await postJournalEntry(db, e);
  assert.equal(first.status, 'posted');

  // Replay with a different occurredAt (concurrent retry scenario) — the
  // generated timestamp must not cause a conflict.
  const replay = await postJournalEntry(db, { ...e, occurredAt: T1 });
  assert.equal(replay.status, 'duplicate');
  assert.equal(replay.entryId, 'entry-1');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 1);
});

test('changed financially meaningful field returns 409 idempotency_conflict', async (t) => {
  const db = fixture(t);
  const e = entry('entry-1', 'key-1', 100, {
    metadata: { actorId: 'member-1', operation: 'test' },
    requestPayload: { operation: 'test', amount: 100 }
  });
  await postJournalEntry(db, e);

  // Change the amount in the request payload.
  await assert.rejects(
    () => postJournalEntry(db, { ...e, requestPayload: { operation: 'test', amount: 999 } }),
    /idempotency_conflict/
  );

  // Change a line amount.
  await assert.rejects(
    () => postJournalEntry(db, entry('entry-2', 'key-1', 999)),
    /idempotency_conflict/
  );

  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 1);
});

test('operation payload cannot hide a changed journal line', async (t) => {
  const db = fixture(t);
  const original = entry('entry-1', 'key-1', 100, {
    metadata: { actorId: 'member-1', operation: 'test' },
    requestPayload: { operation: 'test', amount: 100 }
  });
  await postJournalEntry(db, original);

  const changedLine = {
    ...original,
    lines: original.lines.map((line, index) => index === 0
      ? { ...line, description: 'changed financial description' }
      : line)
  };
  await assert.rejects(() => postJournalEntry(db, changedLine), /idempotency_conflict/);
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 1);
});

test('older schema without payload table uses legacy line comparison fallback', async (t) => {
  // Use a schema WITHOUT the 0012 payload table to simulate a legacy entry.
  const db = fixture(t, { migrations: ['0001_sandbox_core.sql'] });
  // Manually insert a legacy entry (no payload record possible).
  db.sqlite.exec(`
    INSERT INTO journal_entries (id, season_id, idempotency_key, memo, occurred_at, created_at)
    VALUES ('legacy-entry', 'season-1', 'legacy-key', 'Entry legacy-entry', '${T0}', '${T0}');
    INSERT INTO journal_lines (id, entry_id, account_id, description, debit, credit)
    VALUES ('legacy-line-1', 'legacy-entry', '${CASH}', '', 100, 0),
           ('legacy-line-2', 'legacy-entry', '${CONTROL}', '', 0, 100);
  `);

  // With the older schema, verifyIdempotencyMatch falls back to direct line
  // comparison. Matching fields return duplicate; changed fields conflict.
  const matching = entry('legacy-entry', 'legacy-key', 100);
  const result = await verifyIdempotencyMatch(db, 'legacy-key', matching);
  assert.equal(result.status, 'duplicate');

  const changed = entry('legacy-entry', 'legacy-key', 999);
  const conflict = await verifyIdempotencyMatch(db, 'legacy-key', changed);
  assert.equal(conflict.status, 'idempotency_conflict');
});

test('legacy replay orders multi-line entries numerically', async (t) => {
  const db = fixture(t, { migrations: ['0001_sandbox_core.sql'] });
  const lines = Array.from({ length: 12 }, (_, index) => ({
    accountId: index % 2 === 0 ? CASH : CONTROL,
    description: `line ${index + 1}`,
    debit: index % 2 === 0 ? 10 : 0,
    credit: index % 2 === 0 ? 0 : 10
  }));
  const original = entry('entry-many-lines', 'many-lines', 60, { lines });
  await postJournalEntry(db, original);
  const replay = await postJournalEntry(db, { ...original, occurredAt: T1 });
  assert.equal(replay.status, 'duplicate');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 1);
});

test('legacy entry with payload table present but no payload record fails closed', async (t) => {
  const db = fixture(t); // full migrations including 0012
  // Manually insert a legacy entry WITHOUT a payload record.
  db.sqlite.exec(`
    INSERT INTO journal_entries (id, season_id, idempotency_key, memo, occurred_at, created_at)
    VALUES ('legacy-entry', 'season-1', 'legacy-key', 'Legacy', '${T0}', '${T0}');
    INSERT INTO journal_lines (id, entry_id, account_id, debit, credit)
    VALUES ('legacy-line-1', 'legacy-entry', '${CASH}', 100, 0),
           ('legacy-line-2', 'legacy-entry', '${CONTROL}', 0, 100);
  `);

  const result = await verifyIdempotencyMatch(db, 'legacy-key', entry('new-entry', 'legacy-key', 100));
  assert.equal(result.status, 'idempotency_conflict', 'legacy entry without payload record must fail closed');
});

test('multi-entry sale+COGS replay is consistent', async (t) => {
  const db = fixture(t);
  const sale = entry('sale-entry', 'sale-key', 200, {
    metadata: { actorId: 'member-1', operation: 'sale' },
    requestPayload: { operation: 'sale', quantity: 2, amount: 200 }
  });
  const cogs = entry('cogs-entry', 'sale-key:cogs', 80, {
    metadata: { actorId: 'member-1', operation: 'sale_cogs' },
    requestPayload: { operation: 'sale_cogs', quantity: 2, cogs: 80 }
  });

  const first = await postJournalEntries(db, [sale, cogs]);
  assert.equal(first.status, 'posted');
  assert.deepEqual(first.entryIds, ['sale-entry', 'cogs-entry']);

  // Replay both entries with different occurredAt — must be consistent.
  const replay = await postJournalEntries(db, [
    { ...sale, occurredAt: T1 },
    { ...cogs, occurredAt: T1 }
  ]);
  assert.equal(replay.status, 'duplicate');
  assert.equal(db.all('SELECT COUNT(*) AS n FROM journal_entries')[0].n, 2);

  // Change only the COGS payload — must conflict.
  await assert.rejects(
    () => postJournalEntries(db, [
      { ...sale, occurredAt: T1 },
      { ...cogs, requestPayload: { operation: 'sale_cogs', quantity: 2, cogs: 999 } }
    ]),
    /idempotency_conflict/
  );
});

test('metadata is persisted for new entries when schema supports it', async (t) => {
  const db = fixture(t);
  const e = entry('entry-1', 'key-1', 100, {
    metadata: {
      actorId: 'member-1',
      operation: 'test_op',
      entityType: 'member',
      entityId: 'member-1',
      requestIdentity: 'key-1'
    }
  });
  await postJournalEntry(db, e);

  const meta = db.all('SELECT * FROM journal_entry_metadata WHERE entry_id = ?', ['entry-1']);
  assert.equal(meta.length, 1);
  assert.equal(meta[0].actor_id, 'member-1');
  assert.equal(meta[0].operation, 'test_op');
  assert.equal(meta[0].entity_type, 'member');

  const payload = db.all('SELECT * FROM journal_request_payloads WHERE entry_id = ?', ['entry-1']);
  assert.equal(payload.length, 1);
  assert.ok(payload[0].canonical_payload_json.length > 0);
  assert.ok(payload[0].payload_hash.length > 0);
});

// ---------------------------------------------------------------------------
// 2. Statements cash-flow classification — ambiguous entries
// ---------------------------------------------------------------------------

test('cash-only entry (no owner non-cash lines) fails visibly', async (t) => {
  const { buildStatements } = await import('../src/sandbox/domain/statements.js');
  const lines = [
    // Entry with only owner cash lines (transfer between own accounts).
    { entryId: 'e1', accountId: 'acc-cash', debit: 100, credit: 0, occurredAt: T0, category: 'asset', statementGroup: 'cash' },
    { entryId: 'e1', accountId: 'acc-cash2', debit: 0, credit: 100, occurredAt: T0, category: 'asset', statementGroup: 'cash' }
  ];
  assert.throws(
    () => buildStatements({ journalLines: lines, ownerAccountIds: ['acc-cash', 'acc-cash2'] }),
    /ambiguous_cash_flow|Ambiguous cash-only/
  );
});

test('entry with owner non-cash lines spanning multiple buckets fails visibly', async (t) => {
  const { buildStatements } = await import('../src/sandbox/domain/statements.js');
  const lines = [
    // Owner cash + owner revenue (operating) + owner contribution (financing)
    { entryId: 'e1', accountId: 'acc-cash', debit: 100, credit: 0, occurredAt: T0, category: 'asset', statementGroup: 'cash' },
    { entryId: 'e1', accountId: 'acc-revenue', debit: 0, credit: 50, occurredAt: T0, category: 'revenue', statementGroup: 'revenue' },
    { entryId: 'e1', accountId: 'acc-contrib', debit: 0, credit: 50, occurredAt: T0, category: 'equity', statementGroup: 'contribution' }
  ];
  assert.throws(
    () => buildStatements({ journalLines: lines, ownerAccountIds: ['acc-cash', 'acc-revenue', 'acc-contrib'] }),
    /ambiguous_cash_flow|Ambiguous entry/
  );
});

// ---------------------------------------------------------------------------
// 3. Scheduled reconciliation and repair
// ---------------------------------------------------------------------------

test('reconciliation records result and detects mismatches', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  // Corrupt the balance cache.
  db.sqlite.exec(`UPDATE balance_cache SET debit_total = 999 WHERE account_id = '${CASH}'`);

  const result = await runSeasonReconciliation(db, 'season-1', { nowUtc: T0 });
  assert.equal(result.reconciled, false);
  assert.equal(result.status, 'mismatch');
  assert.equal(result.mismatchCount, 1);

  // The result is persisted.
  const records = await listReconciliationResults(db, 'season-1', { actor: { id: 'steward-1' } });
  assert.equal(records.length, 1);
  assert.equal(records[0].status, 'mismatch');
  assert.equal(records[0].mismatchCount, 1);
});

test('reconciliation records clean result when cache is correct', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  const result = await runSeasonReconciliation(db, 'season-1', { nowUtc: T0 });
  assert.equal(result.reconciled, true);
  assert.equal(result.status, 'reconciled');
  assert.equal(result.mismatchCount, 0);
});

test('repair requires steward authorization', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));
  db.sqlite.exec(`UPDATE balance_cache SET debit_total = 999 WHERE account_id = '${CASH}'`);

  await assert.rejects(
    () => repairBalanceCache({ db, actor: { id: 'member-1' }, seasonId: 'season-1', occurredAt: T0 }),
    /forbidden|steward/
  );
});

test('repair fails closed without audit schema and leaves cache untouched', async (t) => {
  const db = fixture(t, { migrations: ['0001_sandbox_core.sql'] });
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));
  db.sqlite.exec(`UPDATE balance_cache SET debit_total = 999 WHERE account_id = '${CASH}'`);
  const before = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [CASH])[0];
  await assert.rejects(
    () => repairBalanceCache({ db, actor: { id: 'steward-1' }, seasonId: 'season-1', occurredAt: T0 }),
    /audit tables are required/
  );
  assert.deepEqual(db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [CASH])[0], before);
});

test('repair rebuilds cache, verifies, and records audit', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));
  db.sqlite.exec(`UPDATE balance_cache SET debit_total = 999 WHERE account_id = '${CASH}'`);

  const result = await repairBalanceCache({
    db,
    actor: { id: 'steward-1' },
    seasonId: 'season-1',
    occurredAt: T0
  });
  assert.equal(result.status, 'repaired');
  assert.equal(result.reconciledAfter, true);
  assert.ok(result.mismatchesBefore >= 1);

  // Cache is now correct.
  const after = await reconcileBalanceCache(db, { seasonId: 'season-1' });
  assert.equal(after.reconciled, true);

  // Audit record exists.
  const audit = db.all('SELECT * FROM balance_repair_audit WHERE season_id = ?', ['season-1']);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, 'steward-1');
  assert.equal(audit[0].action, 'repair');
});

// ---------------------------------------------------------------------------
// 4. Reversal service hardening
// ---------------------------------------------------------------------------

test('reversal-of-reversal is rejected', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  const reversal = await reverseJournalEntry({
    db,
    actor: { id: 'steward-1' },
    entryId: 'entry-1',
    idempotencyKey: 'reversal-1',
    occurredAt: T0
  });
  assert.equal(reversal.status, 'posted');

  // Try to reverse the reversal entry.
  await assert.rejects(
    () => reverseJournalEntry({
      db,
      actor: { id: 'steward-1' },
      entryId: reversal.entryId,
      idempotencyKey: 'reversal-2',
      occurredAt: T0
    }),
    /cannot itself be reversed/
  );
});

test('concurrent double reversal: second reversal returns 409', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  const first = await reverseJournalEntry({
    db,
    actor: { id: 'steward-1' },
    entryId: 'entry-1',
    idempotencyKey: 'reversal-1',
    occurredAt: T0
  });
  assert.equal(first.status, 'posted');

  // Different idempotency key, same entry — should be rejected because the
  // entry already has a reversal.
  await assert.rejects(
    () => reverseJournalEntry({
      db,
      actor: { id: 'steward-1' },
      entryId: 'entry-1',
      idempotencyKey: 'reversal-different',
      occurredAt: T1
    }),
    /already been reversed/
  );
});

test('reversal requires active steward membership in the season', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  // Regular member cannot reverse.
  await assert.rejects(
    () => reverseJournalEntry({
      db,
      actor: { id: 'member-1' },
      entryId: 'entry-1',
      idempotencyKey: 'reversal-1',
      occurredAt: T0
    }),
    /steward authorization/
  );
});

test('reversal audit is recorded atomically when steward_actions exists', async (t) => {
  const db = fixture(t);
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));

  const result = await reverseJournalEntry({
    db,
    actor: { id: 'steward-1' },
    entryId: 'entry-1',
    idempotencyKey: 'reversal-1',
    occurredAt: T0
  });
  assert.equal(result.status, 'posted');

  const audit = db.all("SELECT * FROM steward_actions WHERE action = 'journal_reversal'");
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, 'steward-1');
});

test('reversal fails closed without an audit table and posts nothing', async (t) => {
  const db = fixture(t, { migrations: ['0001_sandbox_core.sql'] });
  await postJournalEntry(db, entry('entry-1', 'key-1', 100));
  await assert.rejects(
    () => reverseJournalEntry({
      db,
      actor: { id: 'steward-1' },
      entryId: 'entry-1',
      idempotencyKey: 'reversal-no-audit',
      occurredAt: T0
    }),
    /audit table is required/
  );
  assert.equal(db.all("SELECT COUNT(*) AS n FROM journal_entries WHERE reverses_entry_id = 'entry-1'")[0].n, 0);
});

// ---------------------------------------------------------------------------
// 5. Feature detection: older migration subsets still work
// ---------------------------------------------------------------------------

test('older migration subset without 0012 tables still posts and replays', async (t) => {
  const db = fixture(t, { migrations: ['0001_sandbox_core.sql'] });
  const e = entry('entry-1', 'key-1', 100);

  const first = await postJournalEntry(db, e);
  assert.equal(first.status, 'posted');

  // Replay uses legacy line comparison (no payload table).
  const replay = await postJournalEntry(db, { ...e, occurredAt: T1 });
  assert.equal(replay.status, 'duplicate');

  // Changed payload still conflicts via legacy comparison.
  await assert.rejects(
    () => postJournalEntry(db, entry('entry-2', 'key-1', 999)),
    /idempotency_conflict/
  );
});
