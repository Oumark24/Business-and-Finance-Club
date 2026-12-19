// Authentication and account services: registration, email verification,
// login/logout, password change, and password recovery.
//
// Security model:
// - Passwords are PBKDF2-SHA256 hashes (see passwords.js); never reversible.
// - Session tokens live only in the HttpOnly cookie; only hashes in D1.
// - Email verification and password-reset tokens are random, single-use,
//   expiring, and stored only as SHA-256 hashes.
// - Login/recovery responses are generic to avoid account enumeration.
// - The client can never choose a role: registration always creates `member`.
// - Email delivery goes through email.js providers; when no provider is
//   configured the API fails closed (email_not_configured) instead of
//   pretending an email was sent.

import { hashPassword, verifyPassword } from './passwords.js';
import { randomToken, hashToken, newId } from './tokens.js';
import { sendEmail, EmailNotConfiguredError, emailSetupInstructions } from './email.js';
import { checkRateLimit, resetRateLimit, rateLimitBucket } from './rate-limit.js';
import {
  SESSION_COOKIE,
  parseCookies,
  createSession,
  revokeSession,
  revokeOtherSessions,
  getActorFromSession,
  clearSessionCookie
} from './sessions.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_TOKEN_TTL_MS = 24 * 3600 * 1000;
const RESET_TOKEN_TTL_MS = 3600 * 1000;

function json(status, body, extra = {}) {
  return { status, body, ...extra };
}

export function normalizeIdentifier(value) {
  return String(value ?? '').trim();
}

function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function validateUsername(username) {
  if (!USERNAME_PATTERN.test(username)) {
    return 'Username must be 3-30 characters: letters, numbers, dot, dash, underscore.';
  }
  return null;
}

function validateEmail(email) {
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return 'A valid email address is required.';
  }
  return null;
}

function validateNewPassword(password, confirmation) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters.`;
  }
  if (confirmation !== undefined && password !== confirmation) {
    return 'Password confirmation does not match.';
  }
  return null;
}

function appBaseUrl(env) {
  return String(env.APP_BASE_URL ?? '').replace(/\/+$/, '');
}

async function currentSeasonId(db, env) {
  if (env.SANDBOX_SEASON_ID) return env.SANDBOX_SEASON_ID;
  const season = await db.get("SELECT id FROM seasons WHERE status = 'active' ORDER BY created_at LIMIT 1");
  return season?.id ?? null;
}

async function findMemberByIdentifier(db, identifier) {
  const needle = normalizeIdentifier(identifier).toLowerCase();
  if (!needle) return null;
  return await db.get(
    'SELECT * FROM members WHERE lower(username) = ? OR lower(email) = ?',
    [needle, needle]
  );
}

async function createEmailVerification(db, env, member, now) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  await db.batch([
    {
      sql: `UPDATE email_verifications SET used_at = ?
            WHERE member_id = ? AND used_at IS NULL`,
      params: [now.toISOString(), member.id]
    },
    {
      sql: `INSERT INTO email_verifications (id, member_id, token_hash, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [newId('ev'), member.id, tokenHash, new Date(now.getTime() + EMAIL_TOKEN_TTL_MS).toISOString(), now.toISOString()]
    }
  ]);
  return token;
}

async function deliverVerificationEmail(env, member, token) {
  const base = appBaseUrl(env);
  const link = base ? `${base}/sandbox/verify-email?token=${encodeURIComponent(token)}` : null;
  await sendEmail(env, {
    to: member.email,
    subject: 'Verify your Business & Finance Club account',
    text: [
      `Hi ${member.alias},`,
      '',
      'Thanks for registering for the Business & Finance Club NYC Economy Sandbox.',
      link ? `Verify your email address: ${link}` : 'Verify your email address using the link in this message.',
      '',
      'This link expires in 24 hours and can only be used once.'
    ].join('\n')
  });
}

