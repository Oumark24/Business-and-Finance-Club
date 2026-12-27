// Idempotent, server-side bootstrap for a fresh sandbox season.
// Existing seasons, policies, clocks, and journal rows are never reset.

import { assertOrbAmount, assertStorageOrbAmount, parseOrbAmount } from '../domain/money.js';
import { orbInputToStorage } from '../domain/money-conversion.js';
import { DEFAULT_DAYS_PER_REAL_DAY } from '../domain/economy-clock.js';
import { normalizeSchoolCode } from '../domain/schools.js';
import { postJournalEntry } from './ledger-service.js';
import { getMoneyScale } from './money-scale.js';
import { ensureSchoolTenant } from './tenant-service.js';

const PATH_NAMES = ['earner', 'operator', 'investor'];
export const DEFAULT_RESIDENT_LIMIT_ORBS = 1000;
export const DEFAULT_BUSINESS_LIMIT_ORBS = 5000;
// Newly initialized economies opt into funded simulated demand. The
// normalizeEconomyConfig helper retains its legacy false default for callers
// that use it independently; initializeEconomy supplies the new default below.
export const DEFAULT_BASELINE_DEMAND_ENABLED = true;

// Illustrative first-season defaults required by the blueprint's configurable
// starting-path model. Seasons may replace every value through policy; these
// are not browser balances or permanent member entitlements.
export const DEFAULT_PATH_CONFIG = Object.freeze({
  earner: { startingCash: 500, wage: 100, livingCost: 40, rent: 20, tax: 10 },
  operator: { startingCash: 300, wage: 50, livingCost: 30, rent: 20, tax: 5 },
  investor: { startingCash: 700, wage: 50, livingCost: 30, rent: 20, tax: 10 }
});

function requiredString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

function timestamp(value, field) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new TypeError(`${field} must be an ISO timestamp`);
  return new Date(ms).toISOString();
}

function pathConfig(input = {}, name, useDefaults = false, defaultScale = 1) {
  // Explicit path values have already been converted to storage units by the
  // caller. Default values, including fallbacks for a partially supplied path,
  // are still whole-Orb configuration constants and must be converted too.
  // Mixing those two representations is what caused partial-policy undercharges.
  const source = useDefaults ? DEFAULT_PATH_CONFIG[name] : (input ?? {});
  const result = {};
  for (const key of ['startingCash', 'wage', 'livingCost', 'rent', 'tax']) {
    const hasExplicitValue = source[key] !== undefined && source[key] !== null;
    const fallback = key === 'startingCash' ? DEFAULT_PATH_CONFIG[name].startingCash : 0;
    const value = hasExplicitValue ? source[key] : fallback;
    const comesFromDefault = useDefaults || !hasExplicitValue;
    result[key] = comesFromDefault && defaultScale === 100
      ? parseOrbAmount(value)
      : assertStorageOrbAmount(value);
  }
  return result;
}

