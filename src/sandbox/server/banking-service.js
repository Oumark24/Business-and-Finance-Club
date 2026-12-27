// Member-facing banking operations. Accounts are metadata; every balance and
// transfer is derived from the same immutable double-entry ledger used by the
// rest of the sandbox. No browser-supplied balance is ever accepted.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { ensureAccount } from './accounts.js';
import { stewardDetailToOrbs } from '../domain/evidence-money.js';
import {
  hasColumn,
  requireEconomicSubject,
  subjectEntity
} from './economic-subject-service.js';

const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);
const DEFAULT_MEMBER_DEPOSIT_LIMIT_ORBS = 1000;

function requiredString(value, field, max = 200) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

async function memberAccount(db, { seasonId, ownerId, ownerType = 'member', accountId }) {
  const account = await db.get(
    `SELECT a.*, COALESCE(c.debit_total, 0) AS debit_total, COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.id = ? AND a.season_id = ? AND a.owner_type = ? AND a.owner_id = ?`,
    [accountId, seasonId, ownerType, ownerId]
  );
  if (!account) {
    const error = new Error('forbidden: account is not owned by this economic subject');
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
  inputMoneyScale = 'orbs',
  subject = null
}) {
  subject = subject ?? await requireEconomicSubject(db, actor, seasonId);
  const fromId = requiredString(fromAccountId, 'fromAccountId');
  const toId = requiredString(toAccountId, 'toAccountId');
  if (fromId === toId) throw new RangeError('Transfer accounts must be different');
  const key = requiredString(idempotencyKey, 'idempotencyKey', 200);
  const note = typeof memo === 'string' && memo.length <= 500 ? memo.trim() : null;
  if (note === null) throw new TypeError('memo must be at most 500 characters');
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');

  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  const ownerType = subject.ownerType ?? 'member';
  const [from, to] = await Promise.all([
    memberAccount(db, { seasonId, ownerId: subject.ownerId, ownerType, accountId: fromId }),
    memberAccount(db, { seasonId, ownerId: subject.ownerId, ownerType, accountId: toId })
  ]);
  if (from.code.startsWith('goal-') || to.code.startsWith('goal-')) {
    const error = new RangeError('Goal accounts can only be changed through savings goal contributions');
    error.code = 'goal_funds_protected';
    error.status = 409;
    throw error;
  }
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

  const scopedKey = ['bank-transfer', seasonId, subject.ownerId, key]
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
      ...subjectEntity(subject),
      requestIdentity: key
    },
    requestPayload: {
      operation: 'member_transfer',
      fromAccountId: fromId,
      toAccountId: toId,
      amount: quantity,
      memo: note,
      subjectResidentId: subject.subjectResidentId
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
    memo: note,
    subjectResidentId: subject.subjectResidentId
  };
}

async function requireCashRequestTable(db) {
  const table = await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'member_cash_requests'");
  if (!table) {
    const error = new Error('member cash request schema not available; run migration 0026');
    error.status = 503;
    error.code = 'schema_not_available';
    throw error;
  }
}

function cashRequestView(row) {
  if (!row) return null;
  return {
    requestId: row.id,
    seasonId: row.season_id,
    memberId: row.member_id,
    memberAlias: row.member_alias ?? null,
    subjectAlias: row.subject_alias ?? null,
    subjectResidentId: row.resident_id ?? null,
    requestType: row.request_type,
    amount: row.amount,
    memo: row.memo,
    status: row.status,
    requestedAt: row.requested_at,
    reviewedAt: row.reviewed_at ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewNote: row.review_note ?? null
  };
}

async function cashRequestMembership(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) {
    const error = new Error('forbidden: active school membership required');
    error.status = 403;
    error.code = 'forbidden';
    throw error;
  }
  return membership;
}

function cashRequestKey(seasonId, memberId, key) {
  return ['member-cash-request', seasonId, memberId, key].map((part) => encodeURIComponent(part)).join(':');
}

