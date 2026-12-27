// Quarterly business reporting, leadership-approved ownership transfers, and
// impact-assessed voluntary closure. All financial values remain integer
// storage units and all money movements use the immutable ledger.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { getMoneyScale } from './money-scale.js';
import { requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';
import { hasColumn } from './economic-subject-service.js';
import { postJournalEntry } from './ledger-service.js';
import {
  availableCash,
  getVenture,
  isVentureOwner,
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
  marketShareBps: 2500,
  // A relative share is meaningful only with a multi-venture revenue base or
  // an economy-wide revenue floor. relativeRevenueOrbs is that economy-wide
  // floor; relativeVentureRevenueOrbs optionally floors the venture's own
  // revenue. Positive net revenue is always required, so a tiny business is
  // not high impact merely because it has 100% of a small market.
  relativeRevenueOrbs: 1000,
  relativeVentureRevenueOrbs: 0,
  relativeMinVentures: 2,
  // A single indicator must be twice its normal threshold before it can
  // independently classify a venture as high impact.
  extremeFactor: 2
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
    uniqueCustomers: row.customer_measurement ? row.customer_count : null,
    unitsSold: row.units_sold ?? null,
    salesTransactions: row.sales_transactions ?? null,
    verifiedCustomerCount: row.verified_customer_count ?? null,
    aggregateCustomerCount: row.aggregate_customer_count ?? null,
    unidentifiedRecords: row.unidentified_records ?? null,
    customerMeasurement: row.customer_measurement ?? 'legacy-unverified',
    customerCountEstimated: row.customer_count_estimated === null || row.customer_count_estimated === undefined
      ? true
      : Boolean(row.customer_count_estimated),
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
    const owner = await isVentureOwner(db, actor, venture);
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
  const venture = await getVenture(db, ventureId, seasonId);
  const owner = await isVentureOwner(db, actor, venture);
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
  const venture = await getVenture(db, transfer.venture_id, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  if (decision === 'reject') {
    await db.batch([{
      sql: `UPDATE ownership_transfers SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [actor.id, reviewNote, timestamp, transferId]
    }]);
    return transferView(await db.get('SELECT * FROM ownership_transfers WHERE id = ?', [transferId]));
  }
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

function closureThreshold(config, names, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const key = names.find((candidate) => config?.[candidate] !== undefined && config?.[candidate] !== null);
  const value = key ? config[key] : fallback;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${names[0]} must be a safe integer between ${min} and ${max}`);
  }
  return value;
}

// Thresholds live in policy configuration as Orb-denominated values. Both a
// nested closureImpact object and flat closure-prefixed keys are accepted so
// existing policy documents remain readable.
export function resolveClosureImpactThresholds(config = {}) {
  let source = config;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      throw new RangeError('closure impact config must be valid JSON');
    }
  }
  if (source === null || source === undefined) source = {};
  if (typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('closure impact config must be an object');
  }
  source = source.closureImpact ?? source.closure_impact ?? source.closureImpactThresholds ?? source;
  if (source === null || source === undefined) source = {};
  if (typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('closure impact config must be an object');
  }
  return {
    revenueOrbs: closureThreshold(source, ['revenueOrbs', 'closureRevenueOrbs'], CLOSURE_IMPACT_THRESHOLDS.revenueOrbs),
    employees: closureThreshold(source, ['employees', 'closureEmployees'], CLOSURE_IMPACT_THRESHOLDS.employees),
    customers: closureThreshold(source, ['customers', 'closureCustomers'], CLOSURE_IMPACT_THRESHOLDS.customers),
    marketShareBps: closureThreshold(source, ['marketShareBps', 'closureMarketShareBps'], CLOSURE_IMPACT_THRESHOLDS.marketShareBps, { max: 10000 }),
    relativeRevenueOrbs: closureThreshold(
      source,
      ['relativeRevenueOrbs', 'relativeEconomyRevenueOrbs', 'marketShareMinRevenueOrbs', 'closureRelativeRevenueOrbs'],
      CLOSURE_IMPACT_THRESHOLDS.relativeRevenueOrbs
    ),
    relativeVentureRevenueOrbs: closureThreshold(
      source,
      ['relativeVentureRevenueOrbs', 'marketShareMinVentureRevenueOrbs', 'closureRelativeVentureRevenueOrbs'],
      CLOSURE_IMPACT_THRESHOLDS.relativeVentureRevenueOrbs
    ),
    relativeMinVentures: closureThreshold(
      source,
      ['relativeMinVentures', 'marketShareMinVentures', 'closureRelativeMinVentures'],
      CLOSURE_IMPACT_THRESHOLDS.relativeMinVentures,
      { min: 1 }
    ),
    extremeFactor: closureThreshold(
      source, ['extremeFactor', 'closureExtremeFactor'], CLOSURE_IMPACT_THRESHOLDS.extremeFactor,
      { min: 2, max: 10 }
    )
  };
}

// Revenue is aggregated from immutable journal lines, not the derived balance
// cache. Reversal entries therefore reduce net revenue instead of leaving a
// temporary spike permanently classified as high impact.
async function immutableRevenueRows(db, seasonId) {
  return db.all(
    `SELECT a.owner_id, COALESCE(SUM(jl.credit - jl.debit), 0) AS revenue
       FROM accounts a
       LEFT JOIN journal_lines jl ON jl.account_id = a.id
       LEFT JOIN journal_entries je ON je.id = jl.entry_id AND je.season_id = a.season_id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.code = 'revenue'
      GROUP BY a.owner_id`,
    [seasonId]
  );
}

// Read immutable sale and reversal records without treating units as people.
// Member buyer ids are verified customer identities. A market/household buyer
// account is at most one aggregate identity; legacy rows without either identity
// are marked incomplete rather than being assigned fabricated customers.
async function immutableCustomerMetrics(db, ventureId, seasonId) {
  const [hasPayloads, hasBuyerType, hasBuyerAccount] = await Promise.all([
    hasTable(db, 'journal_request_payloads'),
    hasColumn(db, 'venture_sales', 'buyer_type'),
    hasColumn(db, 'venture_sales', 'buyer_account_id')
  ]);
  const rows = await db.all(
    `SELECT vs.quantity, vs.journal_entry_id, vs.buyer_id,
            ${hasBuyerType ? 'vs.buyer_type' : "'member' AS buyer_type"},
            ${hasBuyerAccount ? 'vs.buyer_account_id' : 'NULL AS buyer_account_id'},
            EXISTS(
              SELECT 1 FROM journal_entries reversal
              WHERE reversal.reverses_entry_id = vs.journal_entry_id
            ) AS reversed
       FROM venture_sales vs
      WHERE vs.venture_id = ? AND vs.season_id = ?`,
    [ventureId, seasonId]
  );
  const customerUnits = new Map();
  let unitsSold = 0;
  let salesTransactions = 0;
  let unidentifiedRecords = 0;
  for (const row of rows) {
    let quantity = row.quantity;
    if (hasPayloads && row.journal_entry_id) {
      const payload = await db.get(
        'SELECT canonical_payload_json FROM journal_request_payloads WHERE entry_id = ?',
        [row.journal_entry_id]
      );
      if (payload?.canonical_payload_json) {
        try {
          const parsed = JSON.parse(payload.canonical_payload_json);
          if (Number.isSafeInteger(parsed.quantity) && parsed.quantity >= 0) quantity = parsed.quantity;
        } catch {
          // The operational sale row remains the legacy fallback when an old
          // payload is malformed; financial revenue still comes from the journal.
        }
      }
    }
    // A reversed sale and its reversal cancel the original operation. The
    // operational sale row is the original, so a reversed row contributes zero
    // rather than subtracting a second copy of its units.
    const sign = row.reversed ? 0 : 1;
    unitsSold += sign * quantity;
    salesTransactions += sign;
    const verifiedMember = row.buyer_id && row.buyer_type !== 'market';
    const identity = verifiedMember
      ? `member:${row.buyer_id}`
      : row.buyer_account_id
        ? `account:${row.buyer_account_id}`
        : null;
    if (!identity) {
      unidentifiedRecords += 1;
      continue;
    }
    const current = customerUnits.get(identity) ?? {
      kind: verifiedMember ? 'member' : 'aggregate', units: 0
    };
    current.units += sign * quantity;
    customerUnits.set(identity, current);
  }
  const verifiedCustomers = new Set();
  const aggregateCustomers = new Set();
  for (const [identity, value] of customerUnits) {
    if (value.units <= 0) continue;
    if (value.kind === 'member') verifiedCustomers.add(identity);
    else aggregateCustomers.add(identity);
  }
  const uniqueCustomers = verifiedCustomers.size + aggregateCustomers.size;
  return {
    unitsSold: Math.max(0, unitsSold),
    salesTransactions: Math.max(0, salesTransactions),
    uniqueCustomers,
    customerCount: uniqueCustomers,
    verifiedCustomerCount: verifiedCustomers.size,
    aggregateCustomerCount: aggregateCustomers.size,
    unidentifiedRecords,
    customerMeasurement: unidentifiedRecords > 0
      ? 'incomplete'
      : aggregateCustomers.size > 0 ? 'aggregate' : 'verified',
    customerCountEstimated: aggregateCustomers.size > 0 || unidentifiedRecords > 0
  };
}

export async function assessVentureImpact(db, ventureId, seasonId, options = {}) {
  await getVenture(db, ventureId, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const config = options?.config_json
    ? options.config_json
    : options?.config ?? options?.thresholds ?? options;
  const thresholds = resolveClosureImpactThresholds(config);
  const [revenueRows, employeeRow, customerMetrics, activeVentureRow] = await Promise.all([
    immutableRevenueRows(db, seasonId),
    db.get('SELECT COUNT(*) AS n FROM venture_employees WHERE venture_id = ? AND season_id = ? AND active = 1', [ventureId, seasonId]),
    immutableCustomerMetrics(db, ventureId, seasonId),
    db.get("SELECT COUNT(*) AS n FROM ventures WHERE season_id = ? AND status = 'active'", [seasonId])
  ]);
  const revenue = Math.max(0, revenueRows.find((row) => row.owner_id === ventureId)?.revenue ?? 0);
  const employeeCount = employeeRow?.n ?? 0;
  const totalRevenue = revenueRows.reduce((sum, row) => sum + Math.max(0, row.revenue), 0);
  const revenueGeneratingVentureCount = revenueRows.filter((row) => Math.max(0, row.revenue) > 0).length;
  const marketShareBps = totalRevenue > 0
    ? Math.min(10000, Math.trunc((revenue * 10000) / totalRevenue))
    : 0;
  const activeVentureCount = activeVentureRow?.n ?? 0;
  const revenueThreshold = orbAmountToStorage(thresholds.revenueOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: true });
  const relativeEconomyRevenueThreshold = orbAmountToStorage(thresholds.relativeRevenueOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: true });
  const relativeVentureRevenueThreshold = orbAmountToStorage(thresholds.relativeVentureRevenueOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: true });
  const revenueHigh = thresholds.revenueOrbs > 0 && revenueThreshold > 0 && revenue >= revenueThreshold;
  const employeesHigh = thresholds.employees > 0 && employeeCount >= thresholds.employees;
  const customersHigh = thresholds.customers > 0 && customerMetrics.verifiedCustomerCount >= thresholds.customers;
  const absoluteIndicatorCount = [revenueHigh, employeesHigh, customersHigh].filter(Boolean).length;
  const extremeRevenue = revenueHigh && BigInt(revenue) >= BigInt(revenueThreshold) * BigInt(thresholds.extremeFactor);
  const extremeEmployees = employeesHigh && BigInt(employeeCount) >= BigInt(thresholds.employees) * BigInt(thresholds.extremeFactor);
  const extremeCustomers = customersHigh && BigInt(customerMetrics.verifiedCustomerCount) >= BigInt(thresholds.customers) * BigInt(thresholds.extremeFactor);
  // Ordinary high impact requires at least two independent scale indicators.
  // A single extreme outlier is allowed, but a small team or a single revenue
  // threshold alone is not enough to require leadership review.
  const absoluteHigh = absoluteIndicatorCount >= 2 || extremeRevenue || extremeEmployees || extremeCustomers;
  // Market share is a relative indicator, not a stand-alone absolute trigger.
  // It requires a multi-venture economy and either multiple revenue-generating
  // ventures or the configured economy-wide floor. Positive net revenue and
  // the optional venture floor still apply. Thus 100% of a tiny sole business
  // stays low, while small multi-business markets can be assessed relatively.
  const relativeHigh = activeVentureCount >= thresholds.relativeMinVentures &&
    revenue > 0 && revenue >= relativeVentureRevenueThreshold &&
    (revenueGeneratingVentureCount >= thresholds.relativeMinVentures ||
      totalRevenue >= relativeEconomyRevenueThreshold) &&
    marketShareBps >= thresholds.marketShareBps;
  const high = absoluteHigh || relativeHigh;
  return {
    ventureId,
    revenue,
    employeeCount,
    ...customerMetrics,
    marketShareBps,
    impactIndicators: {
      revenue: revenueHigh,
      employees: employeesHigh,
      verifiedCustomers: customersHigh,
      relativeMarket: relativeHigh
    },
    extremeIndicators: {
      revenue: extremeRevenue,
      employees: extremeEmployees,
      verifiedCustomers: extremeCustomers
    },
    absoluteIndicatorCount,
    impactLevel: high ? 'high' : 'low',
    approvalRequired: high ? 1 : 0
  };
}

