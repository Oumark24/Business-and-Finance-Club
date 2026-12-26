// Venture service: creation, sales, equity contributions, and pro-rata
// distributions. Every financial movement posts through the immutable ledger
// with idempotency keys; the browser never writes balances or journal lines.
// Authorization (member ownership, available cash, policy version) is
// enforced at the Worker boundary beside each operation.

import { assertOrbAmount } from '../domain/money.js';
import { VENTURE_CREATION_MONEY_PATHS, evidenceToCanonical, stewardDetailToOrbs } from '../domain/evidence-money.js';
import { orbAmountToStorage, orbInputToStorage } from '../domain/money-conversion.js';
import { computeDilutedOwnership, computeProRataDistribution, validateVenture } from '../domain/ventures.js';
import { compareCanonicalPayloads, postJournalEntries, postJournalEntry, verifyIdempotencyMatch } from './ledger-service.js';
import { canManageVentures, requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';
import { getMoneyScale } from './money-scale.js';
import { activeResidentAssignment, requireEconomicSubject } from './economic-subject-service.js';

function nowIso() {
  return new Date().toISOString();
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function hasColumn(db, table, column) {
  const row = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
  return Boolean(row?.sql && new RegExp(`\\b${column}\\b`).test(row.sql));
}

export async function ventureAccounts(db, seasonId, ventureId) {
  const base = { seasonId, ownerType: 'venture', ownerId: ventureId };
  const cash = await ensureAccount(db, { ...base, code: 'cash', name: 'Venture Cash', category: 'asset', statementGroup: 'cash' });
  const revenue = await ensureAccount(db, { ...base, code: 'revenue', name: 'Venture Revenue', category: 'revenue', statementGroup: 'revenue' });
  const cogs = await ensureAccount(db, { ...base, code: 'cogs', name: 'Cost of Goods Sold', category: 'expense', statementGroup: 'cogs' });
  const inventory = await ensureAccount(db, { ...base, code: 'inventory', name: 'Inventory', category: 'asset', statementGroup: 'inventory' });
  const contributedCapital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  return { cash, revenue, cogs, inventory, contributedCapital };
}

export async function availableCash(db, accountId) {
  const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    accountId
  ]);
  return cache ? cache.debit_total - cache.credit_total : 0;
}

// Read the payer's actual immutable ledger balance. A cache-only row is not
// proof of funds: without journal lines the available ledger balance is zero,
// so stale or inflated cache data cannot fund a new market sale by itself.
export async function availableCashFromLedger(db, accountId) {
  const row = await db.get(
    `SELECT COUNT(jl.id) AS lineCount,
            COALESCE(SUM(jl.debit), 0) AS debit,
            COALESCE(SUM(jl.credit), 0) AS credit
       FROM journal_lines jl WHERE jl.account_id = ?`,
    [accountId]
  );
  if (!row || row.lineCount === 0) return 0;
  return row.debit - row.credit;
}

function inactiveVentureError(venture) {
  const error = new Error(`Venture ${venture?.id ?? 'unknown'} is not active`);
  error.status = 409;
  error.code = 'venture_not_active';
  return error;
}

// Draft ventures retain their existing editing behavior; closed ventures are
// terminal for every operating mutation.
export function assertVentureNotClosed(venture) {
  if (venture?.status === 'closed') throw inactiveVentureError(venture);
  return venture;
}

export function assertVentureActive(venture) {
  if (venture?.status !== 'active') throw inactiveVentureError(venture);
  return venture;
}

async function accountBalance(db, accountId) {
  return availableCash(db, accountId);
}

// Current book equity available for a distribution: contributed/other equity
// plus cumulative revenue less expenses, less prior contra-equity distributions.
// Cash is checked separately; a profitable venture can still lack cash.
async function availableVentureEquity(db, seasonId, ventureId) {
  const rows = await db.all(
    `SELECT a.category, a.code, COALESCE(c.debit_total, 0) AS debit_total,
            COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ?`,
    [seasonId, ventureId]
  );
  let equity = 0;
  let revenue = 0;
  let expenses = 0;
  for (const row of rows) {
    if (row.category === 'equity') equity += row.credit_total - row.debit_total;
    else if (row.category === 'revenue') revenue += row.credit_total - row.debit_total;
    else if (row.category === 'expense') expenses += row.debit_total - row.credit_total;
  }
  return Math.max(0, equity + revenue - expenses);
}

export async function getVenture(db, ventureId, seasonId = null) {
  const venture = seasonId
    ? await db.get('SELECT * FROM ventures WHERE id = ? AND season_id = ?', [ventureId, seasonId])
    : await db.get('SELECT * FROM ventures WHERE id = ?', [ventureId]);
  if (!venture) throw new Error(`Unknown venture: ${ventureId}`);
  return venture;
}

export async function requireVentureAccess(db, actor, venture) {
  const membership = await requireActiveMembership(db, actor, venture.season_id);
  if (!membership || !canManageVentures({ ...actor, role: membership.role, membershipStatus: membership.status })) {
    throw new Error('forbidden: actor is not an active club member');
  }
  const season = await db.get('SELECT status FROM seasons WHERE id = ?', [venture.season_id]);
  if (!season || season.status !== 'active') throw new Error('forbidden: season is not active');
  return membership;
}

export async function isVentureOwner(db, actor, venture) {
  const hasBinding = await hasColumn(db, 'venture_owners', 'resident_id');
  const assignment = hasBinding ? await activeResidentAssignment(db, actor, venture.season_id) : null;
  const owner = hasBinding
    ? assignment
      ? await db.get(
          'SELECT share FROM venture_owners WHERE venture_id = ? AND resident_id = ?',
          [venture.id, assignment.resident_id]
        )
      : await db.get(
          'SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ? AND resident_id IS NULL',
          [venture.id, actor.id]
        )
    : await db.get(
        'SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ?',
        [venture.id, actor.id]
      );
  return Boolean(owner);
}

export async function requireVentureOwner(db, actor, venture) {
  await requireVentureAccess(db, actor, venture);
  if (!await isVentureOwner(db, actor, venture)) {
    throw new Error('forbidden: only recorded venture owners can manage this venture');
  }
}

