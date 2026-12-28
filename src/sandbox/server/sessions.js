// Server-side sessions backed by the D1-shaped db port.
// The raw session token exists only in the HttpOnly `sb_session` cookie;
// the database stores only its SHA-256 hash. Sessions expire, can be
// revoked individually (logout) or in bulk (password change/reset, suspend).
// Authentication tokens are never stored in localStorage.

import { randomToken, hashToken, newId } from './tokens.js';
import { isDeployedRuntime } from './runtime.js';
import { resolveSeasonId } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { schoolColumnAvailable, ensureBetaMembership } from './tenant-service.js';

export const SESSION_COOKIE = 'sb_session';
const DEFAULT_TTL_DAYS = 7;

export function sessionTtlMs(env) {
  const days = Number.parseFloat(env?.SESSION_TTL_DAYS ?? '');
  const safe = Number.isFinite(days) && days > 0 && days <= 365 ? days : DEFAULT_TTL_DAYS;
  return safe * 24 * 3600 * 1000;
}

export function parseCookies(request) {
  const header = request.headers.get('cookie') ?? '';
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      // Ignore malformed cookie encoding instead of crashing authentication.
    }
  }
  return cookies;
}

function cookieOptions(env, request, maxAgeSeconds) {
  const secure = isDeployedRuntime(env) || new URL(request.url).protocol === 'https:';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(env, request) {
  return `${SESSION_COOKIE}=; ${cookieOptions(env, request, 0)}`;
}

async function hasSessionSeasonColumn(db) {
  const row = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sessions'");
  return typeof row?.sql === 'string' && /\bseason_id\b/.test(row.sql);
}

export async function createSession(db, { memberId, env, request, now = new Date(), seasonId = null }) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  const expiresAt = new Date(now.getTime() + sessionTtlMs(env));
  const sessionId = newId('session');
  const supportsSeason = await hasSessionSeasonColumn(db);
  const statement = supportsSeason
    ? {
        sql: `INSERT INTO sessions (id, member_id, token_hash, created_at, expires_at, user_agent, season_id)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [sessionId, memberId, tokenHash, now.toISOString(), expiresAt.toISOString(), request.headers.get('user-agent') ?? null, seasonId]
      }
    : {
        sql: `INSERT INTO sessions (id, member_id, token_hash, created_at, expires_at, user_agent)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [sessionId, memberId, tokenHash, now.toISOString(), expiresAt.toISOString(), request.headers.get('user-agent') ?? null]
      };
  await db.batch([statement]);
  const maxAgeSeconds = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  return {
    sessionId,
    expiresAt: expiresAt.toISOString(),
    setCookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieOptions(env, request, maxAgeSeconds)}`
  };
}

async function findSession(db, token, now) {
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const session = await db.get('SELECT * FROM sessions WHERE token_hash = ?', [tokenHash]);
  if (!session || session.revoked_at) return null;
  if (Date.parse(session.expires_at) <= now.getTime()) return null;
  return session;
}

export async function revokeSession(db, token, now = new Date()) {
  if (!token) return;
  const tokenHash = await hashToken(token);
  await db.batch([
    {
      sql: 'UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
      params: [now.toISOString(), tokenHash]
    }
  ]);
}

export async function revokeOtherSessions(db, memberId, keepSessionId, now = new Date()) {
  await db.batch([
    {
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE member_id = ? AND revoked_at IS NULL AND id != ?`,
      params: [now.toISOString(), memberId, keepSessionId ?? '']
    }
  ]);
}

export async function listMemberMemberships(db, memberId) {
  const schoolColumn = await schoolColumnAvailable(db);
  const rows = await db.all(
    schoolColumn
      ? `SELECT ms.season_id, ms.school_id, ms.role, ms.status,
                s.name AS economy_name, s.status AS season_status,
                sc.name AS tenant_school_name
           FROM memberships ms
           JOIN seasons s ON s.id = ms.season_id
           LEFT JOIN schools sc ON sc.id = s.school_id
          WHERE ms.member_id = ?
          ORDER BY COALESCE(sc.name, s.name) COLLATE NOCASE, ms.season_id`
      : `SELECT ms.season_id, ms.role, ms.status, s.name AS economy_name, s.status AS season_status
           FROM memberships ms
           JOIN seasons s ON s.id = ms.season_id
          WHERE ms.member_id = ?
          ORDER BY s.name COLLATE NOCASE, ms.season_id`,
    [memberId]
  );
  return rows.map((row) => ({
    seasonId: row.season_id,
    schoolId: row.school_id ?? null,
    role: row.role,
    status: row.status,
    schoolName: row.tenant_school_name ?? row.economy_name,
    seasonStatus: row.season_status
  }));
}

// Selects the school for the current session. The active-membership check is
// repeated here so a caller cannot persist a cross-school or suspended session.
export async function setSessionSeason(db, { sessionId, memberId, seasonId }) {
  if (!sessionId || !memberId || !seasonId) {
    throw new TypeError('sessionId, memberId, and seasonId are required');
  }
  if (!await hasSessionSeasonColumn(db)) {
    const error = new Error('session school selection schema not available');
    error.status = 503;
    error.code = 'schema_not_available';
    throw error;
  }
  const membership = await db.get(
    `SELECT ms.id
       FROM memberships ms
       JOIN seasons s ON s.id = ms.season_id
      WHERE ms.member_id = ? AND ms.season_id = ?
        AND ms.status = 'active' AND s.status = 'active'`,
    [memberId, seasonId]
  );
  if (!membership) {
    const error = new Error('active membership required for school selection');
    error.status = 403;
    error.code = 'forbidden';
    throw error;
  }
  await db.batch([
    {
      sql: `UPDATE sessions SET season_id = ?
            WHERE id = ? AND member_id = ? AND revoked_at IS NULL`,
      params: [seasonId, sessionId, memberId]
    }
  ]);
}

// Loads the session, member, selected school, and all of the member's own
// memberships. A valid account can exist without a school membership; economy
// routes still reject that actor in api.js. Legacy sessions without a season
// column retain the previous environment/latest-active resolution behavior.
export async function getActorFromSession(db, env, token, now = new Date()) {
  const session = await findSession(db, token, now);
  if (!session) return null;
  const member = await db.get('SELECT * FROM members WHERE id = ?', [session.member_id]);
  if (!member) return null;

  await ensureBetaMembership(db, env, member.id);
  const hasSessionSeason = Object.prototype.hasOwnProperty.call(session, 'season_id');
  let seasonId = hasSessionSeason ? session.season_id : await resolveSeasonId(db, env);
  const memberships = await listMemberMemberships(db, member.id);
  if (!seasonId && memberships.length === 1) seasonId = memberships[0].seasonId;
  const membership = seasonId
    ? memberships.find((item) => item.seasonId === seasonId) ?? null
    : null;
  const moneyScale = seasonId ? await getMoneyScale(db, seasonId) : 1;

  return {
    id: member.id,
    username: member.username,
    alias: member.alias,
    role: membership?.role ?? null,
    membershipStatus: membership?.status ?? 'none',
    seasonId: seasonId ?? null,
    schoolName: membership?.schoolName ?? null,
    moneyScale,
    memberships,
    emailVerified: Boolean(member.email_verified_at),
    synthetic: false,
    sessionId: session.id,
    sessionToken: token
  };
}
