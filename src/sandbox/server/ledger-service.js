// Authenticated posting service for the immutable Orb ledger.
//
// db port (D1-shaped, runtime-agnostic):
//   batch([{ sql, params }]) -> Promise<void>
//     Atomically executes every statement or none (D1 batch semantics:
//     all statements in a batch commit together or roll back together).
//   get(sql, params) -> Promise<row | undefined>
//   all(sql, params) -> Promise<rows>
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

function journalEntryStatements(entry) {
  return [
    {
      sql: `INSERT INTO journal_entries
              (id, season_id, policy_version_id, idempotency_key, memo, occurred_at, reverses_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        entry.id,
        entry.seasonId,
        entry.policyVersionId,
        entry.idempotencyKey,
        entry.memo,
        entry.occurredAt,
        entry.reversesEntryId,
        entry.createdAt
      ]
    },
    ...entry.lines.map((line, index) => ({
      sql: `INSERT INTO journal_lines (id, entry_id, account_id, description, debit, credit)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [
        `${entry.id}:line:${index + 1}`,
        entry.id,
        line.accountId,
        line.description,
        line.debit,
        line.credit
      ]
    })),
    ...balanceCacheStatements(entry)
  ];
}

function placeholders(values) {
  return values.map(() => '?').join(', ');
}

// Validate the database context before opening the write batch. In
// particular, a service must never be able to post a line to an account from
// another season merely by supplying a valid account ID.
async function validatePostingContext(db, entries) {
  const seasonIds = [...new Set(entries.map((entry) => entry.seasonId))];
  if (seasonIds.length !== 1) {
    throw new RangeError('A journal batch must use exactly one season');
  }
  const seasonId = seasonIds[0];
  const season = await db.get('SELECT id, status FROM seasons WHERE id = ?', [seasonId]);
  if (!season) throw new Error(`Unknown season: ${seasonId}`);
  if (season.status !== 'active') throw new Error(`Season is not active: ${seasonId}`);

  const accountIds = [...new Set(entries.flatMap((entry) => entry.lines.map((line) => line.accountId)))];
  if (accountIds.length === 0) throw new RangeError('Journal entry must contain account lines');
  const accounts = await db.all(
    `SELECT id, season_id FROM accounts WHERE id IN (${placeholders(accountIds)})`,
    accountIds
  );
  const byId = new Map(accounts.map((account) => [account.id, account]));
  for (const entry of entries) {
    for (const line of entry.lines) {
      const account = byId.get(line.accountId);
      if (!account) throw new Error(`Unknown account: ${line.accountId}`);
      if (account.season_id !== entry.seasonId) {
        throw new RangeError(`Account ${line.accountId} belongs to another season`);
      }
    }
  }
}

async function duplicateResult(db, entries, error) {
  if (!IDEMPOTENCY_CONFLICT.test(error?.message ?? '')) return null;
  // A key collision is only a safe replay when every requested entry already
  // exists with the same financial payload. Never suppress a different
  // payload or a partially missing multi-entry operation.
  const existingEntries = [];
  for (const entry of entries) {
    const existing = await db.get('SELECT * FROM journal_entries WHERE idempotency_key = ?', [
      entry.idempotencyKey
    ]);
    if (!existing) return null;
    const lines = await db.all(
      'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id',
      [existing.id]
    );
    const same = existing.season_id === entry.seasonId &&
      existing.policy_version_id === entry.policyVersionId &&
      existing.memo === entry.memo &&
      existing.occurred_at === entry.occurredAt &&
      existing.reverses_entry_id === entry.reversesEntryId &&
      lines.length === entry.lines.length &&
      lines.every((line, index) => {
        const requested = entry.lines[index];
        return line.accountId === requested.accountId &&
          line.description === requested.description &&
          line.debit === requested.debit &&
          line.credit === requested.credit;
      });
    if (!same) {
      const conflict = new Error('idempotency_conflict');
      conflict.status = 409;
      throw conflict;
    }
    existingEntries.push(existing);
  }
  return {
    status: 'duplicate',
    entryId: existingEntries[0].id,
    duplicateEntryId: existingEntries[0].id
  };
}

