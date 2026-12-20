// Aggregate-only Economy Pulse and economy-status projections. Neither
// function returns individual member balances, account rows, or journal lines.

import { getSupplyProjection } from './supply.js';

export function seasonIdOf(env) {
  return env.SANDBOX_SEASON_ID ?? 'season-1';
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

function policySummary(policy) {
  if (!policy) return null;
  let config = {};
  try {
    config = JSON.parse(policy.config_json ?? '{}');
  } catch {
    config = {};
  }
  return {
    id: policy.id,
    version: policy.version,
    effectiveFromDay: policy.effective_from_day,
    dayLengthHours: config.dayLengthHours ?? 24,
    baselineDemandEnabled: Boolean(config.baselineDemandEnabled)
  };
}

export async function getEconomyStatus(env) {
  const db = env.DB;
  if (!db) return null;
  const seasonId = seasonIdOf(env);
  const season = await db.get('SELECT id, name, status, opening_supply FROM seasons WHERE id = ?', [seasonId]);
  const clock = (await hasTable(db, 'simulation_clock'))
    ? await db.get('SELECT * FROM simulation_clock WHERE season_id = ?', [seasonId])
    : null;
  const nextDay = Math.max(1, (clock?.last_completed_day ?? 0) + 1);
  const policy = (await hasTable(db, 'policy_versions'))
    ? await db.get(
        `SELECT * FROM policy_versions
          WHERE season_id = ? AND effective_from_day <= ?
          ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
        [seasonId, nextDay]
      )
    : null;
  const latestCompleted = (await hasTable(db, 'engine_runs'))
    ? await db.get(
        `SELECT day, completed_at FROM engine_runs
          WHERE season_id = ? AND status = 'completed'
          ORDER BY day DESC LIMIT 1`,
        [seasonId]
      )
    : null;
  const lastRun = (await hasTable(db, 'engine_runs'))
    ? await db.get(
        `SELECT day, status, completed_at
           FROM engine_runs WHERE season_id = ? ORDER BY completed_at DESC, day DESC LIMIT 1`,
        [seasonId]
      )
    : null;
  const arrears = (await hasTable(db, 'arrears'))
    ? await db.get(
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS totalAmount
           FROM arrears WHERE season_id = ? AND status = 'open'`,
        [seasonId]
      )
    : { count: 0, totalAmount: 0 };
  const failedRuns = (await hasTable(db, 'engine_runs'))
    ? await db.get("SELECT COUNT(*) AS count FROM engine_runs WHERE season_id = ? AND status = 'failed'", [seasonId])
    : { count: 0 };
  const memberSetupIssues = (await hasTable(db, 'member_paths'))
    ? await db.get(
        `SELECT COUNT(*) AS count
           FROM memberships ms
           LEFT JOIN member_paths mp ON mp.season_id = ms.season_id AND mp.member_id = ms.member_id
           LEFT JOIN accounts a ON a.season_id = ms.season_id AND a.owner_type = 'member'
                                AND a.owner_id = ms.member_id AND a.code = 'member-cash'
          WHERE ms.season_id = ? AND ms.status = 'active'
            AND (mp.member_id IS NULL OR a.id IS NULL)`,
        [seasonId]
      )
    : { count: 0 };

  return {
    aggregateOnly: true,
    season: season
      ? { id: season.id, name: season.name, status: season.status, openingSupply: season.opening_supply }
      : null,
    clock: clock
      ? {
          initialized: Boolean(clock.last_completed_at),
          lastCompletedDay: clock.last_completed_day,
          lastCompletedAt: clock.last_completed_at,
          updatedAt: clock.updated_at
        }
      : null,
    latestCompletedDay: latestCompleted?.day ?? clock?.last_completed_day ?? 0,
    activePolicy: policySummary(policy),
    supply: await getSupplyProjection(db, seasonId),
    lastRun: lastRun
      ? {
          day: lastRun.day,
          status: lastRun.status,
          completedAt: lastRun.completed_at
        }
      : null,
    openArrears: { count: arrears.count ?? 0, totalAmount: arrears.totalAmount ?? 0 },
    failedRuns: failedRuns.count ?? 0,
    memberSetupIssues: memberSetupIssues.count ?? 0
  };
}

function inPeriod(occurredAt, period) {
  const timestamp = Date.parse(occurredAt);
  if (!Number.isFinite(timestamp)) return false;
  if (period?.from && timestamp < Date.parse(period.from)) return false;
  if (period?.to && timestamp > Date.parse(period.to)) return false;
  return true;
}

function safeTotal(values) {
  let total = 0;
  for (const value of values) {
    total += value;
    if (!Number.isSafeInteger(total)) throw new RangeError('Aggregate Orb total exceeds safe integer range');
  }
  return total;
}

export async function getEconomyPulse(env, { from = null, to = null } = {}) {
  const db = env.DB;
  if (!db) return null;
  const seasonId = seasonIdOf(env);
  const status = await getEconomyStatus(env);
  const period = { from, to };
  const cashByOwnerType = (await db.all(
    `SELECT a.owner_type AS ownerType,
            COALESCE(SUM(c.debit_total - c.credit_total), 0) AS cash
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.category = 'asset'
        AND (a.statement_group = 'cash' OR a.code IN ('member-cash', 'treasury-cash', 'cash'))
      GROUP BY a.owner_type`,
    [seasonId]
  )).map((row) => ({ ownerType: row.ownerType, cash: row.cash, netCash: row.cash }));

  const journalRows = await db.all(
    `SELECT je.id AS entryId, je.occurred_at AS occurredAt, jl.debit, jl.credit,
            a.owner_type AS ownerType, a.code, a.category, a.statement_group AS statementGroup
       FROM journal_entries je
       JOIN journal_lines jl ON jl.entry_id = je.id
       JOIN accounts a ON a.id = jl.account_id
      WHERE je.season_id = ?`,
    [seasonId]
  );
  const periodRows = journalRows.filter((row) => inPeriod(row.occurredAt, period));
  const entryDebits = new Map();
  for (const row of periodRows) {
    entryDebits.set(row.entryId, (entryDebits.get(row.entryId) ?? 0) + row.debit);
  }
  const isCash = (row) => row.category === 'asset' &&
    (row.statementGroup === 'cash' || ['member-cash', 'treasury-cash', 'cash'].includes(row.code));
  const receipts = safeTotal(periodRows.filter((row) => isCash(row)).map((row) => row.debit));
  const payments = safeTotal(periodRows.filter((row) => isCash(row)).map((row) => row.credit));
  const cityCollections = safeTotal(periodRows.filter((row) => row.ownerType === 'city' && row.code === 'treasury-cash').map((row) => row.debit));
  const transactionVolume = safeTotal([...entryDebits.values()]);

  const hasVentures = await hasTable(db, 'ventures');
  const ventureRows = hasVentures
    ? await db.all(
        `SELECT a.category, COALESCE(c.debit_total, 0) AS debit_total, COALESCE(c.credit_total, 0) AS credit_total
           FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
          WHERE a.season_id = ? AND a.owner_type = 'venture'`,
        [seasonId]
      )
    : [];
  const revenue = safeTotal(ventureRows.filter((row) => row.category === 'revenue').map((row) => row.credit_total - row.debit_total));
  const expenses = safeTotal(ventureRows.filter((row) => row.category === 'expense').map((row) => row.debit_total - row.credit_total));
  const activeVentures = hasVentures
    ? await db.get("SELECT COUNT(*) AS count FROM ventures WHERE season_id = ? AND status = 'active'", [seasonId])
    : { count: 0 };
  const lowCashVentures = hasVentures
    ? await db.get(
        `SELECT COUNT(*) AS count
           FROM ventures v
           LEFT JOIN accounts a ON a.season_id = v.season_id AND a.owner_type = 'venture'
                                AND a.owner_id = v.id AND a.code = 'cash'
           LEFT JOIN balance_cache c ON c.account_id = a.id
          WHERE v.season_id = ? AND v.status = 'active'
            AND COALESCE(c.debit_total - c.credit_total, 0) <= 0`,
        [seasonId]
      )
    : { count: 0 };

  return {
    aggregateOnly: true,
    season: status.season,
    supply: status.supply,
    cashByOwnerType,
    economyDay: status.clock?.lastCompletedDay ?? 0,
    simulatedDate: status.clock?.lastCompletedAt ?? null,
    latestCompletedDay: status.latestCompletedDay,
    activePolicyVersion: status.activePolicy?.version ?? null,
    period,
    transactionVolume,
    cashFlow: { receipts, payments, netChange: receipts - payments },
    cityCollections,
    activeVentures: activeVentures?.count ?? 0,
    venturePerformance: { revenue, expenses, margin: revenue - expenses },
    lowCashVentures: { count: lowCashVentures?.count ?? 0, threshold: 0 },
    openArrears: status.openArrears,
    moneyFlow: [
      { label: 'Cash receipts', amount: receipts },
      { label: 'Cash payments', amount: payments },
      { label: 'City collections', amount: cityCollections },
      { label: 'Transaction volume (not money supply)', amount: transactionVolume }
    ]
  };
}