// POST /api/sandbox/auth/register
// Public. Idempotent via the Idempotency-Key request header. Never accepts
// a role from the client; every new account becomes an ordinary member.
export async function register({ db, env, body, request, now = new Date() }) {
  const idempotencyKey = String(request.headers.get('idempotency-key') ?? '').trim();
  if (idempotencyKey) {
    const existing = await db.get('SELECT * FROM registration_keys WHERE idempotency_key = ?', [idempotencyKey]);
    if (existing) {
      return json(200, { duplicate: true, memberId: existing.member_id });
    }
  }

  const username = normalizeIdentifier(body.username);
  const email = normalizeEmail(body.email);
  const passwordError = validateNewPassword(body.password, body.passwordConfirmation);
  const usernameError = validateUsername(username);
  const emailError = validateEmail(email);
  if (usernameError || emailError || passwordError) {
    return json(400, {
      error: 'validation_failed',
      fields: { username: usernameError, email: emailError, password: passwordError }
    });
  }

  const seasonId = await currentSeasonId(db, env);
  const season = seasonId ? await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]) : null;
  if (!season || season.status !== 'active') {
    return json(503, { error: 'no_active_season', message: 'Registration is closed until a season is active.' });
  }

  const existing = await findMemberByIdentifier(db, username) ?? await findMemberByIdentifier(db, email);
  if (existing) {
    const field = existing.username.toLowerCase() === username.toLowerCase() ? 'username' : 'email';
    return json(409, { error: 'account_exists', field });
  }

  const passwordHash = await hashPassword(body.password, env);
  const memberId = newId('member');
  const alias = username;
  const createdAt = now.toISOString();
  const verificationToken = randomToken();
  const verificationHash = await hashToken(verificationToken);

  const statements = [
    {
      sql: `INSERT INTO members (id, alias, username, email, password_hash, email_verified_at, created_at)
            VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      params: [memberId, alias, username, email, passwordHash, createdAt]
    },
    {
      sql: `INSERT INTO memberships (id, member_id, season_id, role, status)
            VALUES (?, ?, ?, 'member', 'active')`,
      params: [newId('membership'), memberId, seasonId]
    },
    {
      sql: `INSERT INTO email_verifications (id, member_id, token_hash, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [newId('ev'), memberId, verificationHash, new Date(now.getTime() + EMAIL_TOKEN_TTL_MS).toISOString(), createdAt]
    }
  ];
  if (idempotencyKey) {
    statements.push({
      sql: `INSERT INTO registration_keys (idempotency_key, member_id, created_at) VALUES (?, ?, ?)`,
      params: [idempotencyKey, memberId, createdAt]
    });
  }
  try {
    await db.batch(statements);
  } catch (error) {
    // Unique-index race: another request created the same username/email.
    if (String(error?.message ?? '').includes('UNIQUE')) {
      return json(409, { error: 'account_exists' });
    }
    throw error;
  }

  let emailSent = false;
  let deliveryError = null;
  try {
    await deliverVerificationEmail(env, { id: memberId, alias, email }, verificationToken);
    emailSent = true;
  } catch (error) {
    if (!(error instanceof EmailNotConfiguredError)) throw error;
    deliveryError = error.message;
  }

  return json(201, {
    memberId,
    username,
    alias,
    role: 'member',
    emailVerified: false,
    emailSent,
    ...(deliveryError ? { emailError: deliveryError, emailSetup: emailSetupInstructions() } : {})
  });
}

// POST /api/sandbox/auth/verify-email  { token }
export async function verifyEmail({ db, env, body, now = new Date() }) {
  const token = String(body.token ?? '');
  if (!token) return json(400, { error: 'invalid_token' });
  const tokenHash = await hashToken(token);
  const record = await db.get('SELECT * FROM email_verifications WHERE token_hash = ?', [tokenHash]);
  if (!record || record.used_at || Date.parse(record.expires_at) <= now.getTime()) {
    return json(400, { error: 'invalid_or_expired_token' });
  }
  await db.batch([
    {
      sql: 'UPDATE email_verifications SET used_at = ? WHERE id = ? AND used_at IS NULL',
      params: [now.toISOString(), record.id]
    },
    {
      sql: 'UPDATE members SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL',
      params: [now.toISOString(), record.member_id]
    }
  ]);
  return json(200, { verified: true });
}

