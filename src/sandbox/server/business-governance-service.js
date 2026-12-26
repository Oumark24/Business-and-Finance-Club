// Quarterly business reporting, leadership-approved ownership transfers, and
// impact-assessed voluntary closure. All financial values remain integer
// storage units and all money movements use the immutable ledger.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { getMoneyScale } from './money-scale.js';
import { requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';
import { postJournalEntry } from './ledger-service.js';
import {
  availableCash,
  getVenture,
  ventureAccounts
} from './venture-service.js';
import {
  hasTable,
  leadershipContext,
  operationError,
  ownerContext,
  requiredString,
  requireTable,
  scopedKey,
  validTimestamp
} from './business-operations-service.js';

// Initial configurable assumptions. Revenue is expressed in Orbs at the
// domain boundary and converted to the active storage scale. The other
// thresholds are counts or basis points and are scale-independent.
export const CLOSURE_IMPACT_THRESHOLDS = Object.freeze({
  revenueOrbs: 1000,
  employees: 5,
  customers: 100,
  marketShareBps: 2500
});

const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);

function nowIso() {
  return new Date().toISOString();
}

function transferView(row) {
  if (!row) return null;
  return {
    transferId: row.id,
    ventureId: row.venture_id,
    sellerId: row.seller_id,
    buyerId: row.buyer_id,
    transferredShare: row.transferred_share,
    amount: row.amount,
    status: row.status,
    reviewNote: row.review_note ?? null,
    reviewedBy: row.reviewed_by ?? null,
    journalEntryId: row.journal_entry_id ?? null,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null,
    completedAt: row.completed_at ?? null
  };
}

function duplicateTransferView(row) {
  return { ...transferView(row), status: 'duplicate', transferStatus: row.status, duplicate: true };
}

function duplicateClosureView(row) {
  return { ...closureView(row), status: 'duplicate', closureStatus: row.status, duplicate: true };
}

function closureView(row) {
  if (!row) return null;
  return {
    closureId: row.id,
    ventureId: row.venture_id,
    revenue: row.revenue,
    employeeCount: row.employee_count,
    customerCount: row.customer_count,
    marketShareBps: row.market_share_bps,
    impactLevel: row.impact_level,
    approvalRequired: row.approval_required === 1,
    status: row.status,
    reviewNote: row.review_note ?? null,
    reviewedBy: row.reviewed_by ?? null,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null,
    closedAt: row.closed_at ?? null
  };
}

export function parseQuarter(value) {
  const match = typeof value === 'string' ? value.match(/^(\d{4})-Q([1-4])$/) : null;
  if (!match) throw new RangeError('quarter must use YYYY-Qn format');
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  const startMs = Date.UTC(year, (quarter - 1) * 3, 1);
  const endMs = Date.UTC(year, quarter * 3, 1);
  const previousEndMs = startMs;
  const previousStartMs = Date.UTC(year, (quarter - 1) * 3 - 3, 1);
  return {
    key: `${year}-Q${quarter}`,
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    previousStart: new Date(previousStartMs).toISOString(),
    previousEnd: new Date(previousEndMs).toISOString()
  };
}

async function periodAggregate(db, ventureId, seasonId, from, to) {
  const lines = await db.all(
    `SELECT a.category, jl.debit, jl.credit
       FROM journal_lines jl
       JOIN accounts a ON a.id = jl.account_id
       JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ?
        AND je.season_id = ? AND je.occurred_at >= ? AND je.occurred_at < ?`,
    [seasonId, ventureId, seasonId, from, to]
  );
  let revenue = 0;
  let expenses = 0;
  for (const line of lines) {
    if (line.category === 'revenue') revenue += line.credit - line.debit;
    if (line.category === 'expense') expenses += line.debit - line.credit;
  }
  const sales = await db.get(
    `SELECT COUNT(*) AS saleCount, COALESCE(SUM(quantity), 0) AS unitsSold
       FROM venture_sales
      WHERE venture_id = ? AND season_id = ? AND created_at >= ? AND created_at < ?`,
    [ventureId, seasonId, from, to]
  );
  return {
    revenue,
    expenses,
    profitLoss: revenue - expenses,
    saleCount: sales?.saleCount ?? 0,
    unitsSold: sales?.unitsSold ?? 0
  };
}

