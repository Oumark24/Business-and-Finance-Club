import { betaAutoJoinEnabled } from './runtime.js';

// School/economy tenant compatibility helpers. The schools table is optional
// on older migration subsets; application-created economies are mapped when
// that table exists, while legacy rows retain their previous season boundary.

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

export async function ensureSchoolTenant(db, { seasonId, name, status = 'active', createdAt, accessCode = null }) {
  if (!await hasTable(db, 'schools')) return null;
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  if (!season) throw new Error(`Unknown season: ${seasonId}`);
  if (season.school_id) {
    const school = await db.get('SELECT * FROM schools WHERE id = ?', [season.school_id]);
    if (accessCode && school?.access_code && school.access_code !== accessCode) {
      throw new Error('school_access_code_conflict');
    }
    if (accessCode && school && !school.access_code) {
      await db.batch([{ sql: 'UPDATE schools SET access_code = ? WHERE id = ? AND access_code IS NULL', params: [accessCode, school.id] }]);
    }
    return season.school_id;
  }
  const schoolId = `school:${seasonId}`;
  const existing = await db.get('SELECT * FROM schools WHERE id = ?', [schoolId]);
  if (existing && existing.active_economy_id !== seasonId) {
    throw new Error('school_economy_conflict');
  }
  if (existing && accessCode && existing.access_code && existing.access_code !== accessCode) {
    throw new Error('school_access_code_conflict');
  }
  await db.batch([
    {
      sql: `INSERT INTO schools (id, name, access_code, status, active_economy_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO NOTHING`,
      params: [schoolId, name, accessCode, status, seasonId, createdAt]
    },
    {
      sql: 'UPDATE seasons SET school_id = ? WHERE id = ? AND school_id IS NULL',
      params: [schoolId, seasonId]
    },
    {
      sql: 'UPDATE memberships SET school_id = ? WHERE season_id = ? AND school_id IS NULL',
      params: [schoolId, seasonId]
    }
  ]);
  return schoolId;
}

export async function schoolColumnAvailable(db) {
  if (!await hasTable(db, 'schools')) return false;
  const row = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memberships'");
  return Boolean(row?.sql && /\bschool_id\b/.test(row.sql));
}

// Public beta auto-join: when explicitly enabled for the beta runtime, every
// verified account becomes an active member of the single active beta economy
// without needing a school access code. Existing memberships (including
// suspended ones) are never modified, and roles are always 'member'.
export async function ensureBetaMembership(db, env, memberId) {
  if (!betaAutoJoinEnabled(env) || !memberId || !db) return false;
  let seasonId = typeof env?.SANDBOX_SEASON_ID === 'string' && env.SANDBOX_SEASON_ID.trim()
    ? env.SANDBOX_SEASON_ID.trim()
    : null;
  if (!seasonId) {
    const active = await db.get("SELECT id FROM seasons WHERE status = 'active' ORDER BY created_at DESC LIMIT 1");
    seasonId = active?.id ?? null;
  }
  if (!seasonId) return false;
  const season = await db.get('SELECT id, school_id FROM seasons WHERE id = ?', [seasonId]);
  if (!season) return false;
  const existing = await db.get('SELECT id FROM memberships WHERE member_id = ? AND season_id = ?', [memberId, seasonId]);
  if (existing) return false;
  const schoolColumn = await schoolColumnAvailable(db);
  const membershipId = `membership:${memberId}:${seasonId}`;
  if (schoolColumn && season.school_id) {
    await db.batch([{
      sql: `INSERT INTO memberships (id, member_id, season_id, school_id, role, status)
            VALUES (?, ?, ?, ?, 'member', 'active')
            ON CONFLICT(member_id, season_id) DO NOTHING`,
      params: [membershipId, memberId, seasonId, season.school_id]
    }]);
  } else {
    await db.batch([{
      sql: `INSERT INTO memberships (id, member_id, season_id, role, status)
            VALUES (?, ?, ?, 'member', 'active')
            ON CONFLICT(member_id, season_id) DO NOTHING`,
      params: [membershipId, memberId, seasonId]
    }]);
  }
  return true;
}
