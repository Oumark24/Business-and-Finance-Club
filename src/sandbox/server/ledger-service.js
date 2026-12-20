// Authenticated posting service for the immutable Orb ledger.
//
// db port (D1-shaped, runtime-agnostic):
//   batch([{ sql, params }]) -> Promise<void>
//     Atomically executes every statement or none (D1 batch semantics:
//     all statements in a batch commit together or roll back together).
//   get(sql, params) -> Promise<row | undefined>
//
// A browser can never reach this service directly; it is only invoked from
// authenticated Worker handlers (see src/sandbox/server/api.js).

import { validateJournalEntry } from '../domain/ledger.js';

const IDEMPOTENCY_CONFLICT = /UNIQUE constraint failed: journal_entries\.idempotency_key/;

function balanceCacheStatements(entry) {
  return entry.lines.map((line) => ({
    sql: `INSERT INTO balance_cache (account_id, debit_total, credit_total)
          VALUES (?, ?, ?)
          ON CONFLICT(account_id) DO UPDATE SET
            debit_total = debit_total + excluded.debit_total,
            credit_total = credit_total + excluded.credit_total`,
    params: [line.accountId, line.debit, line.credit]
  }));
}

export async function postJournalEntry(db, entry, { additionalStatements = [] } = {}) {
  const normalized = validateJournalEntry(entry);

  const statements = [
    {
      sql: `INSERT INTO journal_entries
              (id, season_id, policy_version_id, idempotency_key, memo, occurred_at, reverses_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        normalized.id,
        normalized.seasonId,
        normalized.policyVersionId,
        normalized.idempotencyKey,
        normalized.memo,
        normalized.occurredAt,
        normalized.reversesEntryId,
        normalized.createdAt
      ]
    },
    ...normalized.lines.map((line, index) => ({
      sql: `INSERT INTO journal_lines (id, entry_id, account_id, description, debit, credit)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [
        `${normalized.id}:line:${index + 1}`,
        normalized.id,
        line.accountId,
        line.description,
        line.debit,
        line.credit
      ]
    })),
    ...balanceCacheStatements(normalized),
    ...additionalStatements
  ];

  try {
    await db.batch(statements);
    return { status: 'posted', entryId: normalized.id };
  } catch (error) {
    if (IDEMPOTENCY_CONFLICT.test(error?.message ?? '')) {
      // The unique idempotency key won the race: nothing was posted by this
      // call, and the batch rolled back. Report the existing entry instead.
      const existing = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [
        normalized.idempotencyKey
      ]);
      return { status: 'duplicate', entryId: existing?.id ?? null };
    }
    throw error;
  }
}