function reportView(venture, quarter, current, previous) {
  const growth = current.revenue - previous.revenue;
  return {
    ventureId: venture.id,
    name: venture.name,
    quarter: quarter.key,
    period: { from: quarter.start, to: quarter.end },
    revenue: current.revenue,
    expenses: current.expenses,
    profitLoss: current.profitLoss,
    saleCount: current.saleCount,
    unitsSold: current.unitsSold,
    revenueGrowth: growth,
    revenueGrowthBps: previous.revenue === 0 ? null : Math.trunc((growth * 10000) / previous.revenue)
  };
}

export async function getVentureQuarterlyReport({
  db, actor, ventureId, seasonId, quarter, privateDetail = false
}) {
  await requireTable(db, 'venture_sales', '0003');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const venture = await getVenture(db, ventureId, seasonId);
  if (privateDetail) {
    const owner = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, actor.id]);
    if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
      throw operationError('forbidden: only owners and leadership can inspect private business records', 403, 'forbidden');
    }
  }
  const bounds = parseQuarter(quarter);
  const [current, previous] = await Promise.all([
    periodAggregate(db, ventureId, seasonId, bounds.start, bounds.end),
    periodAggregate(db, ventureId, seasonId, bounds.previousStart, bounds.previousEnd)
  ]);
  const report = reportView(venture, bounds, current, previous);
  if (!privateDetail) return report;
  const lines = await db.all(
    `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt,
            jl.account_id AS accountId, a.code AS accountCode, a.owner_type AS ownerType,
            a.owner_id AS ownerId, a.category, jl.description, jl.debit, jl.credit
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       JOIN accounts a ON a.id = jl.account_id
      WHERE je.season_id = ? AND je.occurred_at >= ? AND je.occurred_at < ?
        AND je.id IN (
          SELECT DISTINCT jl2.entry_id FROM journal_lines jl2
          JOIN accounts a2 ON a2.id = jl2.account_id
          WHERE a2.season_id = ? AND a2.owner_type = 'venture' AND a2.owner_id = ?
        )
      ORDER BY je.occurred_at, je.id, jl.id`,
    [seasonId, bounds.start, bounds.end, seasonId, ventureId]
  );
  return { ...report, lines };
}

export async function listStewardQuarterlyReports({ db, actor, seasonId, quarter }) {
  await leadershipContext(db, actor, seasonId);
  const bounds = parseQuarter(quarter);
  const ventures = await db.all('SELECT * FROM ventures WHERE season_id = ? ORDER BY name, id', [seasonId]);
  const reports = [];
  for (const venture of ventures) {
    const [current, previous] = await Promise.all([
      periodAggregate(db, venture.id, seasonId, bounds.start, bounds.end),
      periodAggregate(db, venture.id, seasonId, bounds.previousStart, bounds.previousEnd)
    ]);
    reports.push(reportView(venture, bounds, current, previous));
  }
  return reports;
}

async function assertBuyerEligible(db, { seasonId, buyerId, ventureId }) {
  const membership = await requireActiveMembership(db, { id: buyerId, seasonId }, seasonId);
  if (!membership) throw operationError('buyer must be an active member of the same school', 409, 'invalid_buyer');
  const existingOwner = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, buyerId]);
  if (existingOwner) throw operationError('buyer_already_owner', 409, 'buyer_already_owner');
  const otherBusiness = await db.get(
    `SELECT v.id FROM ventures v JOIN venture_owners vo ON vo.venture_id = v.id
      WHERE v.season_id = ? AND vo.member_id = ? AND v.status <> 'closed' LIMIT 1`,
    [seasonId, buyerId]
  );
  if (otherBusiness) throw operationError('business_limit_reached', 409, 'business_limit_reached');
  if (await hasTable(db, 'venture_applications')) {
    const pending = await db.get(
      "SELECT id FROM venture_applications WHERE season_id = ? AND applicant_id = ? AND status = 'pending' LIMIT 1",
      [seasonId, buyerId]
    );
    if (pending) throw operationError('business_limit_reached', 409, 'business_limit_reached');
  }
}

