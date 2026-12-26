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
//
// Phase 5 canonical idempotency:
//   - When the 0012 schema is present, every posted entry persists a
//     server-built canonical request payload (financially meaningful fields
//     only; occurredAt/id/createdAt excluded) and optional metadata
//     atomically with the journal entry.
//   - Exact replay returns the original result. Any change to a financially
//     meaningful field returns 409 idempotency_conflict.
//   - Legacy entries without payload records fail closed: if the stored
//     payload cannot be compared, the request is treated as a conflict.
//   - Feature detection keeps tests using older migration subsets working.

import { validateJournalEntry } from '../domain/ledger.js';
import { CANONICAL_PAYLOAD_MONEY_PATHS, evidenceToCanonical, evidenceToOrbs, normalizeEvidenceForComparison } from '../domain/evidence-money.js';
import { getMoneyScale } from './money-scale.js';

const IDEMPOTENCY_CONFLICT = /UNIQUE constraint failed: journal_entries\.idempotency_key/;

// ---------------------------------------------------------------------------
// Feature detection for the 0012 correction tables. Older migration subsets
// simply skip payload/metadata persistence and use legacy line comparison.
// ---------------------------------------------------------------------------
async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function correctionSchemaAvailable(db) {
  const [metadata, payloads] = await Promise.all([
    hasTable(db, 'journal_entry_metadata'),
    hasTable(db, 'journal_request_payloads')
  ]);
  return { metadata, payloads };
}