async function closureObligationGuard(db, ventureId, seasonId) {
  const clauses = [
    {
      sql: "NOT EXISTS (SELECT 1 FROM venture_distress od WHERE od.venture_id = ? AND od.status = 'open')",
      params: [ventureId]
    },
    {
      sql: "NOT EXISTS (SELECT 1 FROM arrears oa WHERE oa.debtor_type = 'venture' AND oa.debtor_id = ? AND oa.season_id = ? AND oa.status = 'open')",
      params: [ventureId, seasonId]
    }
  ];
  if (await hasTable(db, 'loans')) {
    clauses.push({
      sql: "NOT EXISTS (SELECT 1 FROM loans ol WHERE ol.season_id = ? AND ol.borrower_type = 'venture' AND ol.borrower_id = ? AND ol.status IN ('active', 'overdue', 'defaulted'))",
      params: [seasonId, ventureId]
    });
  }
  return {
    sql: clauses.map((clause) => clause.sql).join(' AND '),
    params: clauses.flatMap((clause) => clause.params)
  };
}

async function assertClosureObligationsResolved(db, ventureId, seasonId) {
  const guard = await closureObligationGuard(db, ventureId, seasonId);
  const clear = await db.get(`SELECT 1 AS clear WHERE ${guard.sql}`, guard.params);
  if (!clear) throw operationError('closure_obligations_open', 409, 'closure_obligations_open');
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
  const policy = await db.get(
    'SELECT config_json FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1',
    [seasonId]
  );
  const impact = await assessVentureImpact(db, ventureId, seasonId, { config: policy?.config_json ?? {} });
  const timestamp = validTimestamp(occurredAt);
  const closureId = `closure:${crypto.randomUUID()}`;
  const status = impact.approvalRequired ? 'pending' : 'closed';
  const guard = await closureObligationGuard(db, ventureId, seasonId);
  const closureColumns = [
    'id', 'venture_id', 'season_id', 'requested_by', 'revenue', 'employee_count', 'customer_count',
    'market_share_bps', 'impact_level', 'approval_required', 'status', 'idempotency_key', 'created_at', 'closed_at'
  ];
  const closureValues = [
    closureId, ventureId, seasonId, actor.id, impact.revenue, impact.employeeCount,
    impact.customerCount, impact.marketShareBps, impact.impactLevel, impact.approvalRequired,
    status, scoped, timestamp, status === 'closed' ? timestamp : null
  ];
  const metricColumns = [
    ['units_sold', impact.unitsSold],
    ['sales_transactions', impact.salesTransactions],
    ['verified_customer_count', impact.verifiedCustomerCount],
    ['aggregate_customer_count', impact.aggregateCustomerCount],
    ['unidentified_records', impact.unidentifiedRecords],
    ['customer_measurement', impact.customerMeasurement],
    ['customer_count_estimated', impact.customerCountEstimated ? 1 : 0]
  ];
  for (const [column, value] of metricColumns) {
    if (await hasColumn(db, 'venture_closures', column)) {
      closureColumns.push(column);
      closureValues.push(value);
    }
  }
  const statements = [{
    sql: `INSERT INTO venture_closures (${closureColumns.join(', ')})
          SELECT ${closureColumns.map(() => '?').join(', ')}
           WHERE EXISTS (
                   SELECT 1 FROM ventures v
                    WHERE v.id = ? AND v.season_id = ? AND v.status = 'active'
                 )
             AND NOT EXISTS (SELECT 1 FROM venture_closures pc WHERE pc.venture_id = ?)
             AND ${guard.sql}`,
    params: [
      ...closureValues,
      ventureId, seasonId, ventureId, ...guard.params
    ]
  }];
  if (status === 'closed') {
    statements.push({
      sql: `UPDATE ventures SET status = 'closed'
             WHERE id = ? AND season_id = ? AND status = 'active'
               AND EXISTS (SELECT 1 FROM venture_closures vc WHERE vc.id = ? AND vc.status = 'closed')
               AND ${guard.sql}`,
      params: [ventureId, seasonId, closureId, ...guard.params]
    });
  }
  try {
    await db.batch(statements);
  } catch (error) {
    const concurrent = await db.get('SELECT * FROM venture_closures WHERE idempotency_key = ?', [scoped]);
    if (concurrent) {
      if (concurrent.requested_by !== actor.id) throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
      return duplicateClosureView(concurrent);
    }
    const priorClosure = await db.get('SELECT id FROM venture_closures WHERE venture_id = ?', [ventureId]);
    if (priorClosure) throw operationError('closure_already_exists', 409, 'closure_already_exists');
    throw error;
  }
  const created = await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]);
  if (!created) {
    await assertClosureObligationsResolved(db, ventureId, seasonId);
    const priorClosure = await db.get('SELECT id FROM venture_closures WHERE venture_id = ?', [ventureId]);
    if (priorClosure) throw operationError('closure_already_exists', 409, 'closure_already_exists');
    const current = await getVenture(db, ventureId, seasonId);
    if (current.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
    throw operationError('closure_write_conflict', 409, 'idempotency_conflict');
  }
  if (status === 'closed') {
    const current = await getVenture(db, ventureId, seasonId);
    if (current.status !== 'closed') {
      throw operationError('closure_write_conflict', 409, 'idempotency_conflict');
    }
  }
  return closureView(created);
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
    const venture = await getVenture(db, closure.venture_id, seasonId);
    if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
    await db.batch([{
      sql: `UPDATE venture_closures SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [actor.id, reviewNote, timestamp, closureId]
    }]);
    return closureView(await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]));
  }
  await assertClosureObligationsResolved(db, closure.venture_id, seasonId);
  const venture = await getVenture(db, closure.venture_id, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  const guard = await closureObligationGuard(db, closure.venture_id, seasonId);
  await db.batch([
    {
      sql: `UPDATE venture_closures
               SET status = 'closed', reviewed_by = ?, review_note = ?, reviewed_at = ?, closed_at = ?
             WHERE id = ? AND season_id = ? AND status = 'pending'
               AND EXISTS (
                     SELECT 1 FROM ventures v
                      WHERE v.id = ? AND v.season_id = ? AND v.status = 'active'
                   )
               AND ${guard.sql}`,
      params: [
        actor.id, reviewNote, timestamp, timestamp, closureId, seasonId,
        closure.venture_id, seasonId, ...guard.params
      ]
    },
    {
      sql: `UPDATE ventures SET status = 'closed'
             WHERE id = ? AND season_id = ? AND status = 'active'
               AND EXISTS (SELECT 1 FROM venture_closures vc WHERE vc.id = ? AND vc.status = 'closed')
               AND ${guard.sql}`,
      params: [closure.venture_id, seasonId, closureId, ...guard.params]
    }
  ]);
  const updated = await db.get('SELECT * FROM venture_closures WHERE id = ?', [closureId]);
  const current = await getVenture(db, closure.venture_id, seasonId);
  if (updated?.status === 'closed' && current.status === 'closed') return closureView(updated);
  if (updated?.status === 'rejected') throw operationError('closure_already_rejected', 409, 'closure_already_rejected');
  await assertClosureObligationsResolved(db, closure.venture_id, seasonId);
  if (current.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  throw operationError('closure_write_conflict', 409, 'idempotency_conflict');
}

export async function getVentureClosure({ db, actor, ventureId, seasonId }) {
  await requireTable(db, 'venture_closures', '0020');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const venture = await getVenture(db, ventureId, seasonId);
  const owner = await isVentureOwner(db, actor, venture);
  if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: only owners and leadership can inspect closure review', 403, 'forbidden');
  }
  return closureView(await db.get('SELECT * FROM venture_closures WHERE venture_id = ?', [ventureId]));
}