export async function requestOwnershipTransfer({
  db, actor, ventureId, seasonId, buyerId, transferredShare, amount = 0,
  idempotencyKey, inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  await requireTable(db, 'ownership_transfers', '0020');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: true });
  const scoped = scopedKey(seasonId, ventureId, actor.id, 'ownership-transfer', key);
  const existing = await db.get('SELECT * FROM ownership_transfers WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.requested_by !== actor.id || existing.buyer_id !== buyerId ||
        existing.transferred_share !== transferredShare || existing.amount !== quantity) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return duplicateTransferView(existing);
  }
  const { venture } = await ownerContext(db, actor, ventureId, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  requiredString(buyerId, 'buyerId');
  if (buyerId === actor.id) throw operationError('seller and buyer must differ', 409, 'invalid_buyer');
  if (!Number.isSafeInteger(transferredShare) || transferredShare <= 0 || transferredShare > 100) {
    throw new RangeError('transferredShare must be a positive integer percentage');
  }
  const seller = await db.get('SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, actor.id]);
  if (!seller || transferredShare > seller.share) throw operationError('invalid_transfer_share', 409, 'invalid_transfer_share');
  await assertBuyerEligible(db, { seasonId, buyerId, ventureId });
  const transferId = `transfer:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  await db.batch([{
    sql: `INSERT INTO ownership_transfers
            (id, venture_id, season_id, seller_id, buyer_id, transferred_share, amount,
             status, idempotency_key, requested_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    params: [transferId, ventureId, seasonId, actor.id, buyerId, transferredShare, quantity, scoped, actor.id, timestamp]
  }]);
  return transferView(await db.get('SELECT * FROM ownership_transfers WHERE id = ?', [transferId]));
}

export async function listOwnershipTransfers({ db, actor, ventureId, seasonId }) {
  await requireTable(db, 'ownership_transfers', '0020');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const owner = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, actor.id]);
  if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: only owners and leadership can inspect transfers', 403, 'forbidden');
  }
  const rows = await db.all('SELECT * FROM ownership_transfers WHERE venture_id = ? ORDER BY created_at, id', [ventureId]);
  return rows.map(transferView);
}

