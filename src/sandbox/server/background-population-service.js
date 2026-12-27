// Aggregate background-household economics.
//
// The lightweight background residents are not login members and do not own
// personal ledger accounts. When the first detailed resident is assigned, this
// service creates one aggregate household per economy. It starts with zero
// cash, receives wages from ventures through the immutable ledger, and can
// spend only that wage-funded cash through the existing sale service.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { ventureCapacity } from '../domain/business-demand.js';
import { ensureAccount } from './accounts.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { hasColumn } from './economic-subject-service.js';
import { availableCashFromLedger, ventureAccounts } from './venture-service.js';

export const BACKGROUND_INDUSTRIES = Object.freeze([
  'food',
  'retail',
  'professional-services',
  'media',
  'logistics'
]);
export const BACKGROUND_WAGE_ORBS_PER_WEIGHT = 1;

function nowIso() {
  return new Date().toISOString();
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

function timestamp(value) {
  if (!Number.isFinite(Date.parse(value))) throw new TypeError('occurredAt must be a valid timestamp');
  return new Date(Date.parse(value)).toISOString();
}

function hash(value) {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 31 + value.charCodeAt(index)) >>> 0;
  }
  return result;
}

// Stable IDs distribute the bounded background population across the existing
// venture sectors. This is an aggregate modeling assumption, not a new
// per-person financial account or a user-facing industry selector.
export function backgroundIndustryForResident(resident) {
  const match = /:(\d+)$/.exec(resident?.id ?? '');
  const index = match ? Math.max(0, Number(match[1]) - 1) : hash(resident?.id ?? 'background');
  const offset = Math.floor(index / 5);
  return BACKGROUND_INDUSTRIES[(index + offset) % BACKGROUND_INDUSTRIES.length];
}

export async function householdAccounts(db, seasonId, householdId) {
  const base = { seasonId, ownerType: 'member', ownerId: householdId };
  const cash = await ensureAccount(db, {
    ...base, code: 'household-cash', name: 'Background Household Cash',
    category: 'asset', statementGroup: 'cash'
  });
  const income = await ensureAccount(db, {
    ...base, code: 'household-income', name: 'Background Household Income',
    category: 'revenue', statementGroup: 'revenue'
  });
  const purchases = await ensureAccount(db, {
    ...base, code: 'household-purchases', name: 'Background Household Purchases',
    category: 'expense', statementGroup: 'operating'
  });
  return { cash, income, purchases };
}

async function householdContext(db, seasonId) {
  if (!await hasTable(db, 'background_households')) return null;
  const household = await db.get(
    "SELECT * FROM background_households WHERE season_id = ? AND status = 'active'",
    [seasonId]
  );
  if (!household) return null;
  return { ...household, accounts: await householdAccounts(db, seasonId, household.id) };
}

export async function ensureBackgroundHousehold({ db, seasonId, occurredAt = nowIso() }) {
  if (!await hasTable(db, 'background_households')) return null;
  const timestampValue = timestamp(occurredAt);
  const householdId = `background-household:${seasonId}`;
  await db.batch([{
    sql: `INSERT INTO background_households (id, season_id, name, status, created_at)
          VALUES (?, ?, 'Background Household Aggregate', 'active', ?)
          ON CONFLICT(season_id) DO NOTHING`,
    params: [householdId, seasonId, timestampValue]
  }]);
  return householdContext(db, seasonId);
}

export async function getBackgroundHousehold({ db, seasonId }) {
  return householdContext(db, seasonId);
}

export async function backgroundLaborWeights({ db, seasonId }) {
  if (!await hasTable(db, 'residents')) return {};
  const rows = await db.all(
    `SELECT id, spending_weight FROM residents
      WHERE season_id = ? AND population_tier = 'background' AND status = 'active'`,
    [seasonId]
  );
  const weights = Object.fromEntries(BACKGROUND_INDUSTRIES.map((industry) => [industry, 0]));
  for (const resident of rows) {
    const weight = Number(resident.spending_weight);
    if (!Number.isSafeInteger(weight) || weight <= 0) continue;
    const industry = backgroundIndustryForResident(resident);
    weights[industry] += weight;
    if (!Number.isSafeInteger(weights[industry])) {
      throw new RangeError('Background labor weight exceeds safe integer range');
    }
  }
  return weights;
}

// Allocate each industry's bounded background workforce once, across all
// active ventures in that industry. Capacity-proportional largest-remainder
// allocation is deterministic and uses BigInt so large weights cannot overflow.
// The returned values are labor weights, not Orbs or wage payments.
export function allocateBackgroundLabor(ventures = [], laborWeights = {}) {
  const allocations = Object.fromEntries(ventures.map((venture) => [venture.id, 0]));
  const candidatesByIndustry = new Map(BACKGROUND_INDUSTRIES.map((industry) => [industry, []]));
  for (const venture of ventures) {
    if (!venture?.id || venture.status !== 'active' || !candidatesByIndustry.has(venture.sector)) continue;
    const capacity = Number.isSafeInteger(venture.capacity)
      ? venture.capacity
      : ventureCapacity(venture.purchases ?? []);
    if (!Number.isSafeInteger(capacity) || capacity < 0) {
      throw new RangeError('Background labor allocation capacity must be a non-negative safe integer');
    }
    if (capacity > 0) candidatesByIndustry.get(venture.sector).push({ venture, capacity });
  }

  for (const [industry, candidates] of candidatesByIndustry) {
    const weight = laborWeights[industry] ?? 0;
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new RangeError('Background labor weight must be a non-negative safe integer');
    }
    if (weight === 0 || candidates.length === 0) continue;
    const totalCapacity = candidates.reduce((sum, candidate) => sum + BigInt(candidate.capacity), 0n);
    const shares = candidates.map((candidate) => {
      const numerator = BigInt(weight) * BigInt(candidate.capacity);
      return {
        ...candidate,
        base: Number(numerator / totalCapacity),
        remainder: numerator % totalCapacity
      };
    });
    let remaining = weight - shares.reduce((sum, share) => sum + share.base, 0);
    // Largest remainders receive the indivisible units; venture id breaks ties.
    shares.sort((left, right) => {
      if (left.remainder !== right.remainder) return left.remainder > right.remainder ? -1 : 1;
      return left.venture.id.localeCompare(right.venture.id);
    });
    for (let index = 0; remaining > 0; index += 1) {
      if (index >= shares.length) throw new RangeError('Unable to distribute background labor weight');
      shares[index].base += 1;
      remaining -= 1;
    }
    for (const share of shares) allocations[share.venture.id] = share.base;
  }
  return allocations;
}

