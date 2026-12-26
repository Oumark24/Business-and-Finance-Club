// School membership operations. Seasons remain the tenant boundary; a school
// code only selects an existing season and never supplies a role or status.

import { normalizeSchoolCode } from '../domain/schools.js';
import { setSessionSeason } from './sessions.js';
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
  const season = await db.get(
    'SELECT id, name, status FROM seasons WHERE access_code = ?',
    [code]
  );
  if (!season || season.status !== 'active') throw invalidCode();
  return season;
}

async function findActiveSeasonById(db, seasonId) {
  const season = await db.get(
    'SELECT id, name, status FROM seasons WHERE id = ?',
    [String(seasonId ?? '')]
  );
  if (!season || season.status !== 'active') throw invalidCode();
  return season;
}

function membershipView(season, membership) {
  return {
    school: { id: season.id, name: season.name },
    membership: {
      seasonId: membership.season_id,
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