async function transferCompletionStatements({ db, transfer, entryId, reviewerId, note, timestamp }) {
  const seller = await db.get('SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ?', [transfer.venture_id, transfer.seller_id]);
  if (!seller || seller.share < transfer.transferred_share) throw operationError('ownership_changed_after_request', 409, 'ownership_changed_after_request');
  await assertBuyerEligible(db, { seasonId: transfer.season_id, buyerId: transfer.buyer_id, ventureId: transfer.venture_id });
  const statements = [
    seller.share === transfer.transferred_share
      ? {
          sql: 'DELETE FROM venture_owners WHERE venture_id = ? AND member_id = ?',
          params: [transfer.venture_id, transfer.seller_id]
        }
      : {
          sql: 'UPDATE venture_owners SET share = share - ? WHERE venture_id = ? AND member_id = ?',
          params: [transfer.transferred_share, transfer.venture_id, transfer.seller_id]
        },
    {
      sql: 'INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, ?)',
      params: [transfer.venture_id, transfer.buyer_id, transfer.transferred_share]
    },
    {
      sql: `UPDATE ownership_transfers
               SET status = 'completed', reviewed_by = ?, review_note = ?, journal_entry_id = ?,
                   reviewed_at = ?, completed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [reviewerId, note, entryId, timestamp, timestamp, transfer.id]
    }
  ];
  return statements;
}

export async function reviewOwnershipTransfer({
  db, actor, transferId, ventureId = null, seasonId, decision, reviewNote = null, occurredAt = nowIso()
}) {
  await requireTable(db, 'ownership_transfers', '0020');
  await leadershipContext(db, actor, seasonId);
  requiredString(transferId, 'transferId');
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  const timestamp = validTimestamp(occurredAt);
  const transfer = await db.get('SELECT * FROM ownership_transfers WHERE id = ? AND season_id = ?', [transferId, seasonId]);
  if (!transfer || (ventureId && transfer.venture_id !== ventureId)) throw operationError('Unknown ownership transfer', 404, 'not_found');
  if (transfer.status === 'completed') return duplicateTransferView(transfer);
  if (transfer.status === 'rejected') throw operationError('transfer_already_rejected', 409, 'transfer_already_rejected');
  if (decision === 'reject') {
    await db.batch([{
      sql: `UPDATE ownership_transfers SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [actor.id, reviewNote, timestamp, transferId]
    }]);
    return transferView(await db.get('SELECT * FROM ownership_transfers WHERE id = ?', [transferId]));
  }
  const venture = await getVenture(db, transfer.venture_id, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  let entryId = null;
  if (transfer.amount > 0) {
    const accounts = await ventureAccounts(db, seasonId, transfer.venture_id);
    const base = (ownerId) => ({ seasonId, ownerType: 'member', ownerId });
    const sellerCash = await ensureAccount(db, { ...base(transfer.seller_id), code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    const buyerCash = await ensureAccount(db, { ...base(transfer.buyer_id), code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    const sellerInvestment = await ensureAccount(db, { ...base(transfer.seller_id), code: `investment-${transfer.venture_id}`, name: `Investment in venture ${transfer.venture_id}`, category: 'asset', statementGroup: 'investment' });
    const buyerInvestment = await ensureAccount(db, { ...base(transfer.buyer_id), code: `investment-${transfer.venture_id}`, name: `Investment in venture ${transfer.venture_id}`, category: 'asset', statementGroup: 'investment' });
    const sellerIncome = await ensureAccount(db, { ...base(transfer.seller_id), code: 'distribution-income', name: 'Investment Distribution Income', category: 'revenue', statementGroup: 'investment-income' });
    if (await availableCash(db, buyerCash.id) < transfer.amount) throw new RangeError('Insufficient buyer cash for ownership transfer');
    const basis = Math.max(0, await availableCash(db, sellerInvestment.id));
    const capital = Math.min(transfer.amount, basis);
    const earnings = transfer.amount - capital;
    const lines = [
      { accountId: buyerInvestment.id, description: 'Ownership transfer asset', debit: transfer.amount, credit: 0 },
      { accountId: buyerCash.id, description: 'Ownership transfer payment', debit: 0, credit: transfer.amount },
      { accountId: sellerCash.id, description: 'Ownership transfer proceeds', debit: transfer.amount, credit: 0 }
    ];
    if (capital > 0) lines.push({ accountId: sellerInvestment.id, description: 'Return of ownership capital', debit: 0, credit: capital });
    if (earnings > 0) lines.push({ accountId: sellerIncome.id, description: 'Ownership transfer gain', debit: 0, credit: earnings });
    const entry = {
      id: `entry:transfer:${transfer.id}`,
      seasonId,
      idempotencyKey: `ownership-transfer-complete:${transfer.id}`,
      memo: `Ownership transfer for ${venture.name}`,
      occurredAt: timestamp,
      metadata: {
        actorId: actor.id, operation: 'ownership_transfer', entityType: 'venture', entityId: transfer.venture_id,
        requestIdentity: transfer.idempotency_key
      },
      requestPayload: {
        operation: 'ownership_transfer', transferId: transfer.id, ventureId: transfer.venture_id,
        sellerId: transfer.seller_id, buyerId: transfer.buyer_id,
        transferredShare: transfer.transferred_share, amount: transfer.amount, capital, earnings
      },
      lines
    };
    const statements = await transferCompletionStatements({ db, transfer, entryId: entry.id, reviewerId: actor.id, note: reviewNote, timestamp });
    const result = await postJournalEntry(db, entry, { additionalStatements: statements });
    entryId = result.entryId ?? entry.id;
    if (result.status === 'duplicate') {
      const completed = await db.get('SELECT * FROM ownership_transfers WHERE id = ?', [transferId]);
      if (completed?.status === 'completed') return duplicateTransferView(completed);
    }
  } else {
    const statements = await transferCompletionStatements({ db, transfer, entryId: null, reviewerId: actor.id, note: reviewNote, timestamp });
    await db.batch(statements);
  }
  const completed = await db.get('SELECT * FROM ownership_transfers WHERE id = ?', [transferId]);
  if (completed?.status !== 'completed') throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
  return { ...transferView(completed), entryId };
}

async function signedAccountBalance(db, seasonId, ventureId, code) {
  const row = await db.get(
    `SELECT a.category, COALESCE(c.debit_total, 0) AS debit, COALESCE(c.credit_total, 0) AS credit
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ? AND a.code = ?`,
    [seasonId, ventureId, code]
  );
  if (!row) return 0;
  return row.category === 'asset' || row.category === 'expense' ? row.debit - row.credit : row.credit - row.debit;
}

export async function assessVentureImpact(db, ventureId, seasonId) {
  const venture = await getVenture(db, ventureId, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const revenue = Math.max(0, await signedAccountBalance(db, seasonId, ventureId, 'revenue'));
  const employeeCount = await db.get('SELECT COUNT(*) AS n FROM venture_employees WHERE venture_id = ? AND active = 1', [ventureId])?.n ?? 0;
  const customerCount = await db.get('SELECT COALESCE(SUM(quantity), 0) AS n FROM venture_sales WHERE venture_id = ?', [ventureId])?.n ?? 0;
  const revenueRows = await db.all(
    `SELECT a.owner_id, COALESCE(c.credit_total, 0) - COALESCE(c.debit_total, 0) AS revenue
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.code = 'revenue'`,
    [seasonId]
  );
  const totalRevenue = revenueRows.reduce((sum, row) => sum + Math.max(0, row.revenue), 0);
  const marketShareBps = totalRevenue > 0 ? Math.trunc((revenue * 10000) / totalRevenue) : 0;
  const revenueThreshold = orbAmountToStorage(CLOSURE_IMPACT_THRESHOLDS.revenueOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: false });
  const high = revenue >= revenueThreshold || employeeCount >= CLOSURE_IMPACT_THRESHOLDS.employees ||
    customerCount >= CLOSURE_IMPACT_THRESHOLDS.customers || marketShareBps >= CLOSURE_IMPACT_THRESHOLDS.marketShareBps;
  return {
    ventureId,
    revenue,
    employeeCount,
    customerCount,
    marketShareBps,
    impactLevel: high ? 'high' : 'low',
    approvalRequired: high ? 1 : 0
  };
}

async function assertClosureObligationsResolved(db, ventureId, seasonId) {
  const distress = await db.get("SELECT id FROM venture_distress WHERE venture_id = ? AND status = 'open' LIMIT 1", [ventureId]);
  const arrears = await db.get("SELECT id FROM arrears WHERE debtor_type = 'venture' AND debtor_id = ? AND season_id = ? AND status = 'open' LIMIT 1", [ventureId, seasonId]);
  if (distress || arrears) throw operationError('closure_obligations_open', 409, 'closure_obligations_open');
  if (await hasTable(db, 'loans')) {
    const loan = await db.get(
      "SELECT id FROM loans WHERE season_id = ? AND borrower_type = 'venture' AND borrower_id = ? AND status IN ('active', 'overdue', 'defaulted') LIMIT 1",
      [seasonId, ventureId]
    );
    if (loan) throw operationError('closure_obligations_open', 409, 'closure_obligations_open');
  }
}

export async function requestVentureClosure({
  db, actor, ventureId, seasonId, idempotencyKey, occurredAt = nowIso()
}) {
  await requireTable(db, 'venture_closures', '0020');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = scopedKey(seasonId, ventureId, actor.id, 'closure', key);
  const existing = await db.get('SELECT * FROM venture_closures WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.requested_by !== actor.id) throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    return duplicateClosureView(existing);
  }
  const { venture } = await ownerContext(db, actor, ventureId, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  const prior = await db.get('SELECT * FROM venture_closures WHERE venture_id = ?', [ventureId]);
  if (prior) throw operationError('closure_already_exists', 409, 'closure_already_exists');
  await assertClosureObligationsResolved(db, ventureId, seasonId);
  const impact = await assessVentureImpact(db, ventureId, seasonId);
  const timestamp = validTimestamp(occurredAt);
  const closureId = `closure:${crypto.randomUUID()}`;
  const status = impact.approvalRequired ? 'pending' : 'closed';
  const statements = [{
    sql: `INSERT INTO venture_closures
            (id, venture_id, season_id, requested_by, revenue, employee_count, customer_count,
             market_share_bps, impact_level, approval_required, status, idempotency_key, created_at, closed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      closureId, ventureId, seasonId, actor.id, impact.revenue, impact.employeeCount,
      impact.customerCount, impact.marketShareBps, impact.impactLevel, impact.approvalRequired,
      status, scoped, timestamp, status === 'closed' ? timestamp : null
    ]
  }];
  if (status === 'closed') {
    statements.push({
      sql: "UPDATE ventures SET status = 'closed' WHERE id = ? AND season_id = ? AND status = 'active'",
      params: [ventureId, seasonId]
    });
  }
  await db.batch(statements);
  return closureView(await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]));
}

export async function reviewVentureClosure({
  db, actor, closureId, ventureId = null, seasonId, decision, reviewNote = null, occurredAt = nowIso()
}) {
  await requireTable(db, 'venture_closures', '0020');
  await leadershipContext(db, actor, seasonId);
  requiredString(closureId, 'closureId');
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  const timestamp = validTimestamp(occurredAt);
  const closure = await db.get('SELECT * FROM venture_closures WHERE id = ? AND season_id = ?', [closureId, seasonId]);
  if (!closure || (ventureId && closure.venture_id !== ventureId)) throw operationError('Unknown venture closure', 404, 'not_found');
  if (closure.status === 'closed') return duplicateClosureView(closure);
  if (closure.status === 'rejected') throw operationError('closure_already_rejected', 409, 'closure_already_rejected');
  if (decision === 'reject') {
    await db.batch([{
      sql: `UPDATE venture_closures SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [actor.id, reviewNote, timestamp, closureId]
    }]);
    return closureView(await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]));
  }
  await assertClosureObligationsResolved(db, closure.venture_id, seasonId);
  await db.batch([
    {
      sql: "UPDATE ventures SET status = 'closed' WHERE id = ? AND season_id = ? AND status = 'active'",
      params: [closure.venture_id, seasonId]
    },
    {
      sql: `UPDATE venture_closures
               SET status = 'closed', reviewed_by = ?, review_note = ?, reviewed_at = ?, closed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [actor.id, reviewNote, timestamp, timestamp, closureId]
    }
  ]);
  return closureView(await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]));
}

export async function getVentureClosure({ db, actor, ventureId, seasonId }) {
  await requireTable(db, 'venture_closures', '0020');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const owner = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, actor.id]);
  if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: only owners and leadership can inspect closure review', 403, 'forbidden');
  }
  return closureView(await db.get('SELECT * FROM venture_closures WHERE venture_id = ?', [ventureId]));
}
