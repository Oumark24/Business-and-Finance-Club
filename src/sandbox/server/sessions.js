// Server-side sessions backed by the D1-shaped db port.
// The raw session token exists only in the HttpOnly `sb_session` cookie;
// the database stores only its SHA-256 hash. Sessions expire, can be
// revoked individually (logout) or in bulk (password change/reset, suspend).
// Authentication tokens are never stored in localStorage.

import { randomToken, hashToken, newId } from './tokens.js';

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
  const secure = env?.ENVIRONMENT === 'production' || new URL(request.url).protocol === 'https:';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(env, request) {
  return `${SESSION_COOKIE}=; ${cookieOptions(env, request, 0)}`;
}

export async function createSession(db, { memberId, env, request, now = new Date() }) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  const expiresAt = new Date(now.getTime() + sessionTtlMs(env));
  const sessionId = newId('session');
  await db.batch([
    {
      sql: `INSERT INTO sessions (id, member_id, token_hash, created_at, expires_at, user_agent)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [sessionId, memberId, tokenHash, now.toISOString(), expiresAt.toISOString(), request.headers.get('user-agent') ?? null]
    }
  ]);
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

// Loads the session, member, and current-season membership and builds the
// actor object used by authorization. Returns null for missing, expired,
// revoked, or unknown sessions.
export async function getActorFromSession(db, env, token, now = new Date()) {
  const session = await findSession(db, token, now);
  if (!session) return null;
  const member = await db.get('SELECT * FROM members WHERE id = ?', [session.member_id]);
  if (!member) return null;
  const seasonId = env.SANDBOX_SEASON_ID ?? (await db.get("SELECT id FROM seasons WHERE status = 'active' ORDER BY created_at LIMIT 1"))?.id;
  if (!seasonId) return null;
  const membership = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [member.id, seasonId]
  );
  if (!membership) return null;
  return {
    id: member.id,
    username: member.username,
    alias: member.alias,
    role: membership.role,
    membershipStatus: membership.status,
    seasonId,
    emailVerified: Boolean(member.email_verified_at),
    synthetic: false,
    sessionId: session.id,
    sessionToken: token
  };
}