// POST /api/sandbox/auth/resend-verification  { identifier }
// Generic response; rate limited.
export async function resendVerification({ db, env, body, request, now = new Date() }) {
  const identifier = normalizeIdentifier(body.identifier);
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'unknown';
  const bucket = rateLimitBucket('resend-verification', identifier || ip, ip);
  const rate = await checkRateLimit(db, bucket, { now: now.getTime() });
  if (!rate.allowed) return json(429, { error: 'rate_limited', retryAfterMs: rate.retryAfterMs });

  const member = await findMemberByIdentifier(db, identifier);
  let emailSent = false;
  let emailError = null;
  if (member && !member.email_verified_at && member.email) {
    try {
      const token = await createEmailVerification(db, env, member, now);
      await deliverVerificationEmail(env, member, token);
      emailSent = true;
    } catch (error) {
      if (!(error instanceof EmailNotConfiguredError)) throw error;
      emailError = error.message;
    }
  }
  if (!emailSent && emailError) {
    // Fail closed: tell the caller delivery is not configured rather than
    // pretending an email was sent.
    return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
  }
  await resetRateLimit(db, bucket, now.getTime());
  return json(200, { message: 'If the account exists and needs verification, a new email has been sent.' });
}

// POST /api/sandbox/auth/login  { identifier, password }
export async function login({ db, env, body, request, now = new Date() }) {
  const identifier = normalizeIdentifier(body.identifier);
  const password = String(body.password ?? '');
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'unknown';
  const bucket = rateLimitBucket('login', identifier || ip, ip);
  const rate = await checkRateLimit(db, bucket, { now: now.getTime() });
  if (!rate.allowed) return json(429, { error: 'rate_limited', retryAfterMs: rate.retryAfterMs });

  const member = await findMemberByIdentifier(db, identifier);
  const passwordOk = member?.password_hash ? await verifyPassword(password, member.password_hash, env) : false;
  if (!member || !passwordOk) {
    return json(401, { error: 'invalid_credentials' });
  }
  if (!member.email_verified_at) {
    return json(403, { error: 'email_not_verified', message: 'Verify your email address before signing in.' });
  }
  const seasonId = await currentSeasonId(db, env);
  const membership = seasonId
    ? await db.get('SELECT * FROM memberships WHERE member_id = ? AND season_id = ?', [member.id, seasonId])
    : null;
  if (!membership) return json(403, { error: 'no_membership' });
  if (membership.status === 'suspended') return json(403, { error: 'account_suspended' });

  const session = await createSession(db, { memberId: member.id, env, request, now });
  await resetRateLimit(db, bucket, now.getTime());
  return json(200, {
    member: {
      id: member.id,
      username: member.username,
      alias: member.alias,
      role: membership.role,
      emailVerified: true
    },
    expiresAt: session.expiresAt
  }, { cookie: session.setCookie });
}

// POST /api/sandbox/auth/logout
export async function logout({ db, env, request, now = new Date() }) {
  const token = parseCookies(request)[SESSION_COOKIE];
  await revokeSession(db, token, now);
  return json(200, { loggedOut: true }, { cookie: clearSessionCookie(env, request) });
}

// GET /api/sandbox/auth/me
export async function me({ db, env, request, now = new Date() }) {
  const token = parseCookies(request)[SESSION_COOKIE];
  const actor = token ? await getActorFromSession(db, env, token, now) : null;
  if (!actor) return json(401, { error: 'not_authenticated' });
  return json(200, {
    member: {
      id: actor.id,
      username: actor.username,
      alias: actor.alias,
      role: actor.role,
      membershipStatus: actor.membershipStatus,
      emailVerified: actor.emailVerified
    }
  });
}

