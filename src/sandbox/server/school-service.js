// School membership operations. Schools are persistent tenants; seasons are
// their economy roots. A school code selects an active economy and never
// supplies a role or membership status.

import { normalizeSchoolCode } from '../domain/schools.js';
import { requireActiveMembership } from './authorization.js';
import { setSessionSeason } from './sessions.js';
import { schoolColumnAvailable } from './tenant-service.js';
import {
  RATE_LIMIT_POLICIES,
  checkRateLimitBuckets,
  rateLimitBucket,
  rateLimitIpBucket
} from './rate-limit.js';

function schoolError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function invalidCode() {
  return schoolError('invalid_school_code', 400, 'invalid_school_code');
}

function requestIp(request, env) {
  const cloudflareIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cloudflareIp) return cloudflareIp;
  if (env?.ENVIRONMENT === 'production' || env?.SANDBOX_RUNTIME === 'production') return 'unknown';
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

const SCHOOL_LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);

function randomSchoolCode() {
  // Rejection sampling avoids modulo bias while producing a six-digit code.
  const values = new Uint32Array(1);
  const range = 900000;
  const limit = Math.floor(0x100000000 / range) * range;
  do {
    crypto.getRandomValues(values);
  } while (values[0] >= limit);
  return String(100000 + (values[0] % range));
}

async function schoolCodeInUse(db, code, schoolId, seasonId) {
  const school = await db.get('SELECT id FROM schools WHERE access_code = ? AND id <> ?', [code, schoolId]);
  if (school) return true;
  const season = await db.get('SELECT id FROM seasons WHERE access_code = ? AND id <> ?', [code, seasonId]);
  return Boolean(season);
}

async function enforceSchoolRateLimit({ db, request, env, actor, action, now }) {
  if (!request) return;
  const policy = RATE_LIMIT_POLICIES[action];
  const ip = requestIp(request, env);
  const timestamp = now instanceof Date ? now.getTime() : Date.now();
  const rate = await checkRateLimitBuckets(db, [
    {
      bucket: await rateLimitIpBucket(action, ip),
      limit: policy.ipLimit,
      windowMs: policy.windowMs
    },
    {
      bucket: await rateLimitBucket(action, actor.id, ip),
      limit: policy.identifierLimit,
      windowMs: policy.windowMs
    }
  ], { now: timestamp });
  if (!rate.allowed) {
    const error = schoolError('rate_limited', 429, 'rate_limited');
    error.retryAfterMs = rate.retryAfterMs;
    throw error;
  }
}

export async function findSchoolSeason(db, value) {
  let code;
  try {
    code = normalizeSchoolCode(value);
  } catch {
    throw invalidCode();
  }
  if (await hasTable(db, 'schools')) {
    const tenant = await db.get('SELECT * FROM schools WHERE access_code = ?', [code]);
    if (tenant) {
      const economy = tenant.status === 'active' && tenant.active_economy_id
        ? await db.get('SELECT * FROM seasons WHERE id = ? AND status = ?', [tenant.active_economy_id, 'active'])
        : null;
      if (!economy) throw invalidCode();
      return {
        ...economy,
        schoolId: tenant.id,
        schoolName: tenant.name,
        schoolStatus: tenant.status
      };
    }
  }
  // Compatibility for pre-0017 schemas and manually seeded legacy rows. A
  // mapped school that is closed never falls through to this fallback.
  const season = await db.get(
    `SELECT * FROM seasons WHERE access_code = ? AND status = 'active'
      ${await hasTable(db, 'schools') ? 'AND school_id IS NULL' : ''}`,
    [code]
  );
  if (!season) throw invalidCode();
  return season;
}

async function findActiveSeasonById(db, seasonId) {
  const id = String(seasonId ?? '');
  if (await hasTable(db, 'schools')) {
    const season = await db.get(
      `SELECT e.*, s.id AS school_id, s.name AS school_name, s.status AS school_status
         FROM seasons e LEFT JOIN schools s ON s.id = e.school_id
        WHERE e.id = ? AND e.status = 'active'
          AND (s.id IS NULL OR (s.status = 'active' AND s.active_economy_id = e.id))`,
      [id]
    );
    if (!season) throw invalidCode();
    return {
      ...season,
      schoolId: season.school_id ?? null,
      schoolName: season.school_name ?? season.name
    };
  }
  const season = await db.get('SELECT * FROM seasons WHERE id = ? AND status = ?', [id, 'active']);
  if (!season) throw invalidCode();
  return season;
}

function membershipView(season, membership) {
  return {
    school: { id: season.schoolId ?? season.school_id ?? season.id, name: season.schoolName ?? season.school_name ?? season.name },
    membership: {
      seasonId: membership.season_id,
      schoolId: membership.school_id ?? season.schoolId ?? season.school_id ?? null,
      role: membership.role,
      status: membership.status
    }
  };
}

// Resolves an optional explicit school selection header. The caller still
// requires an active membership in the returned season before any data access.
export async function resolveRequestedSchool(db, request) {
  const code = request.headers.get('x-sandbox-school-code');
  const seasonId = request.headers.get('x-sandbox-season-id');
  if (code !== null && seasonId !== null) throw invalidCode();
  if (code !== null) return findSchoolSeason(db, code);
  if (seasonId !== null) return findActiveSeasonById(db, seasonId);
  return null;
}

