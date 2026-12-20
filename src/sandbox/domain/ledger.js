// Immutable double-entry journal domain logic. The journal is the source of
// truth: posted entries are never edited or deleted, corrections are reversal
// entries, and every entry balances exactly (total debits = total credits).

import { assertOrbAmount } from './money.js';

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`Journal entry field "${field}" must be a non-empty string`);
  }
  return value;
}

export function validateJournalEntry(entry) {
  if (typeof entry !== 'object' || entry === null) {
    throw new TypeError('Journal entry must be an object');
  }
  requireNonEmptyString(entry.id, 'id');
  requireNonEmptyString(entry.seasonId, 'seasonId');
  requireNonEmptyString(entry.idempotencyKey, 'idempotencyKey');
  requireNonEmptyString(entry.occurredAt, 'occurredAt');
  if (!Number.isFinite(Date.parse(entry.occurredAt))) {
    throw new TypeError('Journal entry occurredAt must be a valid timestamp');
  }
  if (typeof entry.memo === 'string' && entry.memo.length > 500) {
    throw new TypeError('Journal entry memo must be at most 500 characters');
  }
  if (!Array.isArray(entry.lines) || entry.lines.length === 0) {
    throw new TypeError('Journal entry must contain at least one line');
  }

  let debitTotal = 0;
  let creditTotal = 0;
  const lines = entry.lines.map((line, index) => {
    if (typeof line !== 'object' || line === null) {
      throw new TypeError(`Journal line ${index + 1} must be an object`);
    }
    requireNonEmptyString(line.accountId, `lines[${index}].accountId`);
    if (typeof line.description === 'string' && line.description.length > 500) {
      throw new TypeError(`Journal line ${index + 1} description must be at most 500 characters`);
    }
    const debit = assertOrbAmount(line.debit ?? 0);
    const credit = assertOrbAmount(line.credit ?? 0);
    const hasDebit = debit > 0;
    const hasCredit = credit > 0;
    if (hasDebit === hasCredit) {
      throw new RangeError(
        `Journal line ${index + 1} must use exactly one positive debit/credit side`
      );
    }
    debitTotal += debit;
    creditTotal += credit;
    if (!Number.isSafeInteger(debitTotal) || !Number.isSafeInteger(creditTotal)) {
      throw new RangeError('Journal entry totals exceed safe integer range');
    }
    return {
      accountId: line.accountId,
      description: typeof line.description === 'string' ? line.description : '',
      debit,
      credit
    };
  });

  if (debitTotal !== creditTotal) {
    throw new RangeError(
      `Journal entry debits must equal credits, received debits=${debitTotal} credits=${creditTotal}`
    );
  }
  if (debitTotal === 0) {
    throw new RangeError('Journal entry must post a positive total amount');
  }

  return {
    id: entry.id,
    seasonId: entry.seasonId,
    policyVersionId: entry.policyVersionId ?? null,
    idempotencyKey: entry.idempotencyKey,
    memo: typeof entry.memo === 'string' ? entry.memo : '',
    occurredAt: entry.occurredAt,
    reversesEntryId: entry.reversesEntryId ?? null,
    createdAt: entry.createdAt ?? entry.occurredAt,
    lines
  };
}

export function createReversalEntry(original, { id, idempotencyKey, occurredAt }) {
  const normalized = validateJournalEntry(original);
  requireNonEmptyString(id, 'id');
  requireNonEmptyString(idempotencyKey, 'idempotencyKey');
  requireNonEmptyString(occurredAt, 'occurredAt');

  // Never mutates the original: every field is copied, and each line gets
  // freshly swapped debit/credit values.
  return {
    id,
    seasonId: normalized.seasonId,
    policyVersionId: normalized.policyVersionId,
    idempotencyKey,
    memo: `Reversal of ${normalized.id}${normalized.memo ? `: ${normalized.memo}` : ''}`,
    occurredAt,
    reversesEntryId: normalized.id,
    createdAt: occurredAt,
    lines: normalized.lines.map((line) => ({
      accountId: line.accountId,
      description: line.description,
      debit: line.credit,
      credit: line.debit
    }))
  };
}