// ---------------------------------------------------------------------------
// Canonical payload construction. The payload captures every financially
// meaningful field of the request. Generated fields (id, idempotencyKey,
// occurredAt, createdAt) are deliberately excluded so concurrent identical
// retries are not distinguished merely by generated timestamps.
// ---------------------------------------------------------------------------
function canonicalize(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

// Simple non-cryptographic hash for the payload_hash column. The authoritative
// comparison is always done on the canonical JSON string, never on this hash
// alone, and client-supplied hashes are never trusted.
function simpleHash(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// Build the canonical payload for an entry. Callers may supply a
// `requestPayload` object with operation-specific financially meaningful
// fields (quantity, price, share, category, etc.); those are merged with the
// entry's own fields. The result is deterministic and order-independent.
export function buildCanonicalPayload(entry, { moneyScale = 1 } = {}) {
  const base = {
    seasonId: entry.seasonId,
    operation: entry.metadata?.operation ?? null,
    actorId: entry.metadata?.actorId ?? null,
    entityType: entry.metadata?.entityType ?? null,
    entityId: entry.metadata?.entityId ?? null,
    policyVersionId: entry.policyVersionId ?? null,
    reversesEntryId: entry.reversesEntryId ?? null,
    memo: entry.memo,
    lines: entry.lines.map((line) => ({
      accountId: line.accountId,
      description: line.description ?? '',
      debit: line.debit,
      credit: line.credit
    }))
  };
  const extra = entry.requestPayload && typeof entry.requestPayload === 'object'
    ? entry.requestPayload
    : {};
  // The journal entry is authoritative. Operation-specific fields augment
  // the canonical request, but a caller cannot override the actual lines,
  // actor, season, or other financial fields through requestPayload.
  const payload = { ...extra, ...base };
  // Canonical request evidence is Orb-denominated (scale 1), including for a
  // fractional season. This lets pre-migration whole-Orb payloads and new
  // hundredth-based requests compare exactly without rewriting immutable rows.
  const presented = evidenceToCanonical(payload, CANONICAL_PAYLOAD_MONEY_PATHS, moneyScale);
  return stableStringify(presented);
}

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

// When the 0012 schema is present, persist metadata and the canonical
// request payload atomically with the journal entry.
function correctionStatements(entry, schema, moneyScale = 1) {
  const statements = [];
  if (schema.metadata && entry.metadata) {
    const m = entry.metadata;
    statements.push({
      sql: `INSERT INTO journal_entry_metadata
              (entry_id, actor_id, operation, entity_type, entity_id, request_identity,
               policy_version_id, occurred_at, reverses_entry_id, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        entry.id,
        m.actorId ?? null,
        m.operation ?? null,
        m.entityType ?? null,
        m.entityId ?? null,
        m.requestIdentity ?? null,
        m.policyVersionId ?? entry.policyVersionId ?? null,
        entry.occurredAt,
        m.reversesEntryId ?? entry.reversesEntryId ?? null,
        JSON.stringify(evidenceToOrbs(m.extra ?? {}, CANONICAL_PAYLOAD_MONEY_PATHS, moneyScale)),
        entry.createdAt
      ]
    });
  }
  if (schema.payloads) {
    const canonical = buildCanonicalPayload(entry, { moneyScale });
    statements.push({
      sql: `INSERT INTO journal_request_payloads
              (entry_id, idempotency_key, canonical_payload_json, payload_hash, operation, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [
        entry.id,
        entry.idempotencyKey,
        canonical,
        simpleHash(canonical),
        entry.metadata?.operation ?? null,
        entry.createdAt
      ]
    });
  }
  return statements;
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

// Compare a stored canonical payload with the requested one. Returns 'match',
// 'conflict', or 'unknown' (legacy record without a stored payload). Exact
// decimal normalization is required because legacy rows contain numeric Orbs
// while fractional canonical rows contain exact decimal strings.
export function compareCanonicalPayloads(storedJson, requestedJson) {
  if (storedJson === requestedJson) return 'match';
  try {
    const normalize = (value) => stableStringify(
      normalizeEvidenceForComparison(JSON.parse(value), CANONICAL_PAYLOAD_MONEY_PATHS)
    );
    return normalize(storedJson) === normalize(requestedJson) ? 'match' : 'conflict';
  } catch {
    return 'conflict';
  }
}

// Legacy fallback: compare the stored journal entry and lines directly.
// This is used when the 0012 payload table is not present (older migration
// subsets) or when a legacy entry has no payload record.
async function legacyPayloadMatch(db, existing, entry) {
  const lines = await db.all(
    'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY CAST(substr(id, instr(id, \':line:\') + 6) AS INTEGER)',
    [existing.id]
  );
  const same = existing.season_id === entry.seasonId &&
    existing.policy_version_id === entry.policyVersionId &&
    existing.memo === entry.memo &&
    existing.reverses_entry_id === entry.reversesEntryId &&
    lines.length === entry.lines.length &&
    lines.every((line, index) => {
      const requested = entry.lines[index];
      return line.accountId === requested.accountId &&
        line.description === requested.description &&
        line.debit === requested.debit &&
        line.credit === requested.credit;
    });
  return same ? 'match' : 'conflict';
}

async function duplicateResult(db, entries, error, schema) {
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

    let comparison = 'unknown';
    if (schema.payloads) {
      const payloadRow = await db.get(
        'SELECT canonical_payload_json FROM journal_request_payloads WHERE entry_id = ?',
        [existing.id]
      );
      if (payloadRow) {
        const moneyScale = await getMoneyScale(db, entry.seasonId);
        const requested = buildCanonicalPayload(entry, { moneyScale });
        comparison = compareCanonicalPayloads(payloadRow.canonical_payload_json, requested);
      } else {
        // Legacy entry without a payload record: fail closed. We cannot
        // verify the full financial payload, so any replay attempt is a
        // conflict rather than a silent acceptance.
        comparison = 'unknown';
      }
    } else {
      // Older schema: fall back to direct line comparison.
      comparison = await legacyPayloadMatch(db, existing, entry);
    }

    if (comparison === 'unknown') {
      // Ambiguous legacy record: fail closed.
      const conflict = new Error('idempotency_conflict');
      conflict.status = 409;
      throw conflict;
    }
    if (comparison === 'conflict') {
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
  const schema = await correctionSchemaAvailable(db);
  const moneyScale = schema.payloads
    ? await getMoneyScale(db, normalized[0].seasonId)
    : 1;
  const statements = [
    ...normalized.flatMap((entry) => [
      ...journalEntryStatements(entry),
      ...correctionStatements(entry, schema, moneyScale)
    ]),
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
    const duplicate = await duplicateResult(db, normalized, error, schema);
    if (duplicate) return duplicate;
    throw error;
  }
}

export async function postJournalEntry(db, entry, options = {}) {
  const result = await postJournalEntries(db, [entry], options);
  return { status: result.status, entryId: result.entryId ?? null };
}

// Verify whether an existing journal entry with the given idempotency key
// matches the requested entry's canonical payload. Used by services that
// need to short-circuit duplicate requests before attempting a post.
// Returns:
//   { status: 'duplicate', entryId }  — exact payload match
//   { status: 'idempotency_conflict' } — payload differs or legacy record is ambiguous
//   null                              — no existing entry with this key
export async function verifyIdempotencyMatch(db, idempotencyKey, requestedEntry) {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0) return null;
  const existing = await db.get('SELECT * FROM journal_entries WHERE idempotency_key = ?', [idempotencyKey]);
  if (!existing) return null;

  const schema = await correctionSchemaAvailable(db);
  const normalized = validateJournalEntry(requestedEntry);

  let comparison = 'unknown';
  if (schema.payloads) {
    const payloadRow = await db.get(
      'SELECT canonical_payload_json FROM journal_request_payloads WHERE entry_id = ?',
      [existing.id]
    );
    if (payloadRow) {
      const moneyScale = await getMoneyScale(db, normalized.seasonId);
      const requested = buildCanonicalPayload(normalized, { moneyScale });
      comparison = compareCanonicalPayloads(payloadRow.canonical_payload_json, requested);
    }
  }
  if (comparison === 'unknown') {
    // Legacy entry without a payload record, or older schema: fall back to
    // direct line comparison. If we cannot fully verify, fail closed.
    if (!schema.payloads) {
      comparison = await legacyPayloadMatch(db, existing, normalized);
    } else {
      comparison = 'unknown';
    }
  }
  if (comparison === 'match') {
    return { status: 'duplicate', entryId: existing.id };
  }
  // Ambiguous legacy record or changed payload: fail closed.
  return { status: 'idempotency_conflict' };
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