export async function joinSchool({ db, actor, body, request, env, now = new Date() }) {
  if (!actor?.id) {
    throw schoolError('authentication_required', 401, 'authentication_required');
  }
  await enforceSchoolRateLimit({ db, request, env, actor, action: 'school-join', now });
  const season = await findSchoolSeason(db, body?.schoolCode);
  const existing = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, season.id]
  );
  if (existing?.status === 'suspended') {
    throw schoolError('account_suspended', 403, 'account_suspended');
  }

  const schoolId = season.schoolId ?? season.school_id ?? null;
  const schoolColumn = await schoolColumnAvailable(db);
  if (schoolColumn && schoolId && existing?.school_id && existing.school_id !== schoolId) {
    throw schoolError('no_membership', 403, 'no_membership');
  }
  let joined = false;
  if (!existing) {
    const statement = schoolColumn && schoolId
      ? {
          sql: `INSERT INTO memberships (id, member_id, season_id, school_id, role, status)
                VALUES (?, ?, ?, ?, 'member', 'active')
                ON CONFLICT(member_id, season_id) DO NOTHING`,
          params: [`membership:${actor.id}:${season.id}`, actor.id, season.id, schoolId]
        }
      : {
          sql: `INSERT INTO memberships (id, member_id, season_id, role, status)
                VALUES (?, ?, ?, 'member', 'active')
                ON CONFLICT(member_id, season_id) DO NOTHING`,
          params: [`membership:${actor.id}:${season.id}`, actor.id, season.id]
        };
    await db.batch([statement]);
    joined = true;
  } else if (schoolColumn && schoolId && !existing.school_id) {
    await db.batch([{
      sql: 'UPDATE memberships SET school_id = ? WHERE id = ? AND school_id IS NULL',
      params: [schoolId, existing.id]
    }]);
  }

  const membership = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, season.id]
  );
  if (!membership) throw new Error('school_membership_not_created');
  if (schoolColumn && schoolId && membership.school_id && membership.school_id !== schoolId) {
    throw schoolError('no_membership', 403, 'no_membership');
  }
  if (actor.sessionId) {
    await setSessionSeason(db, {
      sessionId: actor.sessionId,
      memberId: actor.id,
      seasonId: season.id
    });
  }
  return { joined, ...membershipView(season, membership) };
}

export async function selectSchool({ db, actor, body, request, env, now = new Date() }) {
  if (!actor?.id || !actor.sessionId) {
    throw schoolError('authentication_required', 401, 'authentication_required');
  }
  await enforceSchoolRateLimit({ db, request, env, actor, action: 'school-select', now });
  const season = body?.seasonId !== undefined && body?.seasonId !== null && body.seasonId !== ''
    ? await findActiveSeasonById(db, body.seasonId)
    : await findSchoolSeason(db, body?.schoolCode);
  const membership = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, season.id]
  );
  if (!membership) throw schoolError('no_membership', 403, 'no_membership');
  const selectedSchoolId = season.schoolId ?? season.school_id ?? null;
  if (selectedSchoolId && membership.school_id && membership.school_id !== selectedSchoolId) {
    throw schoolError('no_membership', 403, 'no_membership');
  }
  if (membership.status === 'suspended') {
    throw schoolError('account_suspended', 403, 'account_suspended');
  }
  await setSessionSeason(db, {
    sessionId: actor.sessionId,
    memberId: actor.id,
    seasonId: season.id
  });
  return { selected: true, ...membershipView(season, membership) };
}

export async function rotateSchoolCode({ db, actor, seasonId, schoolId = null, occurredAt = new Date().toISOString() }) {
  if (!await hasTable(db, 'schools') || !await hasTable(db, 'steward_actions')) {
    throw schoolError('school code rotation requires the current schema', 503, 'schema_not_available');
  }
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !SCHOOL_LEADERSHIP_ROLES.has(membership.role)) {
    throw schoolError('forbidden: school leadership required', 403, 'forbidden');
  }
  const school = schoolId
    ? await db.get('SELECT * FROM schools WHERE id = ? AND active_economy_id = ?', [schoolId, seasonId])
    : await db.get('SELECT * FROM schools WHERE active_economy_id = ?', [seasonId]);
  if (!school || school.status !== 'active' || (membership.school_id && membership.school_id !== school.id)) {
    throw schoolError('forbidden: school not found in the active tenant', 403, 'forbidden');
  }
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  if (!season || (season.school_id && season.school_id !== school.id)) {
    throw schoolError('forbidden: economy tenant mismatch', 403, 'forbidden');
  }
  let timestamp;
  try {
    timestamp = new Date(occurredAt).toISOString();
  } catch {
    throw new RangeError('occurredAt must be a valid timestamp');
  }

  let code = null;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = randomSchoolCode();
    if (candidate === school.access_code || candidate === season.access_code) continue;
    if (!await schoolCodeInUse(db, candidate, school.id, seasonId)) {
      code = candidate;
      break;
    }
  }
  if (!code) throw schoolError('school code generation failed; retry', 503, 'school_code_generation_failed');

  await db.batch([
    {
      sql: 'UPDATE schools SET access_code = ? WHERE id = ? AND active_economy_id = ?',
      params: [code, school.id, seasonId]
    },
    {
      sql: 'UPDATE seasons SET access_code = ? WHERE id = ?',
      params: [code, seasonId]
    },
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, ?, ?, 'school_code_rotated', ?, ?)`,
      params: [
        `audit:${crypto.randomUUID()}`,
        seasonId,
        membership.member_id,
        JSON.stringify({ schoolId: school.id, rotation: 'six-digit-numeric-code' }),
        timestamp
      ]
    }
  ]);
  return { schoolId: school.id, seasonId, schoolCode: code, rotated: true };
}
