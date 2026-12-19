// Aggregate-only Economy Pulse projection. Never includes individual member
// balances, account rows, or journal lines; shared with steward views and
// research indicator snapshots.

export function seasonIdOf(env) {
  return env.SANDBOX_SEASON_ID ?? 'season-1';
}

export async function getEconomyPulse(env) {
  const db = env.DB;
  if (!db) return null;
  const seasonId = seasonIdOf(env);
  const season = await db.get('SELECT id, name, status, opening_supply FROM seasons WHERE id = ?', [
    seasonId
  ]);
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
  const control = await db.get(
    `SELECT COALESCE(c.credit_total, 0) AS credit_total, COALESCE(c.debit_total, 0) AS debit_total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.code = 'orb-control'`,
    [seasonId]
  );
  return {
    aggregateOnly: true,
    season: season
      ? { id: season.id, name: season.name, status: season.status, openingSupply: season.opening_supply }
      : null,
    supply: {
      opening: season?.opening_supply ?? 0,
      outstandingOrbs: control ? control.credit_total - control.debit_total : 0
    },
    cashByOwnerType
  };
}
