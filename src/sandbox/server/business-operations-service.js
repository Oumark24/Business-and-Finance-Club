// Server-side business operations built on the existing immutable ledger.
// Owner-facing mutations authorize against current membership and ownership;
// scheduler operations use deterministic keys and never invent balances.

import { validateVenture } from '../domain/ventures.js';
import { orbAmountToStorage, orbInputToStorage } from '../domain/money-conversion.js';
import { estimateDailyDemand, reputationFromEvents, ventureCapacity } from '../domain/business-demand.js';
import { investmentByKey, VENTURE_INVESTMENT_CATALOG } from '../domain/business-investments.js';
import { ensureAccount } from './accounts.js';
import {
  allocateBackgroundLabor,
  backgroundLaborWeights,
  getBackgroundHousehold,
  recordBackgroundWage
} from './background-population-service.js';
import { requireActiveMembership } from './authorization.js';
import { hasColumn } from './economic-subject-service.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import {
  assertVentureActive,
  assertVentureNotClosed,
  availableCash,
  availableCashFromLedger,
  getVenture,
  isVentureOwner,
  recordOperatingExpense,
  recordSale,
  requireVentureOwner,
  ventureAccounts
} from './venture-service.js';

const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);

function nowIso() {
  return new Date().toISOString();
}

export function requiredString(value, field, max = 200) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

export function operationError(message, status = 400, code = 'validation_failed') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

export async function requireTable(db, table, migration) {
  if (!await hasTable(db, table)) {
    throw operationError(`${table} schema not available; run migration ${migration}`, 503, 'schema_not_available');
  }
}

export function scopedKey(seasonId, ventureId, actorId, action, key) {
  return ['business-operation', seasonId, ventureId, actorId, action, key]
    .map((part) => encodeURIComponent(part))
    .join(':');
}

export async function ownerContext(db, actor, ventureId, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const venture = await getVenture(db, ventureId, seasonId);
  assertVentureNotClosed(venture);
  await requireVentureOwner(db, actor, venture);
  return { membership, venture };
}

export async function leadershipContext(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: club leadership required', 403, 'forbidden');
  }
  return membership;
}

function amountStorage(value, moneyScale, inputMoneyScale, { allowZero = false } = {}) {
  if (!['orbs', 'storage'].includes(inputMoneyScale)) throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  return orbAmountToStorage(value, moneyScale, { inputMoneyScale, allowZero });
}

export function validTimestamp(value, field = 'occurredAt') {
  if (!Number.isFinite(Date.parse(value))) throw new TypeError(`${field} must be a valid timestamp`);
  return new Date(Date.parse(value)).toISOString();
}

function employeeView(row) {
  if (!row) return null;
  return {
    employeeId: row.id,
    ventureId: row.venture_id,
    memberId: row.member_id,
    alias: row.alias ?? null,
    wage: row.wage,
    active: row.active === 1,
    hiredAt: row.hired_at,
    terminatedAt: row.terminated_at ?? null
  };
}

function investmentView(row) {
  if (!row) return null;
  return {
    investmentId: row.id,
    ventureId: row.venture_id,
    investmentKey: row.investment_key,
    name: row.name,
    cost: row.cost,
    capacityDelta: row.capacity_delta,
    reputationDelta: row.reputation_delta,
    createdAt: row.created_at
  };
}

async function existingTermChange(db, key) {
  return db.get('SELECT * FROM venture_term_changes WHERE idempotency_key = ?', [key]);
}

function termChangeMatches(row, { ventureId, seasonId, actorId, model }) {
  return row && row.venture_id === ventureId && row.season_id === seasonId && row.actor_id === actorId &&
    row.new_offer === model.newOffer && row.new_price === model.newPrice &&
    row.new_unit_cost === model.newUnitCost && row.new_operating_costs === model.newOperatingCosts;
}

