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
        `SELECT day, period_ended_at, completed_at FROM engine_runs
          WHERE season_id = ? AND status = 'completed'
          ORDER BY day DESC LIMIT 1`,
        [seasonId]
      )
    : null;
  const lastRun = (await hasTable(db, 'engine_runs'))
    ? await db.get(
        `SELECT day, status, period_ended_at, completed_at, updated_at
           FROM engine_runs WHERE season_id = ? ORDER BY updated_at DESC, day DESC LIMIT 1`,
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
          periodEndedAt: lastRun.period_ended_at,
          completedAt: lastRun.completed_at,
          updatedAt: lastRun.updated_at
        }
      : null,
    openArrears: { count: arrears.count ?? 0, totalAmount: arrears.totalAmount ?? 0 },
    failedRuns: failedRuns.count ?? 0,
    memberSetupIssues: memberSetupIssues.count ?? 0
  };
}

export async function getEconomyPulse(env) {
  const db = env.DB;
  if (!db) return null;
  const seasonId = seasonIdOf(env);
  const status = await getEconomyStatus(env);
  const cashByOwnerType = await db.all(
    `SELECT a.owner_type AS ownerType,
            COALESCE(SUM(CASE WHEN a.category IN ('asset', 'expense')
                              THEN c.debit_total - c.credit_total
                         ELSE c.credit_total - c.debit_total END), 0) AS netCash
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ?
      GROUP BY a.owner_type`,
    [seasonId]
  );
  return {
    aggregateOnly: true,
    season: status.season,
    supply: status.supply,
    cashByOwnerType,
    economyDay: status.clock?.lastCompletedDay ?? 0,
    simulatedDate: status.clock?.lastCompletedAt ?? null,
    latestCompletedDay: status.latestCompletedDay,
    activePolicyVersion: status.activePolicy?.version ?? null
  };
}