export function normalizeEconomyConfig(input = {}, { defaultScale = 1, inputMoneyScale = 'orbs' } = {}) {
  if (!['orbs', 'storage'].includes(inputMoneyScale)) throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  const storageInput = inputMoneyScale === 'orbs' ? orbInputToStorage(input, defaultScale) : input;
  const {
    dayLengthHours, daysPerRealDay, paths = {}, baselineDemandEnabled = false, closureImpact,
    loanAprBps = 500, maxResidentLoan, maxBusinessLoan,
    monetaryPolicyIntervalDays = 30, inflationThresholdBps = 500,
    slowdownThresholdBps = -500, rateStepBps = 100, supplyStepBps = 100,
    minLoanAprBps = 0, maxLoanAprBps = 2500
  } = storageInput;
  if (!Number.isSafeInteger(loanAprBps) || loanAprBps < 0 || loanAprBps > 10000) {
    throw new RangeError('loanAprBps must be an integer between 0 and 10000');
  }
  const integerConfig = {
    monetaryPolicyIntervalDays, inflationThresholdBps, slowdownThresholdBps,
    rateStepBps, supplyStepBps, minLoanAprBps, maxLoanAprBps
  };
  for (const [key, value] of Object.entries(integerConfig)) {
    if (!Number.isSafeInteger(value)) throw new RangeError(`${key} must be an integer`);
  }
  if (monetaryPolicyIntervalDays <= 0 || rateStepBps <= 0 || supplyStepBps < 0 ||
      minLoanAprBps < 0 || maxLoanAprBps > 10000 || minLoanAprBps > maxLoanAprBps ||
      loanAprBps < minLoanAprBps || loanAprBps > maxLoanAprBps) {
    throw new RangeError('Invalid monetary policy bounds or steps');
  }
  const monetaryConfig = { ...integerConfig };
  const policyMoney = (value, fallback) => {
    const explicit = value !== undefined && value !== null;
    const selected = explicit ? value : fallback;
    return !explicit && defaultScale === 100 ? parseOrbAmount(selected) : assertStorageOrbAmount(selected);
  };
  const normalizedMaxResidentLoan = policyMoney(maxResidentLoan, DEFAULT_RESIDENT_LIMIT_ORBS);
  const normalizedMaxBusinessLoan = policyMoney(maxBusinessLoan, DEFAULT_BUSINESS_LIMIT_ORBS);
  if (normalizedMaxResidentLoan <= 0 || normalizedMaxBusinessLoan <= 0) {
    throw new RangeError('Borrowing limits must be positive');
  }
  if (typeof baselineDemandEnabled !== 'boolean') {
    throw new TypeError('baselineDemandEnabled must be a boolean');
  }
  if (closureImpact !== undefined && closureImpact !== null &&
      (typeof closureImpact !== 'object' || Array.isArray(closureImpact))) {
    throw new TypeError('closureImpact must be an object');
  }
  const normalizedClosureImpact = closureImpact ?? null;
  const hasLegacyDayLength = dayLengthHours !== undefined;
  const hasContinuousRate = daysPerRealDay !== undefined;
  if (hasLegacyDayLength && !hasContinuousRate &&
      (!Number.isFinite(dayLengthHours) || dayLengthHours <= 0)) {
    throw new RangeError('dayLengthHours must be a positive number');
  }
  if (hasContinuousRate && (!Number.isFinite(daysPerRealDay) || daysPerRealDay <= 0)) {
    throw new RangeError('daysPerRealDay must be a positive number');
  }
  const normalizedPaths = {};
  const hasExplicitPaths = Boolean(paths && Object.keys(paths).length > 0);
  for (const name of PATH_NAMES) {
    normalizedPaths[name] = pathConfig(paths?.[name], name, !hasExplicitPaths, defaultScale);
  }
  // Keep the original dayLengthHours field as a compatibility projection for
  // continuous policies, but retain the exact rate for the scheduler. A policy
  // that explicitly supplies only dayLengthHours remains a legacy fixed policy.
  if (hasLegacyDayLength && !hasContinuousRate) {
    return {
      dayLengthHours,
      paths: normalizedPaths,
      baselineDemandEnabled: Boolean(baselineDemandEnabled),
      ...(normalizedClosureImpact ? { closureImpact: normalizedClosureImpact } : {}),
      loanAprBps,
      maxResidentLoan: normalizedMaxResidentLoan,
      maxBusinessLoan: normalizedMaxBusinessLoan,
      ...monetaryConfig
    };
  }
  const continuousRate = hasContinuousRate ? daysPerRealDay : DEFAULT_DAYS_PER_REAL_DAY;
  return {
    dayLengthHours: 24 / continuousRate,
    daysPerRealDay: continuousRate,
    paths: normalizedPaths,
    baselineDemandEnabled: Boolean(baselineDemandEnabled),
    ...(normalizedClosureImpact ? { closureImpact: normalizedClosureImpact } : {}),
    loanAprBps,
    maxResidentLoan: normalizedMaxResidentLoan,
    maxBusinessLoan: normalizedMaxBusinessLoan,
    ...monetaryConfig
  };
}