async function operationRecord(db, entryId, action) {
  if (action === 'sales') {
    return db.get('SELECT buyer_id AS actor_id, venture_id FROM venture_sales WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'equity') {
    return db.get('SELECT investor_id AS actor_id, venture_id FROM equity_contributions WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'distributions') {
    const actorExpression = await hasColumn(db, 'distributions', 'requested_by') ? 'requested_by' : 'NULL';
    return db.get(`SELECT venture_id, ${actorExpression} AS actor_id FROM distributions WHERE journal_entry_id = ?`, [entryId]);
  }
  if (action === 'restock' && await hasTable(db, 'venture_restocks')) {
    return db.get('SELECT venture_id, requested_by AS actor_id FROM venture_restocks WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'expenses' && await hasTable(db, 'venture_expenses')) {
    return db.get('SELECT venture_id, requested_by AS actor_id FROM venture_expenses WHERE journal_entry_id = ?', [entryId]);
  }
  return null;
}

async function legacyOperationIdentity(db, entryId, action) {
  let metadata = null;
  try {
    metadata = await db.get(
      'SELECT actor_id, entity_id FROM journal_entry_metadata WHERE entry_id = ?',
      [entryId]
    );
  } catch {
    // Older schemas do not have the metadata table.
  }
  if (metadata?.actor_id || metadata?.entity_id) {
    return { actorId: metadata.actor_id, ventureId: metadata.entity_id };
  }
  let payload = null;
  try {
    payload = await db.get(
      'SELECT canonical_payload_json FROM journal_request_payloads WHERE entry_id = ?',
      [entryId]
    );
  } catch {
    // Older schemas do not have the payload table.
  }
  if (payload?.canonical_payload_json) {
    try {
      const parsed = JSON.parse(payload.canonical_payload_json);
      return { actorId: parsed.actorId ?? null, ventureId: parsed.ventureId ?? parsed.entityId ?? null };
    } catch {
      // Fall through to companion records; malformed legacy JSON is not
      // trusted as proof of identity.
    }
  }
  const record = await operationRecord(db, entryId, action);
  return record ? { actorId: record.actor_id ?? null, ventureId: record.venture_id ?? null } : null;
}

// Idempotent replay short-circuit using canonical server-built payloads.
// A key is never allowed to suppress a different actor, venture, operation,
// or financially meaningful field. Ambiguous legacy records (no stored
// payload) fail closed instead of being silently accepted.
//
// The authoritative comparison happens in ledger-service via
// verifyIdempotencyMatch, which compares the complete canonical payload
// (actor, venture, operation, quantity/amount, price/share/category/memo,
// and all journal lines) — never a client-supplied hash.
async function alreadyPosted(db, idempotencyKey, requestedEntry, { legacyIdempotencyKey } = {}) {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0) return null;

  // Check the scoped key first.
  const direct = await verifyIdempotencyMatch(db, idempotencyKey, requestedEntry);
  if (direct) return direct;

  // If a legacy (pre-scoping) raw key exists, establish its actor and
  // venture before comparing payloads. Actor-scoped keys allow a different
  // member to make a genuinely new request; ambiguous or same-venture
  // distribution collisions fail closed.
  if (legacyIdempotencyKey && legacyIdempotencyKey !== idempotencyKey) {
    const legacyEntry = await db.get('SELECT id, memo FROM journal_entries WHERE idempotency_key = ?', [legacyIdempotencyKey]);
    if (!legacyEntry) return null;
    const operation = requestedEntry.metadata?.operation;
    const legacyAction = ({
      sale: 'sales',
      sale_cogs: 'sales',
      equity: 'equity',
      equity_contribution: 'equity',
      ownership_grant_acceptance: 'equity',
      distribution: 'distributions',
      restock: 'restock',
      operating_expense: 'expenses'
    })[operation] ?? operation;
    const identity = await legacyOperationIdentity(db, legacyEntry.id, legacyAction);
    if (!identity || !identity.actorId || !identity.ventureId) {
      // Internal COGS entries do not have their own venture_sales row. A
      // client key that merely resembles that internal key is not proof of
      // an actor-scoped collision; allow a genuinely new scoped request.
      if (legacyIdempotencyKey.endsWith(':cogs') || legacyEntry.memo?.startsWith('Cost of goods sold')) {
        return null;
      }
      return { status: 'idempotency_conflict' };
    }
    if (identity.ventureId !== requestedEntry.metadata?.entityId) return null;
    if (identity.actorId && identity.actorId !== requestedEntry.metadata?.actorId) {
      if (requestedEntry.metadata?.operation === 'distribution' && identity.ventureId === requestedEntry.metadata?.entityId) {
        return { status: 'idempotency_conflict' };
      }
      return null;
    }
    const legacy = await verifyIdempotencyMatch(db, legacyIdempotencyKey, requestedEntry);
    if (legacy) return legacy;
  }
  return null;
}

function canonicalizeRequest(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonicalizeRequest);
  if (typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value).sort()) {
      result[key] = canonicalizeRequest(value[key]);
    }
    return result;
  }
  return value;
}

function canonicalRequestJson(value) {
  return JSON.stringify(canonicalizeRequest(value));
}

function idempotencyConflict() {
  const error = new Error('idempotency_conflict');
  error.status = 409;
  return error;
}

export function creationRequestPayload(actor, seasonId, model, moneyScale = 1) {
  const payload = {
    operation: 'create_venture',
    actorId: actor.id,
    seasonId,
    name: model.name,
    sector: model.sector,
    borough: model.borough,
    offer: model.offer,
    price: model.price,
    unitCost: model.unitCost,
    operatingCosts: model.operatingCosts,
    status: model.status,
    ownership: [{ memberId: actor.id, share: 100 }]
  };
  return canonicalRequestJson(evidenceToCanonical(payload, VENTURE_CREATION_MONEY_PATHS, moneyScale));
}

async function creationResponse(db, venture, operation, initialOwnership = null) {
  const [accounts, owners] = await Promise.all([
    db.all(
      `SELECT code, id FROM accounts
        WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ?`,
      [venture.season_id, venture.id]
    ),
    initialOwnership ? Promise.resolve(initialOwnership) : db.all(
      'SELECT member_id, share FROM venture_owners WHERE venture_id = ? ORDER BY member_id',
      [venture.id]
    )
  ]);
  return {
    operation,
    ventureId: venture.id,
    name: venture.name,
    sector: venture.sector,
    borough: venture.borough,
    offer: venture.offer,
    price: venture.price,
    unitCost: venture.unit_cost,
    operatingCosts: venture.operating_costs,
    status: venture.status,
    ownership: initialOwnership ?? owners.map((owner) => ({ memberId: owner.member_id, share: owner.share })),
    accounts: Object.fromEntries(accounts.map((account) => [account.code, account.id]))
  };
}

async function existingCreationResponse(db, key, canonicalPayload, actor, seasonId) {
  const existing = await db.get(
    'SELECT * FROM venture_creation_requests WHERE idempotency_key = ?',
    [key]
  );
  if (!existing) return null;
  if (existing.actor_id !== actor.id || existing.season_id !== seasonId ||
      compareCanonicalPayloads(existing.canonical_payload_json, canonicalPayload) !== 'match') {
    throw idempotencyConflict();
  }
  const venture = await getVenture(db, existing.venture_id);
  // Account provisioning is idempotent and also covers a replay arriving
  // between the winner's atomic venture batch and its account batch.
  await ventureAccounts(db, venture.season_id, venture.id);
  return creationResponse(db, venture, 'duplicate');
}

