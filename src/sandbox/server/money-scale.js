// Resolves the storage scale for a season without guessing from column names
// in application queries. Schemas before the fractional migration have no
// money_scale column and therefore retain their legacy whole-Orb behavior.

import { LEGACY_ORB_SCALE, ORB_SCALE } from '../domain/money.js';

export async function getMoneyScale(db, seasonId) {
  if (!db || !seasonId) return LEGACY_ORB_SCALE;
  const schema = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seasons'");
  if (typeof schema?.sql !== 'string' || !/\bmoney_scale\b/.test(schema.sql)) {
    return LEGACY_ORB_SCALE;
  }
  const season = await db.get('SELECT money_scale FROM seasons WHERE id = ?', [seasonId]);
  // A migrated schema defaults new seasons to hundredths even before the
  // first season row exists. Existing rows carry their explicit marker.
  if (!season) return ORB_SCALE;
  return season.money_scale === ORB_SCALE ? ORB_SCALE : LEGACY_ORB_SCALE;
}