export async function requestMemberCash({
  db, actor, seasonId, input = {}, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = new Date().toISOString()
}) {
  await requireCashRequestTable(db);
  input = input ?? {};
  await cashRequestMembership(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const type = input.requestType ?? input.type;
  if (!['deposit', 'withdrawal'].includes(type)) throw new RangeError('requestType must be deposit or withdrawal');
  const key = requiredString(idempotencyKey, 'idempotencyKey', 200);
  const memo = input.memo ?? '';
  if (typeof memo !== 'string' || memo.length > 500) throw new TypeError('memo must be at most 500 characters');
  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = orbAmountToStorage(input.amount, moneyScale, { inputMoneyScale, allowZero: false });
  if (type === 'deposit') {
    const limit = orbAmountToStorage(DEFAULT_MEMBER_DEPOSIT_LIMIT_ORBS, moneyScale, { inputMoneyScale: 'orbs', allowZero: false });
    if (quantity > limit) {
      const error = new RangeError('Deposit exceeds the configurable per-request limit');
      error.code = 'deposit_limit_exceeded';
      error.status = 409;
      throw error;
    }
  }
  const scoped = cashRequestKey(seasonId, subject.ownerId, key);
  const existing = await db.get('SELECT * FROM member_cash_requests WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    const hasBinding = await hasColumn(db, 'member_cash_requests', 'resident_id');
    const sameSubject = !hasBinding || (existing.resident_id ?? null) === (subject.subjectResidentId ?? null);
    if (!sameSubject || existing.request_type !== type || existing.amount !== quantity || existing.memo !== memo.trim()) {
      const error = new Error('idempotency_conflict');
      error.status = 409;
      error.code = 'idempotency_conflict';
      throw error;
    }
    return { ...cashRequestView(existing), duplicate: true };
  }
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');
  const requestId = `cash-request:${crypto.randomUUID()}`;
  const timestamp = new Date(Date.parse(occurredAt)).toISOString();
  const hasBinding = await hasColumn(db, 'member_cash_requests', 'resident_id');
  const columns = hasBinding
    ? '(id, season_id, member_id, resident_id, request_type, amount, memo, status, idempotency_key, requested_at)'
    : '(id, season_id, member_id, request_type, amount, memo, status, idempotency_key, requested_at)';
  const values = hasBinding
    ? [requestId, seasonId, actor.id, subject.subjectResidentId ?? null, type, quantity, memo.trim()]
    : [requestId, seasonId, actor.id, type, quantity, memo.trim()];
  await db.batch([{
    sql: `INSERT INTO member_cash_requests ${columns} VALUES (${values.map(() => '?').join(', ')}, 'pending', ?, ?)`,
    params: [...values, scoped, timestamp]
  }]);
  return cashRequestView(await db.get('SELECT * FROM member_cash_requests WHERE id = ?', [requestId]));
}

async function cashRequestSelect(db) {
  const hasBinding = await hasColumn(db, 'member_cash_requests', 'resident_id');
  return `SELECT r.*, m.alias AS member_alias, ${hasBinding ? 'res.alias' : 'NULL'} AS subject_alias
            FROM member_cash_requests r
            LEFT JOIN members m ON m.id = r.member_id
            ${hasBinding ? 'LEFT JOIN residents res ON res.id = r.resident_id' : ''}`;
}

export async function listMemberCashRequests({ db, actor, seasonId }) {
  await requireCashRequestTable(db);
  const membership = await cashRequestMembership(db, actor, seasonId);
  const leadership = LEADERSHIP_ROLES.has(membership.role);
  const select = await cashRequestSelect(db);
  const rows = leadership
    ? await db.all(`${select} WHERE r.season_id = ? ORDER BY r.requested_at, r.id`, [seasonId])
    : await db.all(`${select} WHERE r.season_id = ? AND r.member_id = ? ORDER BY r.requested_at, r.id`, [seasonId, actor.id]);
  return rows.map(cashRequestView);
}

export async function reviewMemberCashRequest({
  db, actor, seasonId, requestId, decision, reviewNote = null, occurredAt = new Date().toISOString()
}) {
  await requireCashRequestTable(db);
  const membership = await cashRequestMembership(db, actor, seasonId);
  if (!LEADERSHIP_ROLES.has(membership.role)) {
    const error = new Error('forbidden: club leadership required');
    error.status = 403;
    error.code = 'forbidden';
    throw error;
  }
  const request = await db.get('SELECT * FROM member_cash_requests WHERE id = ? AND season_id = ?', [requestId, seasonId]);
  if (!request) {
    const error = new Error('Unknown member cash request');
    error.status = 404;
    error.code = 'not_found';
    throw error;
  }
  if (request.status === 'approved') return { ...cashRequestView(request), duplicate: true };
  if (request.status === 'rejected') {
    const error = new Error('cash request already rejected');
    error.status = 409;
    error.code = 'cash_request_already_rejected';
    throw error;
  }
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');
  const timestamp = new Date(Date.parse(occurredAt)).toISOString();
  if (decision === 'reject') {
    await db.batch([{
      sql: `UPDATE member_cash_requests
               SET status = 'rejected', reviewed_at = ?, reviewed_by = ?, review_note = ?
             WHERE id = ? AND status = 'pending'`,
      params: [timestamp, membership.member_id, reviewNote, request.id]
    }]);
    return cashRequestView(await db.get('SELECT * FROM member_cash_requests WHERE id = ?', [request.id]));
  }

  const hasBinding = await hasColumn(db, 'member_cash_requests', 'resident_id');
  const residentId = hasBinding ? request.resident_id : null;
  let ownerId = request.member_id;
  if (residentId) {
    const resident = await db.get('SELECT id FROM residents WHERE id = ? AND season_id = ?', [residentId, seasonId]);
    if (!resident) {
      const error = new Error('cash request resident is not in this school economy');
      error.status = 409;
      error.code = 'resident_scope_conflict';
      throw error;
    }
    ownerId = residentId;
  } else {
    const memberMembership = await requireActiveMembership(db, { id: request.member_id, seasonId }, seasonId);
    if (!memberMembership) {
      const error = new Error('forbidden: member membership is not active');
      error.status = 403;
      error.code = 'forbidden';
      throw error;
    }
  }
  const cash = await ensureAccount(db, {
    seasonId, ownerType: 'member', ownerId, code: residentId ? 'resident-cash' : 'member-cash',
    name: residentId ? 'Resident Cash' : 'Member Cash', category: 'asset', statementGroup: 'cash'
  });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
  const orbControl = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'orb-control'", [seasonId]);
  if (!treasury || !orbControl) throw new Error('city currency accounts are missing');
  const isDeposit = request.request_type === 'deposit';
  if (!isDeposit) {
    const totals = await db.get('SELECT COALESCE(SUM(debit), 0) AS debit, COALESCE(SUM(credit), 0) AS credit FROM journal_lines WHERE account_id = ?', [cash.id]);
    if (totals.debit - totals.credit < request.amount) {
      const error = new RangeError('Insufficient member cash');
      error.status = 409;
      error.code = 'insufficient_cash';
      throw error;
    }
  }
  const key = `member-cash-request:${request.id}`;
  const day = (await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]))?.last_completed_day ?? 0;
  const lines = isDeposit
    ? [
        { accountId: treasury.id, description: 'Simulated member deposit issuance', debit: request.amount, credit: 0 },
        { accountId: orbControl.id, description: 'Simulated member deposit issuance', debit: 0, credit: request.amount },
        { accountId: cash.id, description: 'Simulated member deposit proceeds', debit: request.amount, credit: 0 },
        { accountId: treasury.id, description: 'Simulated member deposit disbursement', debit: 0, credit: request.amount }
      ]
    : [
        { accountId: orbControl.id, description: 'Simulated member withdrawal destruction', debit: request.amount, credit: 0 },
        { accountId: treasury.id, description: 'Simulated member withdrawal receipt', debit: request.amount, credit: 0 },
        { accountId: treasury.id, description: 'Simulated member withdrawal disbursement', debit: 0, credit: request.amount },
        { accountId: cash.id, description: 'Simulated member withdrawal payment', debit: 0, credit: request.amount }
      ];
  const entry = {
    id: `entry:${key}`,
    seasonId,
    idempotencyKey: key,
    memo: request.memo || `Simulated Central Bank ${request.request_type} for ${request.member_id}`,
    occurredAt: timestamp,
    metadata: {
      actorId: membership.member_id,
      operation: isDeposit ? 'member_cash_deposit' : 'member_cash_withdrawal',
      entityType: residentId ? 'resident' : 'member', entityId: ownerId,
      subjectResidentId: residentId ?? null, requestIdentity: key
    },
    requestPayload: {
      operation: isDeposit ? 'member_cash_deposit' : 'member_cash_withdrawal',
      requestId: request.id, memberId: request.member_id, subjectResidentId: residentId ?? null,
      requestType: request.request_type, amount: request.amount, memo: request.memo
    },
    lines
  };
  const moneyScale = await getMoneyScale(db, seasonId);
  const eventType = isDeposit ? 'issuance' : 'destruction';
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      {
        sql: `UPDATE member_cash_requests
                 SET status = 'approved', reviewed_at = ?, reviewed_by = ?, review_note = ?
               WHERE id = ? AND status = 'pending'`,
        params: [timestamp, membership.member_id, reviewNote, request.id]
      },
      {
        sql: `INSERT INTO engine_events
                (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
                 status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, NULL, ?, ?, ?)`,
        params: [`event:${key}`, seasonId, day, isDeposit ? 'member-cash-deposit' : 'member-cash-withdrawal',
          ownerId, key, eventType, request.amount, entry.id,
          isDeposit ? treasury.id : orbControl.id, isDeposit ? orbControl.id : treasury.id, timestamp]
      },
      {
        sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [`steward:${key}`, seasonId, membership.member_id, isDeposit ? 'orb_issuance' : 'orb_destruction',
          JSON.stringify(stewardDetailToOrbs({ amount: request.amount, requestId: request.id, day }, moneyScale)), timestamp]
      }
    ]
  });
  return {
    ...cashRequestView(await db.get('SELECT * FROM member_cash_requests WHERE id = ?', [request.id])),
    operationStatus: result.status,
    entryId: result.entryId ?? entry.id
  };
}