export async function updateVentureTerms({
  db, actor, ventureId, seasonId, input, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  await requireTable(db, 'venture_term_changes', '0019');
  const { venture } = await ownerContext(db, actor, ventureId, seasonId);
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  const storageInput = inputMoneyScale === 'storage' ? input : orbInputToStorage(input, moneyScale);
  const owners = await db.all('SELECT member_id AS memberId, share FROM venture_owners WHERE venture_id = ?', [ventureId]);
  const model = validateVenture({
    name: venture.name,
    sector: venture.sector,
    borough: venture.borough,
    status: venture.status,
    ownership: owners,
    offer: storageInput?.offer ?? venture.offer,
    price: storageInput?.price ?? venture.price,
    unitCost: storageInput?.unitCost ?? venture.unit_cost,
    operatingCosts: storageInput?.operatingCosts ?? venture.operating_costs
  });
  const change = {
    oldOffer: venture.offer,
    newOffer: model.offer,
    oldPrice: venture.price,
    newPrice: model.price,
    oldUnitCost: venture.unit_cost,
    newUnitCost: model.unitCost,
    oldOperatingCosts: venture.operating_costs,
    newOperatingCosts: model.operatingCosts
  };
  const scoped = scopedKey(seasonId, ventureId, actor.id, 'terms', key);
  const existing = await existingTermChange(db, scoped);
  if (existing) {
    if (!termChangeMatches(existing, { ventureId, seasonId, actorId: actor.id, model: change })) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { status: 'duplicate', ventureId, terms: model };
  }
  const changeId = `terms:${crypto.randomUUID()}`;
  try {
    await db.batch([
    {
      sql: `UPDATE ventures SET offer = ?, price = ?, unit_cost = ?, operating_costs = ?
             WHERE id = ? AND season_id = ?`,
      params: [model.offer, model.price, model.unitCost, model.operatingCosts, ventureId, seasonId]
    },
    {
      sql: `INSERT INTO venture_term_changes
              (id, venture_id, season_id, actor_id, idempotency_key, old_offer, new_offer,
               old_price, new_price, old_unit_cost, new_unit_cost,
               old_operating_costs, new_operating_costs, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        changeId, ventureId, seasonId, actor.id, scoped,
        change.oldOffer, change.newOffer, change.oldPrice, change.newPrice,
        change.oldUnitCost, change.newUnitCost, change.oldOperatingCosts,
        change.newOperatingCosts, validTimestamp(occurredAt)
      ]
    }
    ]);
  } catch (error) {
    const concurrent = await existingTermChange(db, scoped);
    if (concurrent && termChangeMatches(concurrent, { ventureId, seasonId, actorId: actor.id, model: change })) {
      return { status: 'duplicate', ventureId, terms: model };
    }
    throw error;
  }
  return { status: 'updated', ventureId, terms: model };
}

async function existingEmployeeChange(db, key) {
  return db.get('SELECT * FROM venture_employee_changes WHERE idempotency_key = ?', [key]);
}

export async function upsertVentureEmployee({
  db, actor, ventureId, seasonId, memberId, wage, idempotencyKey,
  inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  await requireTable(db, 'venture_employees', '0019');
  await requireTable(db, 'venture_employee_changes', '0019');
  const { venture } = await ownerContext(db, actor, ventureId, seasonId);
  requiredString(memberId, 'memberId');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = amountStorage(wage, moneyScale, inputMoneyScale, { allowZero: false });
  const targetMembership = await requireActiveMembership(db, { id: memberId, seasonId }, seasonId);
  if (!targetMembership) throw operationError('employee must be an active member of the same school', 409, 'invalid_employee');
  const ownerAssignment = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, memberId]);
  if (ownerAssignment) throw operationError('venture owners cannot be hired as employees of the same venture', 409, 'invalid_employee');
  const scoped = scopedKey(seasonId, ventureId, actor.id, 'employee', key);
  const existingChange = await existingEmployeeChange(db, scoped);
  if (existingChange) {
    if (existingChange.venture_id !== ventureId || existingChange.season_id !== seasonId ||
        existingChange.actor_id !== actor.id || existingChange.member_id !== memberId || existingChange.wage !== quantity) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return {
      status: 'duplicate',
      employee: employeeView(await db.get(
        'SELECT e.*, m.alias FROM venture_employees e LEFT JOIN members m ON m.id = e.member_id WHERE e.venture_id = ? AND e.member_id = ?',
        [ventureId, memberId]
      ))
    };
  }
  const existing = await db.get('SELECT * FROM venture_employees WHERE venture_id = ? AND member_id = ?', [ventureId, memberId]);
  const action = existing?.active === 1 ? 'wage_changed' : existing ? 'rehired' : 'hired';
  if (existing?.active === 1 && existing.wage === quantity) {
    throw operationError('employee_already_active', 409, 'employee_already_active');
  }
  const employeeId = existing?.id ?? `employee:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  // The change row stores the employee ID in its ID as well as in the current
  // assignment row. This keeps replay lookup independent of mutable wages.
  const changeId = `employee-change:${crypto.randomUUID()}`;
  try {
    await db.batch([
    existing
      ? {
          sql: `UPDATE venture_employees
                   SET wage = ?, active = 1, hired_at = ?, terminated_at = NULL
                 WHERE id = ? AND venture_id = ?`,
          params: [quantity, timestamp, employeeId, ventureId]
        }
      : {
          sql: `INSERT INTO venture_employees
                  (id, venture_id, season_id, member_id, wage, active, hired_at, terminated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, NULL)`,
          params: [employeeId, ventureId, seasonId, memberId, quantity, timestamp]
        },
    {
      sql: `INSERT INTO venture_employee_changes
              (id, venture_id, season_id, actor_id, member_id, action, wage, idempotency_key, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [changeId, ventureId, seasonId, actor.id, memberId, action, quantity, scoped, timestamp]
    }
    ]);
  } catch (error) {
    const concurrent = await existingEmployeeChange(db, scoped);
    if (concurrent && concurrent.venture_id === ventureId && concurrent.season_id === seasonId &&
        concurrent.actor_id === actor.id && concurrent.member_id === memberId && concurrent.wage === quantity) {
      return {
        status: 'duplicate',
        employee: employeeView(await db.get(
          'SELECT e.*, m.alias FROM venture_employees e LEFT JOIN members m ON m.id = e.member_id WHERE e.venture_id = ? AND e.member_id = ?',
          [ventureId, memberId]
        ))
      };
    }
    throw error;
  }
  return {
    status: action === 'wage_changed' ? 'updated' : 'created',
    employee: employeeView(await db.get('SELECT e.*, m.alias FROM venture_employees e LEFT JOIN members m ON m.id = e.member_id WHERE e.id = ?', [employeeId]))
  };
}

export async function listVentureEmployees({ db, actor, ventureId, seasonId }) {
  await requireTable(db, 'venture_employees', '0019');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const venture = await getVenture(db, ventureId, seasonId);
  const owner = await isVentureOwner(db, actor, venture);
  if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: only owners and leadership can inspect employees', 403, 'forbidden');
  }
  const rows = await db.all(
    `SELECT e.*, m.alias FROM venture_employees e
       LEFT JOIN members m ON m.id = e.member_id
      WHERE e.venture_id = ? AND e.season_id = ? ORDER BY e.hired_at, e.id`,
    [ventureId, seasonId]
  );
  return rows.map(employeeView);
}

async function ensureCityMarketAccounts(db, seasonId) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
  if (!treasury) throw new Error('treasury account missing');
  const expense = await ensureAccount(db, {
    seasonId,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'operating-expenses',
    name: 'City Operating Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  return { treasury, expense };
}

async function resolveDistress(db, operationKey, entryId, occurredAt) {
  await db.batch([{
    sql: `UPDATE venture_distress
             SET status = 'resolved', journal_entry_id = ?, resolved_at = ?
           WHERE operation_key = ? AND status = 'open'`,
    params: [entryId, occurredAt, operationKey]
  }]);
}

async function recordDistress({
  db, venture, day, operation, operationKey, amount, quantity = null,
  employeeId = null, category = null, memo = '', policyVersionId = null, occurredAt
}) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || venture.status === 'closed') return { status: 'ignored' };
  const existing = await db.get('SELECT id FROM venture_distress WHERE operation_key = ?', [operationKey]);
  if (existing) return { status: 'duplicate' };
  const distressId = `distress:${operationKey}`;
  const timestamp = validTimestamp(occurredAt);
  const statements = [{
    sql: `INSERT INTO venture_distress
            (id, venture_id, season_id, day, operation, operation_key, amount, quantity,
             employee_id, category, memo, status, policy_version_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    params: [
      distressId, venture.id, venture.season_id, day, operation, operationKey, amount,
      quantity, employeeId, category, memo, policyVersionId, timestamp
    ]
  }];
  if (await hasTable(db, 'venture_reputation_events')) {
    statements.push({
      sql: `INSERT INTO venture_reputation_events
              (id, venture_id, season_id, day, delta, reason, source_id, idempotency_key, created_at)
            VALUES (?, ?, ?, ?, -10, 'shortfall', ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        `reputation:${operationKey}:shortfall`, venture.id, venture.season_id, day,
        distressId, `reputation:${operationKey}:shortfall`, timestamp
      ]
    });
  }
  await db.batch(statements);
  return { status: 'recorded', distressId };
}

export async function recordVenturePayroll({
  db, ventureId, seasonId, employeeId, day, idempotencyKey,
  occurredAt = nowIso(), policyVersionId = null
}) {
  await requireTable(db, 'venture_payrolls', '0019');
  requiredString(idempotencyKey, 'idempotencyKey');
  if (!Number.isSafeInteger(day) || day <= 0) throw new RangeError('day must be a positive integer');
  const timestamp = validTimestamp(occurredAt);
  const venture = await getVenture(db, ventureId, seasonId);
  assertVentureActive(venture);
  const existing = await db.get('SELECT * FROM venture_payrolls WHERE idempotency_key = ?', [idempotencyKey]);
  if (existing) {
    if (existing.venture_id !== ventureId || existing.season_id !== seasonId || existing.employee_id !== employeeId || existing.day !== day) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    await resolveDistress(db, idempotencyKey, existing.journal_entry_id, timestamp);
    return { status: 'duplicate', entryId: existing.journal_entry_id, amount: existing.amount };
  }
  const employee = await db.get('SELECT * FROM venture_employees WHERE id = ? AND venture_id = ? AND season_id = ?', [employeeId, ventureId, seasonId]);
  if (!employee || employee.active !== 1) throw operationError('employee is not active', 409, 'invalid_employee');
  const ownerAssignment = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [ventureId, employee.member_id]);
  if (ownerAssignment) throw operationError('venture owners cannot receive employee wages', 409, 'invalid_employee');
  const membership = await requireActiveMembership(db, { id: employee.member_id, seasonId }, seasonId);
  if (!membership) throw operationError('employee is not an active member of this school', 409, 'invalid_employee');
  const accounts = await ventureAccounts(db, seasonId, ventureId);
  const wageExpense = await ensureAccount(db, {
    seasonId, ownerType: 'venture', ownerId: ventureId, code: 'wage-expenses',
    name: 'Venture wage expenses', category: 'expense', statementGroup: 'operating'
  });
  const base = { seasonId, ownerType: 'member', ownerId: employee.member_id };
  const memberCash = await ensureAccount(db, { ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const memberIncome = await ensureAccount(db, { ...base, code: 'income', name: 'Member Income', category: 'revenue', statementGroup: 'revenue' });
  const amount = employee.wage;
  if (await availableCash(db, accounts.cash.id) < amount) {
    throw new RangeError('Insufficient venture cash for payroll');
  }
  const entry = {
    id: `entry:${idempotencyKey}`,
    seasonId,
    policyVersionId,
    idempotencyKey,
    memo: `Payroll for ${employee.member_id} at ${venture.name} on simulated day ${day}`,
    occurredAt: timestamp,
    metadata: {
      actorId: 'system', operation: 'payroll', entityType: 'venture', entityId: ventureId,
      requestIdentity: idempotencyKey, policyVersionId
    },
    requestPayload: {
      operation: 'payroll', ventureId, seasonId, employeeId, memberId: employee.member_id,
      day, amount, wage: amount
    },
    lines: [
      { accountId: wageExpense.id, description: 'Employee wage expense', debit: amount, credit: 0 },
      { accountId: accounts.cash.id, description: 'Wage payment', debit: 0, credit: amount },
      { accountId: memberCash.id, description: 'Employee wage received', debit: amount, credit: 0 },
      { accountId: memberIncome.id, description: 'Employee wage income', debit: 0, credit: amount }
    ]
  };
  const payrollId = `payroll:${idempotencyKey}`;
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [{
      sql: `INSERT INTO venture_payrolls
              (id, venture_id, season_id, employee_id, member_id, day, amount,
               idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [payrollId, ventureId, seasonId, employeeId, employee.member_id, day, amount, idempotencyKey, entry.id, timestamp]
    }]
  });
  const entryId = result.entryId ?? entry.id;
  await resolveDistress(db, idempotencyKey, entryId, timestamp);
  return { status: result.status, entryId, amount };
}

export async function getVentureManagement({ db, actor, ventureId, seasonId }) {
  await requireTable(db, 'venture_distress', '0019');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const venture = await getVenture(db, ventureId, seasonId);
  const owner = await isVentureOwner(db, actor, venture);
  if (!owner && !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: only owners and leadership can inspect management records', 403, 'forbidden');
  }
  const [employees, purchases, distress, terms, reputationEvents] = await Promise.all([
    db.all('SELECT e.*, m.alias FROM venture_employees e LEFT JOIN members m ON m.id = e.member_id WHERE e.venture_id = ? ORDER BY e.hired_at, e.id', [ventureId]),
    db.all('SELECT * FROM venture_investment_purchases WHERE venture_id = ? ORDER BY created_at, id', [ventureId]),
    db.all('SELECT * FROM venture_distress WHERE venture_id = ? ORDER BY day, id', [ventureId]),
    db.all('SELECT * FROM venture_term_changes WHERE venture_id = ? ORDER BY created_at, id', [ventureId]),
    db.all('SELECT * FROM venture_reputation_events WHERE venture_id = ? ORDER BY created_at, id', [ventureId])
  ]);
  return {
    ventureId,
    employees: employees.map(employeeView),
    investments: purchases.map(investmentView),
    distress: distress.map((row) => ({
      id: row.id, day: row.day, operation: row.operation, amount: row.amount,
      quantity: row.quantity ?? null, status: row.status, memo: row.memo,
      createdAt: row.created_at, resolvedAt: row.resolved_at ?? null
    })),
    termChanges: terms.map((row) => ({
      id: row.id, oldOffer: row.old_offer, newOffer: row.new_offer,
      oldPrice: row.old_price, newPrice: row.new_price,
      oldUnitCost: row.old_unit_cost, newUnitCost: row.new_unit_cost,
      oldOperatingCosts: row.old_operating_costs, newOperatingCosts: row.new_operating_costs,
      createdAt: row.created_at
    })),
    reputation: {
      score: reputationFromEvents(reputationEvents),
      events: reputationEvents.map((row) => ({
        day: row.day, delta: row.delta, reason: row.reason, createdAt: row.created_at
      }))
    }
  };
}

export async function listInvestmentOptions({ db, seasonId }) {
  const moneyScale = await getMoneyScale(db, seasonId);
  return VENTURE_INVESTMENT_CATALOG.map((investment) => ({
    key: investment.key,
    name: investment.name,
    description: investment.description,
    cost: orbAmountToStorage(investment.costOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: false }),
    capacityDelta: investment.capacityDelta,
    reputationDelta: investment.reputationDelta
  }));
}

export async function purchaseVentureInvestment({
  db, actor, ventureId, seasonId, investmentKey, idempotencyKey,
  inputMoneyScale = 'orbs', occurredAt = nowIso(), policyVersionId = null
}) {
  await requireTable(db, 'venture_investment_purchases', '0019');
  const { venture } = await ownerContext(db, actor, ventureId, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  const investment = investmentByKey(investmentKey);
  if (!investment) throw new RangeError('Unknown predefined investment');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  // Catalog costs are server-owned Orbs, never a client-supplied amount.
  const cost = orbAmountToStorage(investment.costOrbs, moneyScale, { inputMoneyScale: 'orbs', allowZero: false });
  const scoped = scopedKey(seasonId, ventureId, actor.id, 'investment', key);
  const existing = await db.get('SELECT * FROM venture_investment_purchases WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.venture_id !== ventureId || existing.season_id !== seasonId || existing.investment_key !== investment.key || existing.cost !== cost) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { status: 'duplicate', purchase: investmentView(existing) };
  }
  const accounts = await ventureAccounts(db, seasonId, ventureId);
  const investmentAsset = await ensureAccount(db, {
    seasonId, ownerType: 'venture', ownerId: ventureId, code: 'investment-assets',
    name: 'Venture investment assets', category: 'asset', statementGroup: 'investment'
  });
  if (await availableCash(db, accounts.cash.id) < cost) throw new RangeError('Insufficient venture cash for investment');
  const timestamp = validTimestamp(occurredAt);
  const purchaseId = `investment:${crypto.randomUUID()}`;
  const entry = {
    id: `entry:${scoped}`,
    seasonId,
    policyVersionId,
    idempotencyKey: scoped,
    memo: `${investment.name} for ${venture.name}`,
    occurredAt: timestamp,
    metadata: {
      actorId: actor.id, operation: 'venture_investment', entityType: 'venture', entityId: ventureId,
      requestIdentity: scoped, policyVersionId
    },
    requestPayload: {
      operation: 'venture_investment', ventureId, actorId: actor.id, investmentKey: investment.key,
      amount: cost, capacityDelta: investment.capacityDelta, reputationDelta: investment.reputationDelta
    },
    lines: [
      { accountId: investmentAsset.id, description: investment.name, debit: cost, credit: 0 },
      { accountId: accounts.cash.id, description: 'Investment payment', debit: 0, credit: cost }
    ]
  };
  const statements = [{
    sql: `INSERT INTO venture_investment_purchases
            (id, venture_id, season_id, investment_key, name, cost, capacity_delta,
             reputation_delta, idempotency_key, journal_entry_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(idempotency_key) DO NOTHING`,
    params: [
      purchaseId, ventureId, seasonId, investment.key, investment.name, cost,
      investment.capacityDelta, investment.reputationDelta, scoped, entry.id, timestamp
    ]
  }];
  if (investment.reputationDelta !== 0 && await hasTable(db, 'venture_reputation_events')) {
    statements.push({
      sql: `INSERT INTO venture_reputation_events
              (id, venture_id, season_id, day, delta, reason, source_id, idempotency_key, created_at)
            VALUES (?, ?, ?, 0, ?, 'investment', ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        `reputation:${scoped}:investment`, ventureId, seasonId, investment.reputationDelta,
        purchaseId, `reputation:${scoped}:investment`, timestamp
      ]
    });
  }
  const result = await postJournalEntry(db, entry, { additionalStatements: statements });
  const purchase = await db.get('SELECT * FROM venture_investment_purchases WHERE idempotency_key = ?', [scoped]);
  return { status: result.status, purchase: investmentView(purchase), entryId: result.entryId ?? entry.id };
}

export async function getVentureReputation({ db, ventureId, seasonId }) {
  const venture = await getVenture(db, ventureId, seasonId);
  const events = await db.all('SELECT delta FROM venture_reputation_events WHERE venture_id = ? AND season_id = ?', [ventureId, seasonId]);
  return { ventureId, reputation: reputationFromEvents(events), eventCount: events.length };
}

async function retryDistress(db, seasonId) {
  await requireTable(db, 'venture_distress', '0019');
  const rows = await db.all(
    `SELECT * FROM venture_distress WHERE season_id = ? AND status = 'open' ORDER BY day, id`,
    [seasonId]
  );
  let resolved = 0;
  const errors = [];
  for (const row of rows) {
    try {
      let result;
      if (row.operation === 'operating_expense') {
        result = await recordOperatingExpense({
          db, actor: { id: 'system', seasonId }, ventureId: row.venture_id,
          amount: row.amount, inputMoneyScale: 'storage', category: row.category ?? 'operating',
          memo: row.memo, idempotencyKey: row.operation_key, seasonId, occurredAt: row.created_at,
          internal: true
        });
      } else if (row.operation === 'payroll') {
        result = await recordVenturePayroll({
          db, ventureId: row.venture_id, seasonId, employeeId: row.employee_id,
          day: row.day, idempotencyKey: row.operation_key, occurredAt: row.created_at,
          policyVersionId: row.policy_version_id
        });
      } else if (row.operation === 'sale') {
        const { treasury, expense } = await ensureCityMarketAccounts(db, seasonId);
        result = await recordSale({
          db, actor: { id: 'system', seasonId }, ventureId: row.venture_id,
          quantity: row.quantity, idempotencyKey: row.operation_key, seasonId,
          occurredAt: row.created_at, internal: true, day: row.day,
          buyer: { type: 'market', cashAccountId: treasury.id, expenseAccountId: expense.id, label: 'shared market' }
        });
      } else {
        throw new Error('unknown distress operation');
      }
      if (result?.status === 'posted' || result?.status === 'duplicate') {
        await resolveDistress(db, row.operation_key, result.entryId ?? row.journal_entry_id, nowIso());
        resolved += 1;
      }
    } catch (error) {
      // Expected cash/inventory shortfalls remain open and retryable. Unexpected
      // errors are returned to the scheduler without posting a false success.
      if (!/Insufficient|insufficient|not active|invalid_employee/.test(error?.message ?? '')) {
        errors.push({ operationKey: row.operation_key, error: error?.message ?? 'distress_retry_failed' });
      }
    }
  }
  return { resolved, errors };
}

async function householdOpeningCash(db, seasonId, household, day) {
  const current = await availableCashFromLedger(db, household.accounts.cash.id);
  const wagePrefix = `background-wage:${seasonId}:day:${day}:`;
  const salePrefix = `background-sale:${seasonId}:day:${day}:`;
  const flow = await db.get(
    `SELECT COALESCE(SUM(jl.debit), 0) AS debits, COALESCE(SUM(jl.credit), 0) AS credits
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.season_id = ? AND jl.account_id = ?
        AND (je.idempotency_key LIKE ? OR je.idempotency_key LIKE ?)`,
    [seasonId, household.accounts.cash.id, `${wagePrefix}%`, `${salePrefix}%`]
  );
  const opening = current - (flow?.debits ?? 0) + (flow?.credits ?? 0);
  if (!Number.isSafeInteger(opening) || opening < 0) {
    throw new RangeError('Background household opening cash is invalid');
  }
  return opening;
}

// Process one simulated day for all active ventures. Demand is projected from
// price, competition, reputation, and capacity; actual sales, payroll, and
// expenses still go through their respective ledger services.
export async function processBusinessDay({ db, seasonId, day, occurredAt, policy }) {
  if (!await hasTable(db, 'venture_distress') || !await hasTable(db, 'venture_employees')) {
    return { skipped: true, posted: 0, shortfalls: 0, retried: 0 };
  }
  if (!Number.isSafeInteger(day) || day <= 0) throw new RangeError('day must be a positive integer');
  const timestamp = validTimestamp(occurredAt);
  const retry = await retryDistress(db, seasonId);
  const ventures = await db.all("SELECT * FROM ventures WHERE season_id = ? AND status = 'active' ORDER BY id", [seasonId]);
  const allVentures = await db.all('SELECT * FROM ventures WHERE season_id = ?', [seasonId]);
  const { treasury, expense } = await ensureCityMarketAccounts(db, seasonId);
  const marketBuyer = { type: 'market', cashAccountId: treasury.id, expenseAccountId: expense.id, label: 'shared market' };
  const config = policy?.config ?? JSON.parse(policy?.config_json ?? '{}');
  const backgroundWeight = await hasTable(db, 'residents')
    ? (await db.get(
        "SELECT COALESCE(SUM(spending_weight), 0) AS weight FROM residents WHERE season_id = ? AND population_tier = 'background' AND status = 'active'",
        [seasonId]
      ))?.weight ?? 0
    : 0;
  const simulatedDemand = config.baselineDemandEnabled === true;
  const backgroundHousehold = await getBackgroundHousehold({ db, seasonId });
  const backgroundLabor = backgroundHousehold
    ? await backgroundLaborWeights({ db, seasonId })
    : {};
  const ventureStates = [];
  for (const venture of ventures) {
    const purchases = await db.all('SELECT capacity_delta FROM venture_investment_purchases WHERE venture_id = ?', [venture.id]);
    const reputationEvents = await db.all('SELECT delta FROM venture_reputation_events WHERE venture_id = ?', [venture.id]);
    const reputation = reputationFromEvents(reputationEvents);
    const capacity = ventureCapacity(purchases);
    ventureStates.push({
      venture, purchases, reputation, capacity,
      demandInput: { venture, competitors: allVentures, reputation, capacity, backgroundWeight }
    });
  }
  // Stored wage allocations remain commitments on a partial replay, even if a
  // venture has since closed. Legacy rows without labor_weight conservatively
  // reserve the whole industry weight; immutable history is never rewritten.
  const hasRecordedLaborWeight = simulatedDemand && backgroundHousehold
    ? await hasColumn(db, 'background_wages', 'labor_weight')
    : false;
  const recordedWages = simulatedDemand && backgroundHousehold
    ? await db.all(
        `SELECT venture_id, industry${hasRecordedLaborWeight ? ', labor_weight' : ', NULL AS labor_weight'}
           FROM background_wages WHERE season_id = ? AND day = ?`,
        [seasonId, day]
      )
    : [];
  const recordedWageVentureIds = new Set(recordedWages.map((row) => row.venture_id));
  const committedLabor = Object.fromEntries(Object.keys(backgroundLabor).map((industry) => [industry, 0]));
  const legacyLaborIndustries = new Set();
  for (const row of recordedWages) {
    if (!hasRecordedLaborWeight || row.labor_weight === null || row.labor_weight === undefined) {
      legacyLaborIndustries.add(row.industry);
      continue;
    }
    const weight = Number(row.labor_weight);
    if (!Number.isSafeInteger(weight) || weight < 0) throw new RangeError('Recorded background labor weight is invalid');
    const committed = (committedLabor[row.industry] ?? 0) + weight;
    if (!Number.isSafeInteger(committed)) throw new RangeError('Committed background labor weight exceeds safe integer range');
    committedLabor[row.industry] = committed;
  }
  for (const industry of legacyLaborIndustries) committedLabor[industry] = backgroundLabor[industry] ?? 0;
  const remainingLaborWeights = Object.fromEntries(
    Object.keys(backgroundLabor).map((industry) => [
      industry, Math.max(0, backgroundLabor[industry] - (committedLabor[industry] ?? 0))
    ])
  );
  // Compute only the uncommitted allocation before any venture can receive
  // wages. Existing rows are skipped, while other ventures can recover their
  // share without exceeding the industry workforce.
  const laborAllocations = simulatedDemand && backgroundHousehold
    ? allocateBackgroundLabor(
        ventureStates
          .filter((state) => !recordedWageVentureIds.has(state.venture.id))
          .map((state) => ({ ...state.venture, capacity: state.capacity, purchases: state.purchases })),
        remainingLaborWeights
      )
    : {};
  // Snapshot household purchasing power before any business activity. Wages
  // are deliberately posted in a later phase and cannot fund these purchases.
  const householdFundsAtDayStart = simulatedDemand && backgroundHousehold
    ? await householdOpeningCash(db, seasonId, backgroundHousehold, day)
    : 0;
  const existingHouseholdSales = simulatedDemand && backgroundHousehold
    ? await db.all(
        'SELECT venture_id, quantity, total_amount FROM venture_sales WHERE season_id = ? AND idempotency_key LIKE ?',
        [seasonId, `background-sale:${seasonId}:day:${day}:%`]
      )
    : [];
  const existingHouseholdSaleByVenture = new Map(existingHouseholdSales.map((sale) => [sale.venture_id, sale]));
  const activeVentureIds = new Set(ventures.map((venture) => venture.id));
  const householdFundsBefore = new Map();
  let baselineFunds = householdFundsAtDayStart;
  for (const venture of [...allVentures].sort((left, right) => left.id.localeCompare(right.id))) {
    if (activeVentureIds.has(venture.id)) householdFundsBefore.set(venture.id, baselineFunds);
    const existing = existingHouseholdSaleByVenture.get(venture.id);
    if (existing) baselineFunds -= existing.total_amount;
  }
  // New sales posted by this invocation are applied to later ventures without
  // double-counting sales that were already stored before the invocation.
  let householdFundsAdjustment = 0;
  let posted = 0;
  let shortfalls = 0;
  let skipped = 0;

  for (const state of ventureStates) {
    const { venture, capacity, demandInput } = state;
    // The aggregate household spends only cash it received from earlier wage
    // postings. Stored sales are reused on replay; new sales reduce the funds
    // available to later ventures in deterministic venture-id order.
    const householdKey = `background-sale:${seasonId}:day:${day}:venture:${venture.id}`;
    const existingHouseholdSale = existingHouseholdSaleByVenture.get(venture.id) ?? null;
    const householdFunds = simulatedDemand && backgroundHousehold
      ? Math.max(0, (householdFundsBefore.get(venture.id) ?? householdFundsAtDayStart) - householdFundsAdjustment)
      : 0;
    const householdQuantity = existingHouseholdSale
      ? existingHouseholdSale.quantity
      : simulatedDemand && backgroundHousehold && capacity > 0 && householdFunds > 0
        ? estimateDailyDemand({ ...demandInput, customerFunds: householdFunds })
        : 0;
    let householdCapacityUsed = existingHouseholdSale?.quantity ?? 0;
    if (householdQuantity > 0) {
      try {
        const result = await recordSale({
          db, actor: { id: 'system', seasonId }, ventureId: venture.id, quantity: householdQuantity,
          idempotencyKey: householdKey, seasonId, occurredAt: timestamp, internal: true,
          buyer: {
            type: 'market',
            cashAccountId: backgroundHousehold.accounts.cash.id,
            expenseAccountId: backgroundHousehold.accounts.purchases.id,
            label: 'background households'
          },
          day
        });
        if (result.status === 'posted') posted += 1;
        householdCapacityUsed = householdQuantity;
        if (!existingHouseholdSale) {
          householdFundsAdjustment += result.amount ?? householdQuantity * venture.price;
        }
        await resolveDistress(db, householdKey, result.entryId ?? `entry:${householdKey}`, timestamp);
      } catch (error) {
        if (/Insufficient venture inventory/.test(error?.message ?? '')) {
          // Unfulfilled optional demand is a counted shortfall, not a new
          // distress obligation or a request to create more inventory/cash.
          shortfalls += 1;
        } else if (/Insufficient market cash|not active|venture_not_active/.test(error?.message ?? '') || error?.code === 'venture_not_active') {
          skipped += 1;
        } else {
          throw error;
        }
      }
    }

    const remainingCapacity = Math.max(0, capacity - householdCapacityUsed);
    const projectedQuantity = simulatedDemand
      ? estimateDailyDemand({ ...demandInput, capacity: remainingCapacity })
      : 0;
    const customerFunds = projectedQuantity > 0
      ? await availableCashFromLedger(db, treasury.id)
      : 0;
    const quantity = projectedQuantity > 0
      ? estimateDailyDemand({ ...demandInput, capacity: remainingCapacity, customerFunds })
      : 0;
    if (projectedQuantity > 0 && quantity === 0) skipped += 1;
    if (quantity > 0) {
      const key = `business-sale:${seasonId}:day:${day}:venture:${venture.id}`;
      try {
        const result = await recordSale({
          db, actor: { id: 'system', seasonId }, ventureId: venture.id, quantity,
          idempotencyKey: key, seasonId, occurredAt: timestamp, internal: true,
          buyer: marketBuyer, day
        });
        if (result.status === 'posted') posted += 1;
        await resolveDistress(db, key, result.entryId ?? `entry:${key}`, timestamp);
      } catch (error) {
        if (/Insufficient venture inventory/.test(error?.message ?? '')) {
          await recordDistress({
            db, venture, day, operation: 'sale', operationKey: key,
            amount: quantity * venture.unit_cost, quantity, policyVersionId: policy?.id,
            memo: 'Simulated demand could not be fulfilled from inventory', occurredAt: timestamp
          });
          shortfalls += 1;
        } else if (/Insufficient market cash/.test(error?.message ?? '')) {
          // The shared market does not have enough cash. Do not blame the
          // venture or create money; the unfulfilled demand is simply skipped.
          skipped += 1;
        } else if (/not active|venture_not_active/.test(error?.message ?? '') || error?.code === 'venture_not_active') {
          // Closure may win the race after the active venture was selected.
          skipped += 1;
        } else {
          throw error;
        }
      }
    }

    const employees = await db.all('SELECT * FROM venture_employees WHERE venture_id = ? AND active = 1 ORDER BY id', [venture.id]);
    for (const employee of employees) {
      const key = `business-payroll:${seasonId}:day:${day}:venture:${venture.id}:employee:${employee.id}`;
      try {
        const result = await recordVenturePayroll({
          db, ventureId: venture.id, seasonId, employeeId: employee.id, day,
          idempotencyKey: key, occurredAt: timestamp, policyVersionId: policy?.id
        });
        if (result.status === 'posted') posted += 1;
      } catch (error) {
        if (/Insufficient venture cash for payroll/.test(error?.message ?? '')) {
          await recordDistress({
            db, venture, day, operation: 'payroll', operationKey: key,
            amount: employee.wage, employeeId: employee.id, policyVersionId: policy?.id,
            memo: 'Venture cash was insufficient for scheduled payroll', occurredAt: timestamp
          });
          shortfalls += 1;
        } else if (/not active|venture_not_active/.test(error?.message ?? '') || error?.code === 'venture_not_active') {
          // A closed venture must not receive new payroll or distress writes.
          skipped += 1;
        } else if (/invalid_employee|employee is not active|employee is not an active member/.test(error?.message ?? '')) {
          // Suspension or deactivation is a persistent condition, not a reason
          // to wedge the shared clock. Record the missed payroll and retry it
          // if the employee becomes eligible again.
          await recordDistress({
            db, venture, day, operation: 'payroll', operationKey: key,
            amount: employee.wage, employeeId: employee.id, policyVersionId: policy?.id,
            memo: 'Payroll skipped because the employee is not currently eligible', occurredAt: timestamp
          });
          shortfalls += 1;
        } else {
          throw error;
        }
      }
    }

    if (venture.operating_costs > 0) {
      const key = `business-expense:${seasonId}:day:${day}:venture:${venture.id}:operating`;
      try {
        const result = await recordOperatingExpense({
          db, actor: { id: 'system', seasonId }, ventureId: venture.id,
          amount: venture.operating_costs, inputMoneyScale: 'storage', category: 'operating',
          memo: `Automatic routine operating expense for ${venture.name}`, idempotencyKey: key,
          seasonId, occurredAt: timestamp, internal: true
        });
        if (result.status === 'posted') posted += 1;
        await resolveDistress(db, key, result.entryId ?? `entry:${key}`, timestamp);
      } catch (error) {
        if (/Insufficient venture cash for operating expense/.test(error?.message ?? '')) {
          await recordDistress({
            db, venture, day, operation: 'operating_expense', operationKey: key,
            amount: venture.operating_costs, category: 'operating', policyVersionId: policy?.id,
            memo: 'Venture cash was insufficient for routine operating expense', occurredAt: timestamp
          });
          shortfalls += 1;
        } else if (/not active|venture_not_active/.test(error?.message ?? '') || error?.code === 'venture_not_active') {
          skipped += 1;
        } else {
          throw error;
        }
      }
    }
  }

  // Phase 4: post background wages only after all of today's purchases and
  // other venture processing. These receipts become spending power on the
  // following simulated day, never later in this same day's business loop.
  if (simulatedDemand && backgroundHousehold) {
    for (const state of ventureStates) {
      const { venture } = state;
      const laborWeight = laborAllocations[venture.id] ?? 0;
      if (laborWeight <= 0 || recordedWageVentureIds.has(venture.id)) continue;
      const currentVenture = await db.get(
        'SELECT * FROM ventures WHERE id = ? AND season_id = ?', [venture.id, seasonId]
      );
      if (!currentVenture || currentVenture.status !== 'active' || currentVenture.sector !== venture.sector) {
        skipped += 1;
        continue;
      }
      try {
        const result = await recordBackgroundWage({
          db, venture: currentVenture, seasonId, day, household: backgroundHousehold,
          industry: currentVenture.sector, laborWeight, occurredAt: timestamp,
          policyVersionId: policy?.id
        });
        if (result.status === 'posted') posted += 1;
      } catch (error) {
        // Optional aggregate wages are skipped safely if a concurrent sale,
        // closure, or cash movement makes them unaffordable. Required member
        // payroll above retains its existing distress handling.
        if (/Insufficient|not active|venture_not_active/.test(error?.message ?? '') || error?.code === 'venture_not_active') {
          skipped += 1;
        } else {
          throw error;
        }
      }
    }
  }
  return { skipped: false, posted, shortfalls, skippedDemand: skipped, retried: retry.resolved, retryErrors: retry.errors };
}