export async function createVenture({ db, actor, input, idempotencyKey = null, occurredAt = nowIso(), inputMoneyScale = 'orbs' }) {
  const seasonId = input?.seasonId;
  if (typeof seasonId !== 'string' || seasonId.length === 0) {
    throw new TypeError('input.seasonId is required');
  }
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  if (!['orbs', 'storage'].includes(inputMoneyScale)) throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  // Direct backend callers use external Orbs by default. The HTTP boundary
  // has already converted its body and explicitly marks it as storage units.
  const storageInput = inputMoneyScale === 'storage'
    ? input
    : orbInputToStorage(input, moneyScale);
  const validated = validateVenture({
    ...storageInput,
    // Ownership is always server-assigned to the creator at 100%. Co-owners
    // join later through the ownership grant consent flow; client-supplied
    // owner arrays are ignored rather than trusted or required.
    ownership: [{ memberId: actor.id, share: 100 }]
  });
  await requireVentureAccess(db, actor, { season_id: seasonId });

  const model = { ...validated, ownership: [{ memberId: actor.id, share: 100 }] };
  const hasKey = typeof idempotencyKey === 'string' && idempotencyKey.length > 0;
  const hasCreationRequests = await hasTable(db, 'venture_creation_requests');
  if (hasKey && !hasCreationRequests) {
    throw new Error('venture creation request schema not available; run migration 0013');
  }
  const canonicalPayload = hasKey ? creationRequestPayload(actor, seasonId, model, moneyScale) : null;

  // The key is evidence lookup, not an ID derivation. Actor and season are
  // part of both the stored row and the canonical comparison, so reuse by a
  // different actor or season is a conflict rather than a false duplicate.
  if (hasKey) {
    const duplicate = await existingCreationResponse(db, idempotencyKey, canonicalPayload, actor, seasonId);
    if (duplicate) return duplicate;
  }

  // Every venture ID is a fresh server-generated UUID. Client-supplied IDs and
  // idempotency keys never become venture identifiers.
  const ventureId = crypto.randomUUID();
  const hasOwnerBinding = await hasColumn(db, 'venture_owners', 'resident_id');
  if (subject.subjectResidentId && !hasOwnerBinding) {
    throw new Error('venture owner resident binding schema not available; run migration 0031');
  }
  const ownerStatement = hasOwnerBinding
    ? {
        sql: 'INSERT INTO venture_owners (venture_id, member_id, resident_id, share) VALUES (?, ?, ?, ?)',
        params: [ventureId, actor.id, subject.subjectResidentId ?? null, 100]
      }
    : {
        sql: 'INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, ?)',
        params: [ventureId, actor.id, 100]
      };
  const statements = [
    {
      sql: `INSERT INTO ventures
              (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        ventureId,
        seasonId,
        model.name,
        model.sector,
        model.borough,
        model.offer,
        model.price,
        model.unitCost,
        model.operatingCosts,
        model.status,
        occurredAt
      ]
    },
    ownerStatement
  ];
  if (hasKey) {
    statements.push({
      sql: `INSERT INTO venture_creation_requests
              (idempotency_key, venture_id, season_id, actor_id, canonical_payload_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [idempotencyKey, ventureId, seasonId, actor.id, canonicalPayload, occurredAt]
    });
  }

  try {
    // The venture, initial owner, and creation request commit or roll back as
    // one batch. A concurrent same-key creator therefore cannot duplicate the
    // venture; the loser compares the winning request below.
    await db.batch(statements);
  } catch (error) {
    if (hasKey) {
      const duplicate = await existingCreationResponse(db, idempotencyKey, canonicalPayload, actor, seasonId);
      if (duplicate) return duplicate;
    }
    throw error;
  }

  await ventureAccounts(db, seasonId, ventureId);
  const venture = await getVenture(db, ventureId);
  return creationResponse(db, venture, 'created');
}

export async function recordRestock({
  db, actor, ventureId, amount, idempotencyKey, seasonId = null,
  legacyIdempotencyKey = null, occurredAt = nowIso(), inputMoneyScale = 'orbs'
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(venture);
  await requireVentureOwner(db, actor, venture);
  const moneyScale = await getMoneyScale(db, venture.season_id);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const hasBasisColumn = await hasColumn(db, 'ventures', 'inventory_unit_cost');
  const inventoryValue = await availableCash(db, accounts.inventory.id);
  let basisStatement = null;
  if (hasBasisColumn) {
    if (venture.unit_cost <= 0) throw new RangeError('Restock requires a positive unit cost');
    if (inventoryValue === 0) {
      basisStatement = {
        sql: 'UPDATE ventures SET inventory_unit_cost = ? WHERE id = ?',
        params: [venture.unit_cost, ventureId]
      };
    } else {
      const basis = venture.inventory_unit_cost;
      if (basis === null || basis <= 0) throw new Error('Inventory has no positive recorded cost basis');
      if (venture.unit_cost !== basis) {
        throw new RangeError('Inventory cost basis conflict; sell existing inventory before restocking at a new unit cost');
      }
    }
  }

  const entry = {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Restock inventory for ${venture.name}`,
    occurredAt,
    metadata: {
      actorId: actor.id,
      operation: 'restock',
      entityType: 'venture',
      entityId: ventureId,
      requestIdentity: idempotencyKey
    },
    requestPayload: {
      operation: 'restock',
      ventureId,
      actorId: actor.id,
      amount: quantity
    },
    lines: [
      { accountId: accounts.inventory.id, description: 'Inventory purchase', debit: quantity, credit: 0 },
      { accountId: accounts.cash.id, description: 'Inventory payment', debit: 0, credit: quantity }
    ]
  };

  const duplicate = await alreadyPosted(db, idempotencyKey, entry, { legacyIdempotencyKey });
  if (duplicate) return duplicate;

  if ((await availableCash(db, accounts.cash.id)) < quantity) {
    throw new RangeError('Insufficient venture cash for restock');
  }
  const additionalStatements = basisStatement ? [basisStatement] : [];
  if (await hasTable(db, 'venture_restocks')) {
    additionalStatements.push({
      sql: `INSERT INTO venture_restocks
              (id, venture_id, season_id, amount, requested_by, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [`restock:${idempotencyKey}`, ventureId, venture.season_id, quantity, actor.id, idempotencyKey, entry.id, occurredAt]
    });
  }
  const result = await postJournalEntry(db, entry, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, amount: quantity };
}

