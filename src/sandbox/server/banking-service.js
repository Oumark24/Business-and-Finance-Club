// Member-facing banking operations. Accounts are metadata; every balance and
// transfer is derived from the same immutable double-entry ledger used by the
// rest of the sandbox. No browser-supplied balance is ever accepted.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';

function requiredString(value, field, max = 200) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

async function memberAccount(db, { seasonId, memberId, accountId }) {
  const account = await db.get(
    `SELECT a.*, COALESCE(c.debit_total, 0) AS debit_total, COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.id = ? AND a.season_id = ? AND a.owner_type = 'member' AND a.owner_id = ?`,
    [accountId, seasonId, memberId]
  );
  if (!account) {
    const error = new Error('forbidden: account is not owned by this member');
    error.status = 403;
    throw error;
  }
  return account;
}

export async function transferMemberFunds({
  db,
  actor,
  seasonId,
  fromAccountId,
  toAccountId,
  amount,
  memo = '',
  idempotencyKey,
  occurredAt = new Date().toISOString(),
  inputMoneyScale = 'orbs'
}) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) {
    const error = new Error('forbidden: active school membership required');
    error.status = 403;
    throw error;
  }
  const fromId = requiredString(fromAccountId, 'fromAccountId');
  const toId = requiredString(toAccountId, 'toAccountId');
  if (fromId === toId) throw new RangeError('Transfer accounts must be different');
  const key = requiredString(idempotencyKey, 'idempotencyKey', 200);
  const note = typeof memo === 'string' && memo.length <= 500 ? memo.trim() : null;
  if (note === null) throw new TypeError('memo must be at most 500 characters');
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');

  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  const [from, to] = await Promise.all([
    memberAccount(db, { seasonId, memberId: actor.id, accountId: fromId }),
    memberAccount(db, { seasonId, memberId: actor.id, accountId: toId })
  ]);
  if (from.category !== 'asset' || (from.statement_group !== 'cash' && from.code !== 'member-cash')) {
    throw new RangeError('Transfers must start from a cash account');
  }
  if (to.category !== 'asset') throw new RangeError('Transfer destination must be an asset account');
  // Authorize against an independent aggregation of immutable journal lines,
  // not a potentially drifted cache projection.
  const ledgerTotals = await db.get(
    'SELECT COALESCE(SUM(debit), 0) AS debit, COALESCE(SUM(credit), 0) AS credit FROM journal_lines WHERE account_id = ?',
    [fromId]
  );
  const available = ledgerTotals.debit - ledgerTotals.credit;
  if (available < quantity) {
    const error = new RangeError('Insufficient member cash');
    error.status = 409;
    error.code = 'insufficient_cash';
    throw error;
  }

  const scopedKey = ['bank-transfer', seasonId, actor.id, key]
    .map((part) => encodeURIComponent(part))
    .join(':');
  const entry = {
    id: `entry:${scopedKey}`,
    seasonId,
    idempotencyKey: scopedKey,
    memo: note || `Transfer between ${from.code} and ${to.code}`,
    occurredAt,
    metadata: {
      actorId: actor.id,
      operation: 'member_transfer',
      entityType: 'member',
      entityId: actor.id,
      requestIdentity: key
    },
    requestPayload: {
      operation: 'member_transfer',
      fromAccountId: fromId,
      toAccountId: toId,
      amount: quantity,
      memo: note
    },
    lines: [
      { accountId: to.id, description: note || 'Transfer receipt', debit: quantity, credit: 0 },
      { accountId: from.id, description: note || 'Transfer payment', debit: 0, credit: quantity }
    ]
  };
  const result = await postJournalEntry(db, entry);
  return {
    status: result.status,
    entryId: result.entryId ?? entry.id,
    fromAccountId: fromId,
    toAccountId: toId,
    amount: quantity,
    memo: note
  };
}