// POST /api/sandbox/auth/change-password
// Requires a valid session and the current password. Other sessions are
// revoked; the current session stays valid.
export async function changePassword({ db, env, body, request, now = new Date() }) {
  const token = parseCookies(request)[SESSION_COOKIE];
  const actor = token ? await getActorFromSession(db, env, token, now) : null;
  if (!actor) return json(401, { error: 'not_authenticated' });

  const currentPassword = String(body.currentPassword ?? '');
  const member = await db.get('SELECT * FROM members WHERE id = ?', [actor.id]);
  const currentOk = member?.password_hash ? await verifyPassword(currentPassword, member.password_hash, env) : false;
  if (!currentOk) return json(401, { error: 'invalid_credentials' });

  const passwordError = validateNewPassword(body.newPassword, body.passwordConfirmation);
  if (passwordError) return json(400, { error: 'validation_failed', fields: { newPassword: passwordError } });

  const passwordHash = await hashPassword(body.newPassword, env);
  await db.batch([
    { sql: 'UPDATE members SET password_hash = ? WHERE id = ?', params: [passwordHash, actor.id] },
    {
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE member_id = ? AND revoked_at IS NULL AND id != ?`,
      params: [now.toISOString(), actor.id, actor.sessionId]
    }
  ]);
  return json(200, { changed: true });
}

// POST /api/sandbox/auth/forgot-password  { identifier }
// Member-initiated recovery. Generic response to prevent enumeration; when
// email delivery is not configured the endpoint fails closed instead.
export async function forgotPassword({ db, env, body, request, now = new Date() }) {
  const identifier = normalizeIdentifier(body.identifier);
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'unknown';
  const bucket = rateLimitBucket('forgot-password', identifier || ip, ip);
  const rate = await checkRateLimit(db, bucket, { now: now.getTime() });
  if (!rate.allowed) return json(429, { error: 'rate_limited', retryAfterMs: rate.retryAfterMs });

  const member = await findMemberByIdentifier(db, identifier);
  if (member && member.email_verified_at && member.email) {
    const token = randomToken();
    const tokenHash = await hashToken(token);
    await db.batch([
      {
        sql: `UPDATE password_resets SET used_at = ? WHERE member_id = ? AND used_at IS NULL`,
        params: [now.toISOString(), member.id]
      },
      {
        sql: `INSERT INTO password_resets (id, member_id, token_hash, requested_by, expires_at, created_at)
              VALUES (?, ?, ?, 'member', ?, ?)`,
        params: [newId('reset'), member.id, tokenHash, new Date(now.getTime() + RESET_TOKEN_TTL_MS).toISOString(), now.toISOString()]
      }
    ]);
    try {
      const base = appBaseUrl(env);
      const link = base ? `${base}/sandbox/reset-password?token=${encodeURIComponent(token)}` : `token: ${token}`;
      await sendEmail(env, {
        to: member.email,
        subject: 'Reset your Business & Finance Club password',
        text: [
          `Hi ${member.alias},`,
          '',
          'A password reset was requested for your account.',
          `Reset your password: ${link}`,
          '',
          'This link expires in 1 hour and can only be used once.',
          'If you did not request this, you can ignore this email.'
        ].join('\n')
      });
    } catch (error) {
      if (!(error instanceof EmailNotConfiguredError)) throw error;
      return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
    }
  }
  await resetRateLimit(db, bucket, now.getTime());
  return json(200, { message: 'If the account exists, a recovery email has been sent.' });
}

// POST /api/sandbox/auth/reset-password  { token, newPassword, passwordConfirmation }
// Single-use, expiring token. All existing sessions are revoked except the
// current one (if it belongs to the same member).
export async function resetPassword({ db, env, body, request, now = new Date() }) {
  const token = String(body.token ?? '');
  if (!token) return json(400, { error: 'invalid_token' });
  const passwordError = validateNewPassword(body.newPassword, body.passwordConfirmation);
  if (passwordError) return json(400, { error: 'validation_failed', fields: { newPassword: passwordError } });

  const tokenHash = await hashToken(token);
  const record = await db.get('SELECT * FROM password_resets WHERE token_hash = ?', [tokenHash]);
  if (!record || record.used_at || Date.parse(record.expires_at) <= now.getTime()) {
    return json(400, { error: 'invalid_or_expired_token' });
  }

  const passwordHash = await hashPassword(body.newPassword, env);
  const currentToken = parseCookies(request)[SESSION_COOKIE];
  let keepSessionId = '';
  if (currentToken) {
    const actor = await getActorFromSession(db, env, currentToken, now);
    if (actor && actor.id === record.member_id) keepSessionId = actor.sessionId;
  }

  await db.batch([
    { sql: 'UPDATE members SET password_hash = ? WHERE id = ?', params: [passwordHash, record.member_id] },
    { sql: 'UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', params: [now.toISOString(), record.id] },
    {
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE member_id = ? AND revoked_at IS NULL AND id != ?`,
      params: [now.toISOString(), record.member_id, keepSessionId]
    }
  ]);
  return json(200, { reset: true });
}