async function cityAccounts(db, seasonId) {
  const rows = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const treasuryCash = rows.find((row) => row.owner_type === 'city' && row.code === 'treasury-cash');
  const orbControl = rows.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  if (!treasuryCash || !orbControl) throw new Error(`Season ${seasonId} city accounts are not initialized`);
  return { treasuryCash, orbControl };
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

function storedPolicyConfig(row) {
  try {
    const config = JSON.parse(row?.config_json ?? '{}');
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('invalid');
    return config;
  } catch {
    throw new Error('policy_config_invalid');
  }
}

async function hasExplicitDemandOverride(db, seasonId) {
  const audits = await db.all(
    "SELECT detail_json FROM steward_actions WHERE season_id = ? AND action = 'economic_policy_created'",
    [seasonId]
  );
  for (const audit of audits) {
    let detail;
    try {
      detail = JSON.parse(audit.detail_json ?? '{}');
    } catch {
      return true;
    }
    const config = detail?.payload?.config ?? detail?.config;
    if (config && typeof config === 'object' &&
        Object.prototype.hasOwnProperty.call(config, 'baselineDemandEnabled')) return true;
  }
  return false;
}

// Upgrade only the legacy default, never an audited/later override. The new
// row takes effect after the last completed simulation day; no historical
// policy, journal, or audit row is mutated.
async function upgradeLegacyDemandPolicy({ db, seasonId, anchor, requestedEnabled, explicitChoice }) {
  if (!requestedEnabled || !await hasTable(db, 'policy_versions') || !await hasTable(db, 'steward_actions')) return null;
  const [latest, clock] = await Promise.all([
    db.get('SELECT * FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1', [seasonId]),
    db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])
  ]);
  if (!latest || !clock || (latest.version !== 1 && !explicitChoice)) return null;
  const stored = storedPolicyConfig(latest);
  if (stored.baselineDemandEnabled === true) return null;
  if (!explicitChoice && await hasExplicitDemandOverride(db, seasonId)) return null;
  const effectiveFromDay = clock.last_completed_day + 1;
  if (!Number.isSafeInteger(effectiveFromDay) || effectiveFromDay < 1) {
    throw new Error('demand_upgrade_effective_day_invalid');
  }
  const version = latest.version + 1;
  const id = `policy:${seasonId}:${version}`;
  const auditId = `steward:demand-upgrade:${seasonId}`;
  const existingAudit = await db.get('SELECT * FROM steward_actions WHERE id = ?', [auditId]);
  if (existingAudit) {
    const detail = JSON.parse(existingAudit.detail_json ?? '{}');
    const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [detail.policyVersionId]);
    if (!policy) throw new Error('demand_upgrade_incomplete');
    return policy;
  }
  const config = { ...stored, baselineDemandEnabled: true };
  const effectivePayload = {
    operation: 'economic_policy_created', seasonId, actorId: 'system', config, effectiveFromDay
  };
  const detail = {
    policyVersionId: id,
    version,
    effectiveFromDay,
    idempotencyKey: `demand-upgrade:${seasonId}`,
    scopedIdempotencyKey: `economy-policy:${seasonId}:system:demand-upgrade:${seasonId}`,
    payload: effectivePayload,
    upgrade: { previousPolicyVersionId: latest.id, reason: 'legacy_default_funded_demand' }
  };
  try {
    await db.batch([
      {
        sql: `INSERT INTO policy_versions
                (id, season_id, version, effective_from_day, config_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [id, seasonId, version, effectiveFromDay, JSON.stringify(config), anchor]
      },
      {
        sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
              VALUES (?, ?, 'system', 'economic_policy_created', ?, ?)`,
        params: [auditId, seasonId, JSON.stringify(detail), anchor]
      }
    ]);
  } catch (error) {
    const concurrent = await db.get('SELECT * FROM steward_actions WHERE id = ?', [auditId]);
    if (!concurrent) throw error;
    const detail = JSON.parse(concurrent.detail_json ?? '{}');
    const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [detail.policyVersionId]);
    if (!policy) throw new Error('demand_upgrade_incomplete');
    return policy;
  }
  return db.get('SELECT * FROM policy_versions WHERE id = ?', [id]);
}