// Post one or more balanced entries in a single D1 batch. This is used for
// operations such as a sale and its COGS entry plus its sales record: a
// failure anywhere rolls back the complete operation.
export async function postJournalEntries(db, entries, { additionalStatements = [] } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new TypeError('At least one journal entry is required');
  }
  const normalized = entries.map((entry) => validateJournalEntry(entry));
  const ids = new Set();
  const keys = new Set();
  for (const entry of normalized) {
    if (ids.has(entry.id)) throw new RangeError(`Duplicate journal entry id in batch: ${entry.id}`);
    if (keys.has(entry.idempotencyKey)) {
      throw new RangeError(`Duplicate idempotency key in batch: ${entry.idempotencyKey}`);
    }
    ids.add(entry.id);
    keys.add(entry.idempotencyKey);
  }

  await validatePostingContext(db, normalized);
  const statements = [
    ...normalized.flatMap((entry) => journalEntryStatements(entry)),
    ...additionalStatements
  ];
  try {
    await db.batch(statements);
    return {
      status: 'posted',
      entryId: normalized[0].id,
      entryIds: normalized.map((entry) => entry.id)
    };
  } catch (error) {
    const duplicate = await duplicateResult(db, normalized, error);
    if (duplicate) return duplicate;
    throw error;
  }
}

export async function postJournalEntry(db, entry, options = {}) {
  const result = await postJournalEntries(db, [entry], options);
  return { status: result.status, entryId: result.entryId ?? null };
}

// Rebuild the derived cache from immutable journal lines. The delete and
// insert are one batch, so a failed rebuild leaves the previous cache intact.
export async function rebuildBalanceCache(db, { seasonId = null } = {}) {
  const scoped = typeof seasonId === 'string' && seasonId.length > 0;
  const accountFilter = scoped ? 'WHERE a.season_id = ?' : '';
  const params = scoped ? [seasonId] : [];
  const statements = [
    {
      sql: scoped
        ? 'DELETE FROM balance_cache WHERE account_id IN (SELECT id FROM accounts WHERE season_id = ?)'
        : 'DELETE FROM balance_cache',
      params: scoped ? [seasonId] : []
    },
    {
      sql: `INSERT INTO balance_cache (account_id, debit_total, credit_total)
            SELECT a.id,
                   COALESCE(SUM(jl.debit), 0),
                   COALESCE(SUM(jl.credit), 0)
              FROM accounts a
              LEFT JOIN journal_lines jl ON jl.account_id = a.id
              ${accountFilter}
             GROUP BY a.id`,
      params
    }
  ];
  await db.batch(statements);
  return { status: 'rebuilt', seasonId };
}

// Compare the cache with an independent aggregation of journal_lines. This
// is deliberately read-only and returns every mismatch for diagnosis.
export async function reconcileBalanceCache(db, { seasonId = null } = {}) {
  const scoped = typeof seasonId === 'string' && seasonId.length > 0;
  const params = scoped ? [seasonId] : [];
  const rows = await db.all(
    `SELECT a.id AS accountId,
            COALESCE(SUM(jl.debit), 0) AS ledgerDebit,
            COALESCE(SUM(jl.credit), 0) AS ledgerCredit,
            COALESCE(c.debit_total, 0) AS cachedDebit,
            COALESCE(c.credit_total, 0) AS cachedCredit
       FROM accounts a
       LEFT JOIN journal_lines jl ON jl.account_id = a.id
       LEFT JOIN balance_cache c ON c.account_id = a.id
      ${scoped ? 'WHERE a.season_id = ?' : ''}
      GROUP BY a.id, c.debit_total, c.credit_total`,
    params
  );
  const mismatches = rows
    .filter((row) => row.ledgerDebit !== row.cachedDebit || row.ledgerCredit !== row.cachedCredit)
    .map((row) => ({
      accountId: row.accountId,
      ledger: { debit: row.ledgerDebit, credit: row.ledgerCredit },
      cached: { debit: row.cachedDebit, credit: row.cachedCredit }
    }));
  return { reconciled: mismatches.length === 0, mismatches };
}