export async function recordBackgroundWage({
  db,
  venture,
  seasonId,
  day,
  household,
  industry,
  laborWeight,
  occurredAt = nowIso(),
  policyVersionId = null
}) {
  if (!Number.isSafeInteger(day) || day <= 0) throw new RangeError('day must be a positive integer');
  if (!BACKGROUND_INDUSTRIES.includes(industry)) throw new RangeError('Unknown background industry');
  if (!Number.isSafeInteger(laborWeight) || laborWeight <= 0) {
    return { status: 'skipped', reason: 'no_background_labor' };
  }
  if (!household || household.season_id !== seasonId || household.status !== 'active') {
    return { status: 'skipped', reason: 'household_inactive' };
  }
  if (!venture || venture.season_id !== seasonId || venture.status !== 'active') {
    return { status: 'skipped', reason: 'venture_inactive' };
  }
  const key = `background-wage:${seasonId}:day:${day}:venture:${venture.id}`;
  const existing = await db.get('SELECT * FROM background_wages WHERE idempotency_key = ?', [key]);
  if (existing) {
    const laborWeightChanged = existing.labor_weight !== null && existing.labor_weight !== undefined &&
      existing.labor_weight !== laborWeight;
    if (existing.venture_id !== venture.id || existing.season_id !== seasonId ||
        existing.household_id !== household.id || existing.day !== day || existing.industry !== industry || laborWeightChanged) {
      const error = new Error('idempotency_conflict');
      error.status = 409;
      error.code = 'idempotency_conflict';
      throw error;
    }
    return { status: 'duplicate', entryId: existing.journal_entry_id, amount: existing.amount };
  }

  const moneyScale = await getMoneyScale(db, seasonId);
  const requestedAmount = orbAmountToStorage(
    laborWeight * BACKGROUND_WAGE_ORBS_PER_WEIGHT,
    moneyScale,
    { inputMoneyScale: 'orbs', allowZero: false }
  );
  if (!Number.isSafeInteger(requestedAmount)) throw new RangeError('Background wage exceeds safe integer range');
  const accounts = await ventureAccounts(db, seasonId, venture.id);
  const ventureCash = await availableCashFromLedger(db, accounts.cash.id);
  const reserve = Number.isSafeInteger(venture.operating_costs) && venture.operating_costs > 0
    ? venture.operating_costs
    : 0;
  // Optional aggregate labor never consumes the cash reserved for the
  // venture's existing routine operating expense.
  const spendable = Math.max(0, ventureCash - reserve);
  const amount = Math.min(requestedAmount, spendable);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { status: 'skipped', reason: 'insufficient_venture_cash' };
  }
  const wageExpense = await ensureAccount(db, {
    seasonId, ownerType: 'venture', ownerId: venture.id, code: 'wage-expenses',
    name: 'Venture wage expenses', category: 'expense', statementGroup: 'operating'
  });
  const householdCash = household.accounts.cash;
  const householdIncome = household.accounts.income;
  const occurred = timestamp(occurredAt);
  const entry = {
    id: `entry:${key}`,
    seasonId,
    policyVersionId,
    idempotencyKey: key,
    memo: `Background household wage for ${industry} at ${venture.name} on simulated day ${day}`,
    occurredAt: occurred,
    metadata: {
      actorId: 'system',
      operation: 'background_wage',
      entityType: 'venture',
      entityId: venture.id,
      requestIdentity: key,
      policyVersionId
    },
    requestPayload: {
      operation: 'background_wage',
      ventureId: venture.id,
      seasonId,
      householdId: household.id,
      industry,
      day,
      amount,
      laborWeight,
      wageOrbsPerWeight: BACKGROUND_WAGE_ORBS_PER_WEIGHT
    },
    lines: [
      { accountId: wageExpense.id, description: 'Background labor wage expense', debit: amount, credit: 0 },
      { accountId: accounts.cash.id, description: 'Background wage payment', debit: 0, credit: amount },
      { accountId: householdCash.id, description: 'Background wage received', debit: amount, credit: 0 },
      { accountId: householdIncome.id, description: 'Background wage income', debit: 0, credit: amount }
    ]
  };
  const wageColumns = [
    'id', 'venture_id', 'season_id', 'household_id', 'industry', 'day', 'amount',
    'idempotency_key', 'journal_entry_id', 'created_at'
  ];
  const wageValues = [
    `background-wage:${key}`, venture.id, seasonId, household.id, industry,
    day, amount, key, entry.id, occurred
  ];
  if (await hasColumn(db, 'background_wages', 'labor_weight')) {
    wageColumns.push('labor_weight');
    wageValues.push(laborWeight);
  }
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [{
      sql: `INSERT INTO background_wages (${wageColumns.join(', ')})
            VALUES (${wageValues.map(() => '?').join(', ')})
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: wageValues
    }]
  });
  return { status: result.status, entryId: result.entryId ?? entry.id, amount };
}