// openingSupply is the season's opening circulation, not a member allocation.
// The optional path values configure future daily rules; their defaults are
// deliberately zero so initialization never invents income or starting cash.
export async function initializeEconomy({
  db,
  seasonId,
  name = 'NYC Economy Sandbox',
  openingSupply = 0,
  accessCode = null,
  dayLengthHours,
  daysPerRealDay,
  paths = {},
  baselineDemandEnabled,
  closureImpact,
  loanAprBps = 500,
  maxResidentLoan,
  maxBusinessLoan,
  monetaryPolicy = {},
  nowUtc = new Date().toISOString()
}) {
  requiredString(seasonId, 'seasonId');
  requiredString(name, 'name');
  const baselineDemandExplicit = baselineDemandEnabled !== undefined;
  const requestedBaselineDemand = baselineDemandEnabled ?? DEFAULT_BASELINE_DEMAND_ENABLED;
  const normalizedAccessCode = accessCode === null || accessCode === undefined ? null : normalizeSchoolCode(accessCode);
  const moneyScale = await getMoneyScale(db, seasonId);
  const storageInput = orbInputToStorage({ openingSupply, paths, maxResidentLoan, maxBusinessLoan }, moneyScale);
  const opening = assertOrbAmount(storageInput.openingSupply);
  const anchor = timestamp(nowUtc, 'nowUtc');
  const config = normalizeEconomyConfig(
    {
      dayLengthHours, daysPerRealDay, paths: storageInput.paths, baselineDemandEnabled: requestedBaselineDemand, closureImpact,
      loanAprBps, maxResidentLoan: storageInput.maxResidentLoan,
      maxBusinessLoan: storageInput.maxBusinessLoan, ...monetaryPolicy
    },
    { defaultScale: moneyScale, inputMoneyScale: 'storage' }
  );
  const existingSeason = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  if (existingSeason && existingSeason.opening_supply !== opening) {
    throw new Error('season_opening_supply_conflict');
  }
  if (existingSeason?.status === 'closed') throw new Error('season_closed');

  const treasuryId = `account:${seasonId}:treasury-cash`;
  const controlId = `account:${seasonId}:orb-control`;
  const policyId = `policy:${seasonId}:1`;
  const clockId = seasonId;
  const openingKey = `opening-issuance:${seasonId}`;
  const openingEntryId = `entry:opening:${seasonId}`;
  const openingEventId = `event:opening:${seasonId}`;

  await db.batch([
    {
      sql: `INSERT INTO seasons (id, name, status, opening_supply, created_at)
            VALUES (?, ?, 'active', ?, ?)
            ON CONFLICT(id) DO NOTHING`,
      params: [seasonId, name, opening, anchor]
    },
    {
      sql: `INSERT INTO accounts
              (id, season_id, owner_type, owner_id, code, name, category, statement_group)
            VALUES (?, ?, 'city', ?, 'treasury-cash', 'Treasury Cash', 'asset', 'cash')
            ON CONFLICT DO NOTHING`,
      params: [treasuryId, seasonId, `city:${seasonId}:treasury`]
    },
    {
      sql: `INSERT INTO accounts
              (id, season_id, owner_type, owner_id, code, name, category, statement_group)
            VALUES (?, ?, 'city', ?, 'orb-control', 'Orb Currency Control', 'equity', 'currency_control')
            ON CONFLICT DO NOTHING`,
      params: [controlId, seasonId, `city:${seasonId}:treasury`]
    },
    {
      sql: `INSERT INTO policy_versions
              (id, season_id, version, effective_from_day, config_json, created_at)
            VALUES (?, ?, 1, 0, ?, ?)
            ON CONFLICT DO NOTHING`,
      params: [policyId, seasonId, JSON.stringify(config), anchor]
    },
    {
      sql: `INSERT INTO simulation_clock (season_id, last_completed_day, last_completed_at, updated_at)
            VALUES (?, 0, ?, ?)
            ON CONFLICT(season_id) DO NOTHING`,
      params: [clockId, anchor, anchor]
    }
  ]);

  if (normalizedAccessCode) {
    const seasonSchema = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seasons'");
    if (!seasonSchema?.sql?.includes('access_code')) throw new Error('school_code_schema_not_available');
    const existing = await db.get('SELECT access_code FROM seasons WHERE id = ?', [seasonId]);
    if (existing?.access_code && existing.access_code !== normalizedAccessCode) {
      throw new Error('season_access_code_conflict');
    }
    await db.batch([{
      sql: 'UPDATE seasons SET access_code = ? WHERE id = ? AND access_code IS NULL',
      params: [normalizedAccessCode, seasonId]
    }]);
  }
  await ensureSchoolTenant(db, { seasonId, name, status: 'active', createdAt: anchor, accessCode: normalizedAccessCode });
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ? AND version = 1', [seasonId]);
  let clock = await db.get('SELECT * FROM simulation_clock WHERE season_id = ?', [seasonId]);
  if (!season || !policy || !clock) throw new Error(`Season ${seasonId} initialization is incomplete`);
  if (clock.last_completed_at === null) {
    if (clock.last_completed_day !== 0) throw new Error('simulation_clock_missing_anchor');
    await db.batch([
      {
        sql: `UPDATE simulation_clock SET last_completed_at = ?, updated_at = ?
               WHERE season_id = ? AND last_completed_at IS NULL`,
        params: [anchor, anchor, seasonId]
      }
    ]);
    clock = await db.get('SELECT * FROM simulation_clock WHERE season_id = ?', [seasonId]);
  }
  const demandUpgrade = await upgradeLegacyDemandPolicy({
    db, seasonId, anchor,
    requestedEnabled: requestedBaselineDemand,
    explicitChoice: baselineDemandExplicit
  });
  const accounts = await cityAccounts(db, seasonId);
  const openingEntry = await db.get('SELECT * FROM journal_entries WHERE idempotency_key = ?', [openingKey]);
  if (!openingEntry && opening > 0 && clock.last_completed_day > 0) {
    throw new Error('opening_initialization_after_processing');
  }

  const eventStatement = {
    sql: `INSERT INTO engine_events
            (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
             status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
          VALUES (?, ?, 0, 'opening-issuance', ?, ?, 'issuance', ?, 'posted', ?, ?, ?, ?, ?)
          ON CONFLICT(idempotency_key) DO NOTHING`,
    params: [
      openingEventId,
      seasonId,
      `city:${seasonId}:treasury`,
      openingKey,
      opening,
      openingEntryId,
      policy.id,
      accounts.treasuryCash.id,
      accounts.orbControl.id,
      anchor
    ]
  };

  eventStatement.params[9] = clock.last_completed_at;
  let openingResult = { status: 'duplicate', entryId: openingEntry?.id ?? openingEntryId };
  if (opening > 0 && !openingEntry) {
    openingResult = await postJournalEntry(
      db,
      {
        id: openingEntryId,
        seasonId,
        policyVersionId: policy.id,
        idempotencyKey: openingKey,
        memo: 'Opening Orb supply issuance to Treasury',
        occurredAt: clock.last_completed_at,
        metadata: {
          actorId: 'system',
          operation: 'opening_issuance',
          entityType: 'season',
          entityId: seasonId,
          requestIdentity: openingKey,
          policyVersionId: policy.id
        },
        lines: [
          { accountId: accounts.treasuryCash.id, description: 'Opening supply', debit: opening, credit: 0 },
          { accountId: accounts.orbControl.id, description: 'Opening supply', debit: 0, credit: opening }
        ]
      },
      { additionalStatements: [eventStatement] }
    );
  } else if (opening > 0 && (openingEntry || openingResult.status === 'duplicate')) {
    // Also covers a retry after an older partial bootstrap or an idempotency
    // race. These inserts never alter an already posted entry or event.
    eventStatement.params[5] = openingEntry?.id ?? openingResult.entryId ?? openingEntryId;
    eventStatement.params[9] = clock.last_completed_at;
    await db.batch([eventStatement]);
  }

  if (opening > 0) {
    const openingEvent = await db.get('SELECT * FROM engine_events WHERE idempotency_key = ?', [openingKey]);
    if (!openingEvent || openingEvent.journal_entry_id !== openingResult.entryId ||
        openingEvent.amount !== opening || openingEvent.event_type !== 'issuance') {
      throw new Error('opening_event_metadata_conflict');
    }
  }

  return {
    status: existingSeason ? 'already_initialized' : 'initialized',
    seasonId,
    policyVersionId: policy.id,
    ...(demandUpgrade ? { demandUpgradePolicyVersionId: demandUpgrade.id } : {}),
    accounts: { treasuryCash: accounts.treasuryCash.id, orbControl: accounts.orbControl.id },
    openingEntryId: openingResult.entryId,
    openingSupply: opening,
    clock: {
      lastCompletedDay: clock.last_completed_day,
      lastCompletedAt: clock.last_completed_at
    }
  };
}
