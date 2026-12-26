// Idempotent, server-side bootstrap for a fresh sandbox season.
// Existing seasons, policies, clocks, and journal rows are never reset.

import { assertOrbAmount } from '../domain/money.js';
import { DEFAULT_DAYS_PER_REAL_DAY } from '../domain/economy-clock.js';
import { postJournalEntry } from './ledger-service.js';

const PATH_NAMES = ['earner', 'operator', 'investor'];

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

function pathConfig(input = {}, name, useDefaults = false) {
  const source = useDefaults ? DEFAULT_PATH_CONFIG[name] : input;
  const result = {};
  for (const key of ['startingCash', 'wage', 'livingCost', 'rent', 'tax']) {
    const fallback = key === 'startingCash' ? DEFAULT_PATH_CONFIG[name].startingCash : 0;
    result[key] = assertOrbAmount(source[key] ?? fallback);
  }
  return result;
}

export function normalizeEconomyConfig(input = {}) {
  const { dayLengthHours, daysPerRealDay, paths = {}, baselineDemandEnabled = false } = input;
  if (baselineDemandEnabled === true) {
    throw new RangeError('baselineDemandEnabled=true is not supported: City Market baseline demand is not implemented');
  }
  if (typeof baselineDemandEnabled !== 'boolean') {
    throw new TypeError('baselineDemandEnabled must be a boolean');
  }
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
    normalizedPaths[name] = pathConfig(paths?.[name], name, !hasExplicitPaths);
  }
  // Keep the original dayLengthHours field as a compatibility projection for
  // continuous policies, but retain the exact rate for the scheduler. A policy
  // that explicitly supplies only dayLengthHours remains a legacy fixed policy.
  if (hasLegacyDayLength && !hasContinuousRate) {
    return {
      dayLengthHours,
      paths: normalizedPaths,
      baselineDemandEnabled: Boolean(baselineDemandEnabled)
    };
  }
  const continuousRate = hasContinuousRate ? daysPerRealDay : DEFAULT_DAYS_PER_REAL_DAY;
  return {
    dayLengthHours: 24 / continuousRate,
    daysPerRealDay: continuousRate,
    paths: normalizedPaths,
    baselineDemandEnabled: Boolean(baselineDemandEnabled)
  };
}

async function cityAccounts(db, seasonId) {
  const rows = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const treasuryCash = rows.find((row) => row.owner_type === 'city' && row.code === 'treasury-cash');
  const orbControl = rows.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  if (!treasuryCash || !orbControl) throw new Error(`Season ${seasonId} city accounts are not initialized`);
  return { treasuryCash, orbControl };
}

// openingSupply is the season's opening circulation, not a member allocation.
// The optional path values configure future daily rules; their defaults are
// deliberately zero so initialization never invents income or starting cash.
export async function initializeEconomy({
  db,
  seasonId,
  name = 'NYC Economy Sandbox',
  openingSupply = 0,
  dayLengthHours,
  daysPerRealDay,
  paths = {},
  baselineDemandEnabled = false,
  nowUtc = new Date().toISOString()
}) {
  requiredString(seasonId, 'seasonId');
  requiredString(name, 'name');
  const opening = assertOrbAmount(openingSupply);
  const anchor = timestamp(nowUtc, 'nowUtc');
  const config = normalizeEconomyConfig({ dayLengthHours, daysPerRealDay, paths, baselineDemandEnabled });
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
    accounts: { treasuryCash: accounts.treasuryCash.id, orbControl: accounts.orbControl.id },
    openingEntryId: openingResult.entryId,
    openingSupply: opening,
    clock: {
      lastCompletedDay: clock.last_completed_day,
      lastCompletedAt: clock.last_completed_at
    }
  };
}
