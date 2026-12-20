// Authorized, append-only ledger reversals. The original entry is never
// updated; a new balanced entry with reversed debit/credit sides is posted.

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
    'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id',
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
  const membership = await requireActiveMembership(db, actor, original.seasonId);
  if (!membership || !['steward', 'teacher', 'admin'].includes(membership.role)) {
    const error = new Error('forbidden: steward authorization required');
    error.status = 403;
    throw error;
  }
  if (original.reversesEntryId) throw new RangeError('A reversal entry cannot itself be reversed');

  // Scope the key to the actor and original entry so one member cannot
  // suppress or collide with another member's correction request.
  const reversalKey = ['reversal', actor.id, entryId, idempotencyKey]
    .map((part) => encodeURIComponent(part))
    .join(':');
  const existing = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [reversalKey]);
  if (existing) return { status: 'duplicate', entryId: existing.id, reversesEntryId: entryId };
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
  const additionalStatements = [];
  if (await hasTable(db, 'steward_actions')) {
    additionalStatements.push({
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, ?, ?, 'journal_reversal', ?, ?)`,
      params: [
        `steward:reversal:${reversalKey}`,
        original.seasonId,
        actor.id,
        JSON.stringify({ originalEntryId: entryId, reversalEntryId: reversal.id }),
        occurredAt
      ]
    });
  }
  const result = await postJournalEntry(db, reversal, { additionalStatements });
  return {
    status: result.status,
    entryId: result.entryId,
    reversesEntryId: entryId
  };
}
