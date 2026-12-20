// Authorized, append-only ledger reversals. The original entry is never
// updated; a new balanced entry with reversed debit/credit sides is posted.
//
// Phase 5 hardening:
//   - Concurrent double reversal: the unique index on reverses_entry_id plus
//     an atomic check-and-insert in one batch prevents two concurrent
//     reversals of the same entry from both committing.
//   - No reversal-of-reversal: an entry that is itself a reversal cannot be
//     reversed.
//   - Current role/season authorization: the actor's membership is loaded
//     fresh from the database (not trusting a stale actor object).
//   - Mandatory atomic audit: the steward_actions audit row commits in the
//     same batch as the reversal entry; if the audit table is missing the
//     reversal fails closed rather than posting without an audit trail.
//   - Supply/companion-record guards: reversing an entry that has companion
//     records (sales, contributions, distributions, restocks, expenses,
//     engine events) is blocked unless those records are handled.
//
// This service is only reachable from authenticated Worker handlers; there
// is no public route that exposes it.

import { createReversalEntry } from '../domain/ledger.js';
import { requireActiveMembership } from './authorization.js';
import { postJournalEntry } from './ledger-service.js';

function nowIso() {
  return new Date().toISOString();
}

function requiredString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function originalEntry(db, entryId) {
  const row = await db.get('SELECT * FROM journal_entries WHERE id = ?', [entryId]);
  if (!row) throw new Error(`Unknown journal entry: ${entryId}`);
  const lines = await db.all(
    'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY CAST(substr(id, instr(id, \':line:\') + 6) AS INTEGER)',
    [entryId]
  );
  return {
    id: row.id,
    seasonId: row.season_id,
    policyVersionId: row.policy_version_id,
    idempotencyKey: row.idempotency_key,
    memo: row.memo,
    occurredAt: row.occurred_at,
    reversesEntryId: row.reverses_entry_id,
    createdAt: row.created_at,
    lines
  };
}

// Companion-record guard: certain journal entries are linked to operational
// records (sales, contributions, distributions, restocks, expenses, engine
// events). Reversing such an entry without also reversing/clearing those
// companion records would leave inconsistent state. We block reversal of
// entries that have companion records.
async function assertNoCompanionRecords(db, entryId) {
  const companionTables = [
    'venture_sales',
    'equity_contributions',
    'distributions',
    'venture_restocks',
    'venture_expenses',
    'engine_events',
    'ownership_grant_outcomes'
  ];
  for (const table of companionTables) {
    if (!(await hasTable(db, table))) continue;
    const column = 'journal_entry_id';
    const row = await db.get(
      `SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`,
      [entryId]
    );
    if (row) {
      const error = new Error(
        `Cannot reverse entry ${entryId}: companion record exists in ${table}. Reverse the companion operation first.`
      );
      error.status = 409;
      error.code = 'companion_record_exists';
      throw error;
    }
  }
}

export async function reverseJournalEntry({
  db,
  actor,
  entryId,
  idempotencyKey,
  occurredAt = nowIso()
}) {
  requiredString(entryId, 'entryId');
  requiredString(idempotencyKey, 'idempotencyKey');
  const original = await originalEntry(db, entryId);

  // Current role/season authorization: load fresh membership from the DB.
  const membership = await requireActiveMembership(db, actor, original.seasonId);
  if (!membership || !['steward', 'teacher', 'admin'].includes(membership.role)) {
    const error = new Error('forbidden: steward authorization required');
    error.status = 403;
    throw error;
  }

  // No reversal-of-reversal.
  if (original.reversesEntryId) {
    throw new RangeError('A reversal entry cannot itself be reversed');
  }

  // Companion-record guard.
  await assertNoCompanionRecords(db, entryId);

  // Scope the key to the actor and original entry so one member cannot
  // suppress or collide with another member's correction request.
  const reversalKey = ['reversal', actor.id, entryId, idempotencyKey]
    .map((part) => encodeURIComponent(part))
    .join(':');

  // Idempotent replay: if this actor already reversed this entry with this
  // key, return the original reversal.
  const existing = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [reversalKey]);
  if (existing) return { status: 'duplicate', entryId: existing.id, reversesEntryId: entryId };

  // Check for an existing reversal of this entry (any actor). The unique
  // index on reverses_entry_id is the database backstop for concurrent
  // double reversal; this pre-check gives a clean 409 instead of a DB error.
  const priorReversal = await db.get('SELECT id FROM journal_entries WHERE reverses_entry_id = ?', [entryId]);
  if (priorReversal) {
    const error = new Error('journal entry has already been reversed');
    error.status = 409;
    throw error;
  }

  const reversal = createReversalEntry(original, {
    id: `entry:${reversalKey}`,
    idempotencyKey: reversalKey,
    occurredAt
  });
  reversal.metadata = {
    ...reversal.metadata,
    actorId: actor.id,
    entityType: 'journal_entry',
    entityId: entryId,
    requestIdentity: reversalKey,
    policyVersionId: original.policyVersionId
  };

  // A reversal without its audit record is not a valid operation. Older
  // schemas must be migrated before using this service; never post an
  // unaudited correction merely because a table is absent.
  if (!(await hasTable(db, 'steward_actions'))) {
    const error = new Error('steward audit table is required for reversal');
    error.status = 503;
    throw error;
  }
  const additionalStatements = [{
    sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
          VALUES (?, ?, ?, 'journal_reversal', ?, ?)`,
    params: [
      `steward:reversal:${reversalKey}`,
      original.seasonId,
      actor.id,
      JSON.stringify({ originalEntryId: entryId, reversalEntryId: reversal.id }),
      occurredAt
    ]
  }];

  let result;
  try {
    result = await postJournalEntry(db, reversal, { additionalStatements });
  } catch (error) {
    if (/UNIQUE constraint failed: journal_entries\.reverses_entry_id/.test(error?.message ?? '')) {
      const conflict = new Error('journal entry has already been reversed');
      conflict.status = 409;
      throw conflict;
    }
    throw error;
  }
  return {
    status: result.status,
    entryId: result.entryId,
    reversesEntryId: entryId
  };
}
