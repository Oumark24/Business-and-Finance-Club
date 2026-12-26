// School membership operations. Seasons remain the tenant boundary; a school
// code only selects an existing season and never supplies a role or status.

import { normalizeSchoolCode } from '../domain/schools.js';

function schoolError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function invalidCode() {
  return schoolError('invalid_school_code', 400, 'invalid_school_code');
}

export async function findSchoolSeason(db, value) {
  let code;
  try {
    code = normalizeSchoolCode(value);
  } catch {
    throw invalidCode();
  }
  const season = await db.get(
    'SELECT id, name, status FROM seasons WHERE access_code = ?',
    [code]
  );
  if (!season || season.status !== 'active') throw invalidCode();
  return season;
}

// Resolves an optional explicit school selection header. The caller still
// requires an active membership in the returned season before any data access.
export async function resolveRequestedSchool(db, request) {
  const value = request.headers.get('x-sandbox-school-code');
  if (value === null) return null;
  return findSchoolSeason(db, value);
}

export async function joinSchool({ db, actor, body }) {
  if (!actor?.id) {
    throw schoolError('authentication_required', 401, 'authentication_required');
  }
  const season = await findSchoolSeason(db, body?.schoolCode);
  const existing = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, season.id]
  );
  if (existing?.status === 'suspended') {
    throw schoolError('account_suspended', 403, 'account_suspended');
  }

  let joined = false;
  if (!existing) {
    await db.batch([
      {
        sql: `INSERT INTO memberships (id, member_id, season_id, role, status)
              VALUES (?, ?, ?, 'member', 'active')
              ON CONFLICT(member_id, season_id) DO NOTHING`,
        params: [`membership:${actor.id}:${season.id}`, actor.id, season.id]
      }
    ]);
    joined = true;
  }

  const membership = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, season.id]
  );
  if (!membership) throw new Error('school_membership_not_created');
  return {
    joined,
    school: { id: season.id, name: season.name },
    membership: {
      seasonId: membership.season_id,
      role: membership.role,
      status: membership.status
    }
  };
}