export async function recordOperatingExpense({
  db, actor, ventureId, amount, category = 'operating', memo = '',
  idempotencyKey, seasonId = null, legacyIdempotencyKey = null, occurredAt = nowIso(), inputMoneyScale = 'orbs',
  internal = false
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(venture);
  if (internal) {
    const season = await db.get('SELECT status FROM seasons WHERE id = ?', [venture.season_id]);
    if (!season || season.status !== 'active') throw new Error('forbidden: season is not active');
  } else {
    await requireVentureOwner(db, actor, venture);
  }
  const moneyScale = await getMoneyScale(db, venture.season_id);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  if (!['operating', 'rent', 'tax', 'wages'].includes(category)) {
    throw new RangeError('Unknown venture expense category');
  }
  if (typeof memo !== 'string' || memo.length > 500) throw new TypeError('Expense memo must be at most 500 characters');
  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const code = category === 'tax' ? 'tax-expenses' : category === 'rent' ? 'rent-expenses' : category === 'wages' ? 'wage-expenses' : 'operating-expenses';
  const expense = await ensureAccount(db, {
    seasonId: venture.season_id, ownerType: 'venture', ownerId: ventureId, code,
    name: `Venture ${category} expenses`, category: 'expense',
    statementGroup: category === 'tax' ? 'tax' : 'operating'
  });

  const entry = {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: memo || `Venture ${category} expense for ${venture.name}`,
    occurredAt,
    metadata: {
      actorId: actor.id,
      operation: 'operating_expense',
      entityType: 'venture',
      entityId: ventureId,
      requestIdentity: idempotencyKey
    },
    requestPayload: {
      operation: 'operating_expense',
      ventureId,
      actorId: actor.id,
      amount: quantity,
      category,
      memo
    },
    lines: [
      { accountId: expense.id, description: `${category} expense`, debit: quantity, credit: 0 },
      { accountId: accounts.cash.id, description: `${category} payment`, debit: 0, credit: quantity }
    ]
  };

  const duplicate = await alreadyPosted(db, idempotencyKey, entry, { legacyIdempotencyKey });
  if (duplicate) return duplicate;

  if ((await availableCash(db, accounts.cash.id)) < quantity) {
    throw new RangeError('Insufficient venture cash for operating expense');
  }
  const additionalStatements = [];
  if (await hasTable(db, 'venture_expenses')) {
    additionalStatements.push({
      sql: `INSERT INTO venture_expenses
              (id, venture_id, season_id, category, amount, memo, requested_by, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [`expense:${idempotencyKey}`, ventureId, venture.season_id, category, quantity, memo, internal ? null : actor.id, idempotencyKey, entry.id, occurredAt]
    });
  }
  const result = await postJournalEntry(db, entry, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, amount: quantity };
}

export async function recordSale({
  db, actor, ventureId, quantity, idempotencyKey, seasonId = null, legacyIdempotencyKey = null,
  occurredAt = nowIso(), internal = false, buyer = null, day = 0
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  if (venture.status !== 'active') throw new Error(`Venture ${ventureId} is not active`);
  if (internal) {
    if (!buyer || buyer.type !== 'market') throw new TypeError('internal sales require a market buyer');
    const season = await db.get('SELECT status FROM seasons WHERE id = ?', [venture.season_id]);
    if (!season || season.status !== 'active') throw new Error('forbidden: season is not active');
  } else {
    await requireVentureAccess(db, actor, venture);
  }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError('quantity must be a positive integer');
  }
  const amount = assertOrbAmount(quantity * venture.price, { allowZero: false });
  const actorId = internal ? 'system' : actor.id;
  const buyerType = internal ? 'market' : 'member';
  const buyerLabel = internal ? (buyer.label ?? 'shared market') : actor.id;

  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const { cash: ventureCash, revenue: ventureRevenue, cogs: ventureCogs, inventory: ventureInventory } = accounts;
  const inventoryValue = await availableCashFromLedger(db, ventureInventory.id);
  const hasBasisColumn = await hasColumn(db, 'ventures', 'inventory_unit_cost');
  const costBasis = hasBasisColumn && inventoryValue > 0 && venture.inventory_unit_cost !== null
    ? venture.inventory_unit_cost
    : venture.unit_cost;
  const cogs = assertOrbAmount(quantity * costBasis);
  const inventoryBacked = ['food', 'retail', 'logistics'].includes(venture.sector);
  if ((inventoryBacked && costBasis <= 0) || (inventoryValue > 0 && costBasis <= 0)) {
    throw new Error('Inventory sales require a positive recorded unit cost basis');
  }
  let buyerCash;
  let buyerPurchases;
  if (internal) {
    buyerCash = await db.get('SELECT * FROM accounts WHERE id = ? AND season_id = ?', [buyer.cashAccountId, venture.season_id]);
    buyerPurchases = await db.get('SELECT * FROM accounts WHERE id = ? AND season_id = ?', [buyer.expenseAccountId, venture.season_id]);
    if (!buyerCash || buyerCash.category !== 'asset' || !buyerPurchases || buyerPurchases.category !== 'expense') {
      throw new Error('market buyer accounts are invalid');
    }
  } else {
    buyerCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    buyerPurchases = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: 'purchases', name: 'Member Purchases', category: 'expense', statementGroup: 'operating' });
  }

  const saleEntry = {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Sale of ${quantity} × ${venture.name} to ${buyerLabel}`,
    occurredAt,
    metadata: {
      actorId,
      operation: 'sale',
      entityType: 'venture',
      entityId: ventureId,
      requestIdentity: idempotencyKey
    },
    requestPayload: {
      operation: 'sale',
      ventureId,
      actorId,
      quantity,
      amount,
      price: venture.price,
      unitCost: costBasis,
      ...(internal ? { buyerType, buyerAccountId: buyerCash.id } : {})
    },
    lines: [
      { accountId: ventureCash.id, description: 'Sale proceeds', debit: amount, credit: 0 },
      { accountId: ventureRevenue.id, description: 'Sale revenue', debit: 0, credit: amount },
      { accountId: buyerPurchases.id, description: internal ? 'Market purchase' : 'Member purchase', debit: amount, credit: 0 },
      { accountId: buyerCash.id, description: internal ? 'Market payment' : 'Member payment', debit: 0, credit: amount }
    ]
  };
  const entries = [saleEntry];
  if (cogs > 0) {
    entries.push({
      id: `entry:${idempotencyKey}:cogs`,
      seasonId: venture.season_id,
      idempotencyKey: `${idempotencyKey}:cogs`,
      memo: `Cost of goods sold for sale ${idempotencyKey}`,
      occurredAt,
      metadata: {
        actorId,
        operation: 'sale_cogs',
        entityType: 'venture',
        entityId: ventureId,
        requestIdentity: `${idempotencyKey}:cogs`
      },
      requestPayload: {
        operation: 'sale_cogs',
        ventureId,
        actorId,
        saleIdempotencyKey: idempotencyKey,
        quantity,
        cogs,
        unitCost: costBasis
      },
      lines: [
        { accountId: ventureCogs.id, description: 'COGS', debit: cogs, credit: 0 },
        { accountId: ventureInventory.id, description: 'Inventory reduction', debit: 0, credit: cogs }
      ]
    });
  }

  // Verify the complete multi-entry operation before posting. Both the sale
  // entry and its COGS entry must match their stored canonical payloads on
  // replay; any changed field on either entry is a conflict.
  const duplicate = await alreadyPosted(db, idempotencyKey, saleEntry, { legacyIdempotencyKey });
  if (duplicate) return duplicate;
  if (cogs > 0) {
    const cogsDuplicate = await alreadyPosted(db, `${idempotencyKey}:cogs`, entries[1], {});
    if (cogsDuplicate) return cogsDuplicate;
  }
  // Validate everything before posting so a rejected sale leaves no partial
  // journal entries or sales records.
  if ((await availableCashFromLedger(db, buyerCash.id)) < amount ||
      (await availableCash(db, buyerCash.id)) < amount) {
    throw new RangeError(internal ? 'Insufficient market cash for this sale' : 'Insufficient member cash for this sale');
  }
  if (inventoryValue < cogs || (await availableCash(db, ventureInventory.id)) < cogs) {
    throw new Error('Insufficient venture inventory for this sale');
  }

  // The sale, COGS, cache updates, sales record, and behavioral reputation
  // event are one atomic D1 batch. Legacy schemas retain the original member
  // insert; market buyers require the 0019 buyer projection.
  const hasBuyerProjection = await hasColumn(db, 'venture_sales', 'buyer_type');
  if (internal && !hasBuyerProjection) throw new Error('market sale schema not available; run migration 0019');
  const saleRecordId = `sale:${idempotencyKey}`;
  const saleStatement = hasBuyerProjection
    ? {
        sql: `INSERT INTO venture_sales
                (id, venture_id, season_id, buyer_id, buyer_type, buyer_account_id,
                 quantity, total_amount, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [
          saleRecordId, ventureId, venture.season_id, internal ? null : actor.id, buyerType,
          buyerCash.id, quantity, amount, idempotencyKey, saleEntry.id, occurredAt
        ]
      }
    : {
        sql: `INSERT INTO venture_sales
                (id, venture_id, season_id, buyer_id, quantity, total_amount, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [
          saleRecordId, ventureId, venture.season_id, actor.id, quantity, amount,
          idempotencyKey, saleEntry.id, occurredAt
        ]
      };
  const additionalStatements = [saleStatement];
  if (hasBasisColumn && cogs > 0 && inventoryValue === cogs) {
    additionalStatements.push({
      sql: 'UPDATE ventures SET inventory_unit_cost = NULL WHERE id = ?',
      params: [ventureId]
    });
  }
  if (await hasTable(db, 'venture_reputation_events')) {
    const reputationDay = internal
      ? day
      : (Number.isFinite(Date.parse(occurredAt)) ? Math.floor(Date.parse(occurredAt) / 86400000) : day);
    const reputationKey = internal
      ? `reputation:${idempotencyKey}:sale`
      : `reputation:${ventureId}:${actor.id}:${reputationDay}:member-sale`;
    additionalStatements.push({
      sql: `INSERT INTO venture_reputation_events
              (id, venture_id, season_id, day, delta, reason, source_id, idempotency_key, created_at)
            VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        reputationKey, ventureId, venture.season_id, reputationDay,
        internal ? 'fulfilled_sale' : 'member_purchase', saleRecordId, reputationKey, occurredAt
      ]
    });
  }
  const result = await postJournalEntries(db, entries, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, amount, cogs };
}

// ---------------------------------------------------------------------------
// Phase 6 ownership grant consent flow.
//
// A member requests to join a venture by creating an ownership grant with an
// amount and a requested integer share. The request posts NO money and changes
// NO ownership. Each recorded current owner must explicitly accept; any
// rejection kills the grant. On unanimous acceptance the service atomically:
//   1. posts the equity capital journal entry (member investment asset +
//      member cash; venture cash + contributed capital),
//   2. dilutes existing owners pro-rata with integer largest-remainder math
//      so the total is exactly <= 100,
//   3. inserts the grantee's ownership row,
//   4. inserts an equity_contributions row, and
//   5. records the accepted grant outcome and consent evidence.
// ---------------------------------------------------------------------------

async function hasTableSafe(db, table) {
  return hasTable(db, table);
}

// Derive the current status of a grant from its outcome and consents.
// Returns 'pending', 'accepted', or 'rejected'.
async function getGrantStatus(db, grantId) {
  const outcome = await db.get(
    'SELECT decision FROM ownership_grant_outcomes WHERE grant_id = ?',
    [grantId]
  );
  if (outcome) return outcome.decision;
  const rejected = await db.get(
    "SELECT 1 FROM ownership_grant_consents WHERE grant_id = ? AND decision = 'rejected' LIMIT 1",
    [grantId]
  );
  if (rejected) return 'rejected';
  return 'pending';
}

// Load a grant with its derived status and the current owners of its venture.
async function getGrantWithStatus(db, grantId) {
  const grant = await db.get('SELECT * FROM ownership_grants WHERE id = ?', [grantId]);
  if (!grant) throw new Error(`Unknown ownership grant: ${grantId}`);
  const outcome = await db.get(
    'SELECT * FROM ownership_grant_outcomes WHERE grant_id = ?',
    [grantId]
  );
  let status = outcome?.decision ?? 'pending';
  if (!outcome) {
    const rejected = await db.get(
      "SELECT 1 FROM ownership_grant_consents WHERE grant_id = ? AND decision = 'rejected' LIMIT 1",
      [grantId]
    );
    if (rejected) status = 'rejected';
  }
  const owners = await db.all(
    'SELECT member_id, share FROM venture_owners WHERE venture_id = ? ORDER BY member_id',
    [grant.venture_id]
  );
  const consents = await db.all(
    'SELECT owner_id, decision FROM ownership_grant_consents WHERE grant_id = ?',
    [grantId]
  );
  return { ...grant, status, outcome: outcome ?? null, owners, consents };
}

// List grants for a venture with derived status. Used by the API to show
// pending consent requests to current owners.
export async function listVentureGrants({ db, ventureId }) {
  const grants = await db.all(
    'SELECT * FROM ownership_grants WHERE venture_id = ? ORDER BY created_at, id',
    [ventureId]
  );
  const result = [];
  for (const grant of grants) {
    const status = await getGrantStatus(db, grant.id);
    const consents = await db.all(
      'SELECT owner_id, decision FROM ownership_grant_consents WHERE grant_id = ?',
      [grant.id]
    );
    const outcome = await db.get(
      'SELECT * FROM ownership_grant_outcomes WHERE grant_id = ?',
      [grant.id]
    );
    result.push({
      id: grant.id,
      ventureId: grant.venture_id,
      granteeId: grant.grantee_id,
      amount: grant.amount,
      requestedShare: grant.requested_share,
      status,
      consents: consents.map((c) => ({ ownerId: c.owner_id, decision: c.decision })),
      resolvedAt: outcome?.resolved_at ?? null,
      journalEntryId: outcome?.journal_entry_id ?? null
    });
  }
  return result;
}

async function existingGrantRequestResponse(db, key, { venture, actor, amount, requestedShare }) {
  const existing = await db.get(
    'SELECT * FROM ownership_grants WHERE idempotency_key = ?',
    [key]
  );
  if (!existing) return null;
  if (existing.venture_id !== venture.id || existing.season_id !== venture.season_id ||
      existing.grantee_id !== actor.id || existing.amount !== amount ||
      existing.requested_share !== requestedShare) {
    throw idempotencyConflict();
  }
  const status = await getGrantStatus(db, existing.id);
  return { status: 'duplicate', grantId: existing.id, grantStatus: status };
}

// A member requests to join a venture. Creates a pending ownership grant;
// posts NO money and changes NO ownership. The grantee's request counts as
// their consent. Idempotent on idempotencyKey: exact replay returns the
// existing grant; a changed amount/share conflicts.
export async function requestOwnershipGrant({
  db,
  actor,
  ventureId,
  amount,
  requestedShare,
  idempotencyKey,
  seasonId = null,
  occurredAt = nowIso(),
  inputMoneyScale = 'orbs'
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(venture);
  await requireVentureAccess(db, actor, venture);
  const moneyScale = await getMoneyScale(db, venture.season_id);
  amount = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  assertOrbAmount(requestedShare, { allowZero: false });
  if (requestedShare > 100) throw new RangeError('Requested ownership share cannot exceed 100');
  const hasGrantsTable = await hasTableSafe(db, 'ownership_grants');
  if (!hasGrantsTable) {
    throw new Error('ownership grant schema not available; run migration 0013');
  }

  // The grantee must not already be a recorded owner.
  const existingOwner = await db.get(
    'SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ?',
    [ventureId, actor.id]
  );
  if (existingOwner) {
    throw new Error('forbidden: actor is already a recorded venture owner');
  }

  // Idempotency: replay with the same key returns the existing grant.
  if (typeof idempotencyKey === 'string' && idempotencyKey.length > 0) {
    const duplicate = await existingGrantRequestResponse(db, idempotencyKey, {
      venture, actor, amount, requestedShare
    });
    if (duplicate) return duplicate;
  }

  // Grant IDs are opaque server-generated identifiers. Idempotency keys may
  // contain scoped actor/venture text and must never leak through API rows.
  const grantId = `grant:${crypto.randomUUID()}`;

  try {
    await db.batch([
      {
        sql: `INSERT INTO ownership_grants
                (id, venture_id, season_id, grantee_id, amount, requested_share, idempotency_key, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [grantId, ventureId, venture.season_id, actor.id, amount, requestedShare, idempotencyKey ?? grantId, occurredAt]
      }
    ]);
  } catch (error) {
    if (typeof idempotencyKey === 'string' && idempotencyKey.length > 0) {
      const duplicate = await existingGrantRequestResponse(db, idempotencyKey, {
        venture, actor, amount, requestedShare
      });
      if (duplicate) return duplicate;
    }
    throw error;
  }
  return { status: 'pending', grantId, ventureId, granteeId: actor.id, amount, requestedShare };
}

function assertGrantVenture(grant, ventureId) {
  if (ventureId !== null && ventureId !== undefined && grant.venture_id !== ventureId) {
    const error = new Error('grant_venture_mismatch');
    error.status = 404;
    throw error;
  }
}

function grantHasUnanimousAcceptance(grant) {
  if (grant.owners.length === 0 || grant.consents.some((consent) => consent.decision === 'rejected')) {
    return false;
  }
  const accepted = new Set(
    grant.consents.filter((consent) => consent.decision === 'accepted').map((consent) => consent.owner_id)
  );
  return grant.owners.every((owner) => accepted.has(owner.member_id));
}

function acceptedGrantDuplicate(grant) {
  return {
    status: 'duplicate',
    grantId: grant.id,
    grantStatus: 'accepted',
    journalEntryId: grant.outcome?.journal_entry_id ?? null
  };
}

async function verifyAcceptedGrantReplay(db, grant, actor, idempotencyKey) {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0) return;
  const keyedEntry = await db.get(
    'SELECT id FROM journal_entries WHERE idempotency_key = ?',
    [idempotencyKey]
  );
  if (!keyedEntry) return;
  // A key reuse for another entry, or by a different accepting owner, is not
  // an exact replay. Concurrent losers have no keyed entry and remain benign
  // duplicates through the finalization race handler.
  if (keyedEntry.id !== grant.outcome?.journal_entry_id || grant.outcome?.resolved_by !== actor.id) {
    throw idempotencyConflict();
  }
}

async function finalizeOwnershipGrant({ db, actor, grant, idempotencyKey, occurredAt }) {
  const granteeId = grant.grantee_id;
  const amount = grant.amount;
  const requestedShare = grant.requested_share;
  const acceptanceKey = typeof idempotencyKey === 'string' && idempotencyKey.length > 0
    ? idempotencyKey
    : `accept:${grant.id}`;
  const consentStatement = {
    sql: `INSERT INTO ownership_grant_consents (grant_id, owner_id, decision, created_at)
          VALUES (?, ?, 'accepted', ?)
          ON CONFLICT(grant_id, owner_id) DO NOTHING`,
    params: [grant.id, actor.id, occurredAt]
  };

  try {
    const venture = await getVenture(db, grant.venture_id);
    assertVentureNotClosed(venture);
    const dilution = computeDilutedOwnership(
      grant.owners.map((owner) => ({ memberId: owner.member_id, share: owner.share })),
      requestedShare
    );
    const accounts = await ventureAccounts(db, venture.season_id, grant.venture_id);
    const { cash: ventureCash, contributedCapital } = accounts;
    const memberCash = await ensureAccount(db, {
      seasonId: venture.season_id, ownerType: 'member', ownerId: granteeId,
      code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
    });
    const investment = await ensureAccount(db, {
      seasonId: venture.season_id, ownerType: 'member', ownerId: granteeId,
      code: `investment-${grant.venture_id}`, name: `Investment in venture ${grant.venture_id}`,
      category: 'asset', statementGroup: 'investment'
    });
    const entry = {
      id: `entry:${acceptanceKey}`,
      seasonId: venture.season_id,
      idempotencyKey: acceptanceKey,
      memo: `Ownership grant acceptance: ${granteeId} joins ${grant.venture_id} for ${amount} Orbs at ${requestedShare}%`,
      occurredAt,
      metadata: {
        actorId: actor.id,
        operation: 'ownership_grant_acceptance',
        entityType: 'venture',
        entityId: grant.venture_id,
        requestIdentity: acceptanceKey
      },
      requestPayload: {
        operation: 'ownership_grant_acceptance',
        ventureId: grant.venture_id,
        grantId: grant.id,
        granteeId,
        acceptingOwnerId: actor.id,
        amount,
        requestedShare
      },
      lines: [
        { accountId: investment.id, description: 'Investment asset', debit: amount, credit: 0 },
        { accountId: memberCash.id, description: 'Investor payment', debit: 0, credit: amount },
        { accountId: ventureCash.id, description: 'Contributed cash', debit: amount, credit: 0 },
        { accountId: contributedCapital.id, description: 'Contributed capital', debit: 0, credit: amount }
      ]
    };

    if ((await availableCash(db, memberCash.id)) < amount) {
      throw new RangeError('Insufficient member cash for this equity contribution');
    }

    // The outcome insert is deliberately not ON CONFLICT DO NOTHING. If another
    // finalizer wins, this batch rolls back rather than posting a second capital
    // entry or applying a second dilution. The catch below returns the winner's
    // accepted outcome to the loser.
    const additionalStatements = [consentStatement];
    const dilutedMap = new Map(dilution.diluted.map((entry) => [entry.memberId, entry.share]));
    for (const owner of grant.owners) {
      const newShare = dilutedMap.get(owner.member_id);
      if (newShare === undefined || newShare === 0) {
        additionalStatements.push({
          sql: 'DELETE FROM venture_owners WHERE venture_id = ? AND member_id = ?',
          params: [grant.venture_id, owner.member_id]
        });
      } else if (newShare !== owner.share) {
        additionalStatements.push({
          sql: 'UPDATE venture_owners SET share = ? WHERE venture_id = ? AND member_id = ?',
          params: [newShare, grant.venture_id, owner.member_id]
        });
      }
    }
    additionalStatements.push(
      {
        sql: 'INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, ?)',
        params: [grant.venture_id, granteeId, requestedShare]
      },
      {
        sql: `INSERT INTO equity_contributions
                (id, venture_id, season_id, investor_id, amount, ownership_share, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          `equity:${acceptanceKey}`,
          grant.venture_id,
          venture.season_id,
          granteeId,
          amount,
          requestedShare,
          acceptanceKey,
          entry.id,
          occurredAt
        ]
      },
      {
        sql: `INSERT INTO ownership_grant_outcomes
                (grant_id, decision, journal_entry_id, resolved_at, resolved_by)
              VALUES (?, 'accepted', ?, ?, ?)`,
        params: [grant.id, entry.id, occurredAt, actor.id]
      }
    );

    const result = await postJournalEntry(db, entry, { additionalStatements });
    if (result.status === 'duplicate') {
      const latest = await getGrantWithStatus(db, grant.id);
      if (latest.status === 'accepted') return acceptedGrantDuplicate(latest);
      throw idempotencyConflict();
    }
    return {
      status: 'accepted',
      grantId: grant.id,
      grantStatus: 'accepted',
      journalEntryId: result.entryId,
      granteeId,
      amount,
      requestedShare,
      diluted: dilution.diluted,
      removed: dilution.removed
    };
  } catch (error) {
    // A concurrent finalizer may have committed while this request was being
    // prepared. Never turn that benign race into a second posting or a false
    // conflict; return the single accepted outcome instead.
    const latest = await getGrantWithStatus(db, grant.id);
    if (latest.status === 'accepted') return acceptedGrantDuplicate(latest);
    if (latest.status === 'rejected') throw new Error('grant_already_rejected');
    throw error;
  }
}

// A recorded current owner accepts a pending grant. Consent is recorded first,
// then current consents are re-read: an already-recorded consent can therefore
// trigger finalization after another owner's concurrent consent. Finalization
// itself is one atomic batch and has exactly one winning outcome.
export async function acceptOwnershipGrant({
  db,
  actor,
  grantId,
  ventureId = null,
  idempotencyKey,
  seasonId = null,
  occurredAt = nowIso()
}) {
  if (!await hasTableSafe(db, 'ownership_grants')) {
    throw new Error('ownership grant schema not available; run migration 0013');
  }
  let grant = await getGrantWithStatus(db, grantId);
  assertGrantVenture(grant, ventureId);
  const venture = await getVenture(db, grant.venture_id, seasonId ?? actor?.seasonId);
  const isCurrentOwner = grant.owners.some((owner) => owner.member_id === actor.id);
  const hasConsent = grant.consents.some((consent) => consent.owner_id === actor.id);
  if (grant.status === 'pending') assertVentureNotClosed(venture);

  if (grant.status === 'pending') {
    await requireVentureOwner(db, actor, venture);
  } else {
    // Replays remain owner/consent authorized even if a 100% grant later
    // diluted the accepting owner out of the venture.
    await requireVentureAccess(db, actor, venture);
    if (!isCurrentOwner && !hasConsent) {
      throw new Error('forbidden: only recorded venture owners can manage this venture');
    }
  }

  if (grant.status === 'accepted') {
    await verifyAcceptedGrantReplay(db, grant, actor, idempotencyKey);
    return acceptedGrantDuplicate(grant);
  }
  if (grant.status === 'rejected') throw new Error('grant_already_rejected');

  const latestVenture = await getVenture(db, grant.venture_id, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(latestVenture);
  const priorConsent = grant.consents.find((consent) => consent.owner_id === actor.id);
  if (priorConsent?.decision === 'rejected') throw new Error('grant_already_rejected');
  const consentStatement = {
    sql: `INSERT INTO ownership_grant_consents (grant_id, owner_id, decision, created_at)
          VALUES (?, ?, 'accepted', ?)
          ON CONFLICT(grant_id, owner_id) DO NOTHING`,
    params: [grantId, actor.id, occurredAt]
  };

  if (!priorConsent) {
    try {
      await db.batch([consentStatement]);
    } catch (error) {
      // A concurrent consent/rejection may have won the insert race. Re-read
      // below; only propagate if it did not resolve the grant or record us.
      const latest = await getGrantWithStatus(db, grantId);
      if (latest.status === 'accepted') return acceptedGrantDuplicate(latest);
      if (latest.status === 'rejected') throw new Error('grant_already_rejected');
      if (!latest.consents.some((consent) => consent.owner_id === actor.id)) throw error;
    }
  }

  // Always re-read after an accept attempt, including an already-consented
  // replay. This closes the two-owner stale-read dead end.
  grant = await getGrantWithStatus(db, grantId);
  assertGrantVenture(grant, ventureId);
  if (grant.status === 'accepted') {
    await verifyAcceptedGrantReplay(db, grant, actor, idempotencyKey);
    return acceptedGrantDuplicate(grant);
  }
  if (grant.status === 'rejected') throw new Error('grant_already_rejected');
  if (!grant.owners.some((owner) => owner.member_id === actor.id)) {
    throw new Error('forbidden: only recorded venture owners can manage this venture');
  }

  if (!grantHasUnanimousAcceptance(grant)) {
    return {
      status: priorConsent ? 'duplicate' : 'consent_recorded',
      grantId,
      grantStatus: 'pending'
    };
  }
  return finalizeOwnershipGrant({ db, actor, grant, idempotencyKey, occurredAt });
}

// A recorded current owner rejects a pending grant. The rejection is recorded
// as a consent + outcome; nothing is posted and no ownership changes.
export async function rejectOwnershipGrant({
  db,
  actor,
  grantId,
  ventureId = null,
  seasonId = null,
  occurredAt = nowIso()
}) {
  if (!await hasTableSafe(db, 'ownership_grants')) {
    throw new Error('ownership grant schema not available; run migration 0013');
  }
  const grant = await getGrantWithStatus(db, grantId);
  assertGrantVenture(grant, ventureId);
  const venture = await getVenture(db, grant.venture_id, seasonId ?? actor?.seasonId);
  const isCurrentOwner = grant.owners.some((owner) => owner.member_id === actor.id);
  const hasConsent = grant.consents.some((consent) => consent.owner_id === actor.id);
  if (grant.status === 'pending') assertVentureNotClosed(venture);
  if (grant.status === 'pending') {
    await requireVentureOwner(db, actor, venture);
  } else {
    await requireVentureAccess(db, actor, venture);
    if (!isCurrentOwner && !hasConsent) {
      throw new Error('forbidden: only recorded venture owners can manage this venture');
    }
  }
  if (grant.status === 'accepted') throw new Error('grant_already_accepted');
  if (grant.status === 'rejected') return { status: 'duplicate', grantId, grantStatus: 'rejected' };

  const latestVenture = await getVenture(db, grant.venture_id, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(latestVenture);
  const alreadyConsented = grant.consents.find((consent) => consent.owner_id === actor.id);
  if (alreadyConsented) {
    if (alreadyConsented.decision === 'rejected') {
      return { status: 'duplicate', grantId, grantStatus: 'rejected' };
    }
    throw new Error('grant_already_accepted_by_owner');
  }

  try {
    // Both inserts are plain: a concurrent accept/reject decision for the same
    // owner, or a concurrent finalization by another owner, must roll this
    // batch back rather than leave contradictory consent/outcome evidence.
    await db.batch([
      {
        sql: `INSERT INTO ownership_grant_consents (grant_id, owner_id, decision, created_at)
              VALUES (?, ?, 'rejected', ?)`,
        params: [grantId, actor.id, occurredAt]
      },
      {
        sql: `INSERT INTO ownership_grant_outcomes (grant_id, decision, resolved_at, resolved_by)
              VALUES (?, 'rejected', ?, ?)`,
        params: [grantId, occurredAt, actor.id]
      }
    ]);
  } catch (error) {
    const latest = await getGrantWithStatus(db, grantId);
    if (latest.status === 'rejected') return { status: 'duplicate', grantId, grantStatus: 'rejected' };
    if (latest.status === 'accepted') throw new Error('grant_already_accepted');
    throw error;
  }
  return { status: 'rejected', grantId, grantStatus: 'rejected' };
}

export async function recordDistribution({ db, actor, ventureId, amount, idempotencyKey, seasonId = null, legacyIdempotencyKey = null, occurredAt = nowIso(), inputMoneyScale = 'orbs' }) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  assertVentureNotClosed(venture);
  await requireVentureAccess(db, actor, venture);
  const moneyScale = await getMoneyScale(db, venture.season_id);
  amount = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  const owners = await db.all('SELECT member_id, share FROM venture_owners WHERE venture_id = ? ORDER BY member_id', [
    ventureId
  ]);
  if (!owners.some((owner) => owner.member_id === actor.id)) {
    throw new Error('Only recorded venture owners can receive distributions');
  }
  assertOrbAmount(amount, { allowZero: false });

  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const { cash: ventureCash, contributedCapital } = accounts;

  const payouts = computeProRataDistribution(
    amount,
    owners.map((owner) => ({ memberId: owner.member_id, share: owner.share }))
  );
  const capitalCache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    contributedCapital.id
  ]);
  let remainingCapital = capitalCache ? capitalCache.credit_total - capitalCache.debit_total : 0;
  const lines = [];

  for (const payout of payouts) {
    if (payout.amount === 0) continue;
    const memberCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    const investment = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: `investment-${ventureId}`, name: `Investment in venture ${ventureId}`, category: 'asset', statementGroup: 'investment' });
    const investmentBasis = Math.max(0, await accountBalance(db, investment.id));
    // Return recorded capital first, never driving an investment asset below
    // zero. Any remainder is a distribution of venture earnings, recorded as
    // investment income to the member and contra-equity for the venture.
    const capital = Math.min(payout.amount, investmentBasis, Math.max(0, remainingCapital));
    const earnings = payout.amount - capital;
    remainingCapital -= capital;
    lines.push(
      { accountId: memberCash.id, description: `Distribution to ${payout.memberId}`, debit: payout.amount, credit: 0 },
      { accountId: ventureCash.id, description: 'Distribution paid to owners', debit: 0, credit: payout.amount }
    );
    if (capital > 0) {
      lines.push(
        { accountId: investment.id, description: `Return of investment to ${payout.memberId}`, debit: 0, credit: capital },
        { accountId: contributedCapital.id, description: 'Distribution reduces contributed capital', debit: capital, credit: 0 }
      );
    }
    if (earnings > 0) {
      const distributionIncome = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: 'distribution-income', name: 'Investment Distribution Income', category: 'revenue', statementGroup: 'investment-income' });
      const ventureDistributions = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'venture', ownerId: ventureId, code: 'distributions', name: 'Owner Distributions', category: 'equity', statementGroup: 'distribution' });
      lines.push(
        { accountId: distributionIncome.id, description: `Investment distribution income to ${payout.memberId}`, debit: 0, credit: earnings },
        { accountId: ventureDistributions.id, description: 'Distribution of venture earnings', debit: earnings, credit: 0 }
      );
    }
  }

  const entry = {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Distribution of ${amount} Orbs from ${ventureId} to owners`,
    occurredAt,
    metadata: {
      actorId: actor.id,
      operation: 'distribution',
      entityType: 'venture',
      entityId: ventureId,
      requestIdentity: idempotencyKey
    },
    requestPayload: {
      operation: 'distribution',
      ventureId,
      actorId: actor.id,
      amount,
      payouts: payouts.map((p) => ({ memberId: p.memberId, amount: p.amount }))
    },
    lines
  };

  const duplicate = await alreadyPosted(db, idempotencyKey, entry, { legacyIdempotencyKey });
  if (duplicate) return duplicate;

  if ((await availableCash(db, ventureCash.id)) < amount) {
    throw new RangeError('Distribution exceeds venture available cash');
  }
  if ((await availableVentureEquity(db, venture.season_id, ventureId)) < amount) {
    throw new RangeError('Distribution exceeds eligible venture equity');
  }

  const hasRequester = await hasColumn(db, 'distributions', 'requested_by');
  const distributionStatement = hasRequester
    ? {
        sql: `INSERT INTO distributions
                (id, venture_id, season_id, amount, requested_by, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [`distribution:${idempotencyKey}`, ventureId, venture.season_id, amount, actor.id, idempotencyKey, entry.id, occurredAt]
      }
    : {
        sql: `INSERT INTO distributions (id, venture_id, season_id, amount, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [`distribution:${idempotencyKey}`, ventureId, venture.season_id, amount, idempotencyKey, entry.id, occurredAt]
      };
  const additionalStatements = [distributionStatement];
  if (await hasTable(db, 'steward_actions')) {
    additionalStatements.push({
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, ?, ?, 'venture_distribution', ?, ?)`,
      params: [
        `steward:distribution:${idempotencyKey}`,
        venture.season_id,
        actor.id,
        JSON.stringify(stewardDetailToOrbs({ ventureId, amount }, moneyScale)),
        occurredAt
      ]
    });
  }
  const result = await postJournalEntry(db, entry, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, payouts };
}
