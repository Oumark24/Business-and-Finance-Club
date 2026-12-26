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

import { hashPassword, verifyPassword, getDummyPasswordHash } from './passwords.js';
import { randomToken, hashToken, newId } from './tokens.js';
import { sendEmail, EmailNotConfiguredError, emailSetupInstructions, requireAppBaseUrl, assertEmailDeliveryConfigured } from './email.js';
import {
  RATE_LIMIT_POLICIES,
  checkRateLimitBuckets,
  resetRateLimit,
  rateLimitBucket,
  rateLimitIpBucket
} from './rate-limit.js';
import {
  SESSION_COOKIE,
  parseCookies,
  createSession,
  revokeSession,
  revokeOtherSessions,
  getActorFromSession,
  listMemberMemberships,
  clearSessionCookie
} from './sessions.js';
import { isSuspended, resolveSeasonId } from './authorization.js';
import { getMoneyScale } from './money-scale.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_TOKEN_TTL_MS = 24 * 3600 * 1000;
const RESET_TOKEN_TTL_MS = 3600 * 1000;
const VERIFICATION_LOCK_MS = 120 * 1000;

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
  return requireAppBaseUrl(env);
}

function requestIp(request, env) {
  // Cloudflare sets cf-connecting-ip and overwrites client-supplied values.
  const cloudflareIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cloudflareIp) return cloudflareIp;
  // Forwarding headers are caller-controlled outside Cloudflare. Never trust
  // them for a production runtime; use a shared fail-closed bucket instead.
  if (env?.ENVIRONMENT === 'production' || env?.SANDBOX_RUNTIME === 'production') return 'unknown';
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0].trim();
  return forwarded || 'unknown';
}

function timestampMs(now) {
  return now instanceof Date ? now.getTime() : Number(now);
}

async function checkAuthRateLimit(db, env, action, identifier, request, now) {
  const policy = RATE_LIMIT_POLICIES[action];
  if (!policy) throw new TypeError(`Unknown rate-limit policy: ${action}`);
  const ip = requestIp(request, env);
  const timestamp = timestampMs(now);
  // IP first: an IP-limited request does not consume the identifier bucket.
  const buckets = [
    { kind: 'ip', bucket: await rateLimitIpBucket(action, ip), limit: policy.ipLimit, windowMs: policy.windowMs },
    {
      kind: 'identifier',
      bucket: await rateLimitBucket(action, identifier || 'anonymous', ip),
      limit: policy.identifierLimit,
      windowMs: policy.windowMs
    }
  ];
  const rate = await checkRateLimitBuckets(db, buckets, { now: timestamp });
  return { rate, buckets, windowMs: policy.windowMs, timestamp };
}

async function clearAuthRateLimit(context, db) {
  // A successful login may clear only its own identifier bucket. The IP-only
  // bucket is shared by every account and must remain intact so one member's
  // successful login cannot reset protection for other members behind that IP.
  for (const { kind, bucket } of context.buckets) {
    if (kind !== 'identifier') continue;
    await resetRateLimit(db, bucket, context.timestamp, context.windowMs);
  }
}

function emailConfigurationFailure(env) {
  try {
    assertEmailDeliveryConfigured(env);
    return null;
  } catch (error) {
    if (!(error instanceof EmailNotConfiguredError)) throw error;
    return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
  }
}

async function currentSeasonId(db, env) {
  return resolveSeasonId(db, env);
}

function publicMemberships(memberships) {
  return memberships.map((membership) => ({
    seasonId: membership.seasonId,
    schoolId: membership.schoolId ?? null,
    schoolName: membership.schoolName,
    role: membership.role,
    status: membership.status,
    seasonStatus: membership.seasonStatus
  }));
}

function memberView(member, membership, memberships, moneyScale = 1) {
  return {
    id: member.id,
    username: member.username,
    alias: member.alias,
    role: membership?.role ?? null,
    membershipStatus: membership?.status ?? 'none',
    seasonId: membership?.seasonId ?? null,
    schoolId: membership?.schoolId ?? null,
    schoolName: membership?.schoolName ?? null,
    moneyScale,
    memberships: publicMemberships(memberships),
    emailVerified: member.emailVerified ?? Boolean(member.email_verified_at),
    synthetic: false
  };
}

async function findMemberByIdentifier(db, identifier) {
  const needle = normalizeIdentifier(identifier).toLowerCase();
  if (!needle) return null;
  return await db.get(
    'SELECT * FROM members WHERE lower(username) = ? OR lower(email) = ?',
    [needle, needle]
  );
}

async function createEmailVerification(db, member, now) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  const verificationId = newId('ev');
  // Do not invalidate older tokens yet. If delivery fails, the new token can
  // be removed while the member retains their previous usable link.
  await db.batch([
    {
      sql: `INSERT INTO email_verifications (id, member_id, token_hash, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [verificationId, member.id, tokenHash, new Date(now.getTime() + EMAIL_TOKEN_TTL_MS).toISOString(), now.toISOString()]
    }
  ]);
  return { token, verificationId };
}

async function invalidateOtherEmailVerifications(db, memberId, verificationId, now) {
  // Runs only after the new email was delivered successfully. The batch is
  // atomic, so a failure leaves the previous tokens untouched.
  await db.batch([
    {
      sql: `UPDATE email_verifications SET used_at = ?
            WHERE member_id = ? AND id != ? AND used_at IS NULL`,
      params: [now.toISOString(), memberId, verificationId]
    }
  ]);
}

async function discardEmailVerification(db, verificationId) {
  await db.batch([
    {
      sql: 'DELETE FROM email_verifications WHERE id = ? AND used_at IS NULL',
      params: [verificationId]
    }
  ]);
}

// Acquire a short-lived, owner-checked D1 lease. The conditional insert or
// update is atomic across Worker isolates. If another isolate holds a fresh
// lease, no row is returned and the caller must retry later. The lease expires
// after two minutes, so a crashed request cannot block resend permanently.
async function acquireVerificationLock(db, memberId, now) {
  const ownerId = newId('verification-resend');
  const timestamp = now.getTime();
  const row = await db.get(
    `INSERT INTO email_verification_locks (member_id, locked_at, owner_id)
     VALUES (?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET
       locked_at = excluded.locked_at,
       owner_id = excluded.owner_id
     WHERE email_verification_locks.locked_at <= ?
     RETURNING owner_id`,
    [memberId, timestamp, ownerId, timestamp - VERIFICATION_LOCK_MS]
  );
  return row ? { ownerId } : null;
}

async function releaseVerificationLock(db, memberId, ownerId) {
  await db.batch([
    {
      sql: 'DELETE FROM email_verification_locks WHERE member_id = ? AND owner_id = ?',
      params: [memberId, ownerId]
    }
  ]);
}

function emailDeliveryError(error) {
  return error instanceof EmailNotConfiguredError ? error.message : 'email_delivery_failed';
}

async function deliverVerificationEmail(env, member, token) {
  const base = appBaseUrl(env);
  const link = `${base}/sandbox/verify-email?token=${encodeURIComponent(token)}`;
  await sendEmail(env, {
    to: member.email,
    subject: 'Verify your Business & Finance Club account',
    text: [
      `Hi ${member.alias},`,
      '',
      'Thanks for registering for the Business & Finance Club NYC Economy Sandbox.',
      `Verify your email address: ${link}`,
      '',
      'This link expires in 24 hours and can only be used once.'
    ].join('\n')
  });
}

// POST /api/sandbox/auth/register
// Public. Idempotent via the Idempotency-Key request header. Never accepts
// a role from the client. Account creation does not create a school membership;
// the verified user joins a school separately with its access code.
export async function register({ db, env, body, request, now = new Date() }) {
  const idempotencyKey = String(request.headers.get('idempotency-key') ?? '').trim();
  if (idempotencyKey) {
    const existing = await db.get('SELECT * FROM registration_keys WHERE idempotency_key = ?', [idempotencyKey]);
    if (existing) {
      const member = await db.get('SELECT email_verified_at FROM members WHERE id = ?', [existing.member_id]);
      return json(200, {
        duplicate: true,
        memberId: existing.member_id,
        verificationRequired: !member?.email_verified_at
      });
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

  // Validate first so malformed probes do not consume registration quota;
  // valid automated attempts are limited by both identifier and IP.
  const registrationRate = await checkAuthRateLimit(
    db,
    env,
    'registration',
    `${username}|${email}`,
    request,
    now
  );
  if (!registrationRate.rate.allowed) {
    return json(429, { error: 'rate_limited', retryAfterMs: registrationRate.rate.retryAfterMs });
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
    // Coordinate initial delivery with resend so a concurrent token rotation
    // cannot invalidate the link while it is being sent.
    const lock = await acquireVerificationLock(db, memberId, now);
    if (!lock) {
      deliveryError = 'verification_in_progress';
    } else {
      try {
        await deliverVerificationEmail(env, { id: memberId, alias, email }, verificationToken);
        emailSent = true;
      } catch (error) {
        // The account and its first token are already committed. Report
        // delivery failure honestly and leave resend verification available.
        deliveryError = emailDeliveryError(error);
      } finally {
        try {
          await releaseVerificationLock(db, memberId, lock.ownerId);
        } catch {
          // The lease expires automatically; cleanup failure is not a delivery
          // failure and must not be reported as one.
        }
      }
    }
  } catch (error) {
    deliveryError = emailDeliveryError(error);
  }

  return json(201, {
    memberId,
    username,
    alias,
    role: 'member',
    membershipStatus: 'none',
    membershipRequired: true,
    memberships: [],
    emailVerified: false,
    verificationRequired: true,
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
  const redemptionId = newId('email-verification-redemption');
  const consumedAt = now.toISOString();
  await db.batch([
    {
      // The compare-and-swap is the first statement in the atomic batch. A
      // concurrent winner makes this update affect zero rows.
      sql: `UPDATE email_verifications SET used_at = ?, redemption_id = ?
            WHERE id = ? AND used_at IS NULL AND expires_at > ?`,
      params: [consumedAt, redemptionId, record.id, consumedAt]
    },
    {
      // Condition the account change on this attempt's marker, not merely on
      // a stale read from before the batch. A losing request changes nothing.
      sql: `UPDATE members SET email_verified_at = ?
            WHERE id = (
              SELECT member_id FROM email_verifications
              WHERE id = ? AND redemption_id = ?
            ) AND email_verified_at IS NULL`,
      params: [consumedAt, record.id, redemptionId]
    }
  ]);
  const redeemed = await db.get('SELECT redemption_id FROM email_verifications WHERE id = ?', [record.id]);
  if (redeemed?.redemption_id !== redemptionId) {
    return json(400, { error: 'invalid_or_expired_token' });
  }
  return json(200, { verified: true });
}

// POST /api/sandbox/auth/resend-verification  { identifier }
// Generic response; rate limited.
export async function resendVerification({ db, env, body, request, now = new Date() }) {
  const identifier = normalizeIdentifier(body.identifier);
  const rateContext = await checkAuthRateLimit(db, env, 'resend', identifier, request, now);
  if (!rateContext.rate.allowed) {
    return json(429, { error: 'rate_limited', retryAfterMs: rateContext.rate.retryAfterMs });
  }
  const configurationFailure = emailConfigurationFailure(env);
  if (configurationFailure) return configurationFailure;

  const member = await findMemberByIdentifier(db, identifier);
  if (member && !member.email_verified_at && member.email) {
    const lock = await acquireVerificationLock(db, member.id, now);
    if (!lock) {
      return json(503, { error: 'verification_in_progress', emailSent: false });
    }
    try {
      const { token, verificationId } = await createEmailVerification(db, member, now);
      try {
        await deliverVerificationEmail(env, member, token);
      } catch (error) {
        // The new link was not delivered. Remove only that new credential;
        // older tokens remain valid and the member can retry or use them.
        await discardEmailVerification(db, verificationId);
        return json(503, {
          error: emailDeliveryError(error),
          emailSent: false,
          emailSetup: emailSetupInstructions()
        });
      }
      try {
        // Invalidate older links only after successful delivery. The batch is
        // atomic, so a failure leaves the previous tokens untouched.
        await invalidateOtherEmailVerifications(db, member.id, verificationId, now);
      } catch {
        // Delivery already succeeded. Keep the delivered token usable and
        // report the cleanup failure without misreporting provider failure.
        return json(200, {
          message: 'If the account exists and needs verification, a new email has been sent. Older verification links could not be invalidated and may still be usable.',
          emailSent: true,
          olderTokensInvalidated: false
        });
      }
    } finally {
      try {
        await releaseVerificationLock(db, member.id, lock.ownerId);
      } catch {
        // A stale lease expires automatically; cleanup failure must not turn
        // a completed email operation into a false delivery failure.
      }
    }
  }
  return json(200, { message: 'If the account exists and needs verification, a new email has been sent.' });
}

// POST /api/sandbox/auth/login  { identifier, password }
export async function login({ db, env, body, request, now = new Date() }) {
  const identifier = normalizeIdentifier(body.identifier);
  const password = String(body.password ?? '');
  const rateContext = await checkAuthRateLimit(db, env, 'login', identifier, request, now);
  if (!rateContext.rate.allowed) {
    return json(429, { error: 'rate_limited', retryAfterMs: rateContext.rate.retryAfterMs });
  }

  const member = await findMemberByIdentifier(db, identifier);
  // Unknown accounts and legacy rows without a hash still perform PBKDF2
  // verification against a cached valid dummy hash. This keeps the public
  // 401 response while avoiding a measurable "account exists" timing path.
  const passwordHash = member?.password_hash || await getDummyPasswordHash(env);
  const passwordOk = await verifyPassword(password, passwordHash, env);
  if (!member || !passwordOk) {
    return json(401, { error: 'invalid_credentials' });
  }
  if (!member.email_verified_at) {
    return json(403, { error: 'email_not_verified', message: 'Verify your email address before signing in.' });
  }
  const memberships = await listMemberMemberships(db, member.id);
  const requestedSeasonId = typeof body.seasonId === 'string' ? body.seasonId.trim() : '';
  let membership = requestedSeasonId
    ? memberships.find((item) => item.seasonId === requestedSeasonId) ?? null
    : null;
  if (requestedSeasonId && !membership) return json(403, { error: 'no_membership' });

  if (!membership) {
    const seasonId = await currentSeasonId(db, env);
    membership = memberships.find((item) => item.seasonId === seasonId) ?? null;
  }
  if (!membership) {
    const active = memberships.filter((item) => item.status === 'active' && item.seasonStatus === 'active');
    if (active.length > 0) membership = active[0];
  }
  if (membership?.status === 'suspended') return json(403, { error: 'account_suspended' });
  if (membership && membership.seasonStatus !== 'active') return json(403, { error: 'season_not_active' });
  if (!membership && memberships.length > 0) {
    const suspended = memberships.some((item) => item.status === 'suspended');
    return json(403, { error: suspended ? 'account_suspended' : 'season_not_active' });
  }

  const session = await createSession(db, {
    memberId: member.id,
    env,
    request,
    now,
    seasonId: membership?.seasonId ?? null
  });
  // A successful login clears only this account's identifier bucket. The
  // shared IP bucket remains counted; fixed windows expire without a login.
  await clearAuthRateLimit(rateContext, db);
  return json(200, {
    member: memberView(member, membership, memberships, await getMoneyScale(db, membership?.seasonId)),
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
  const membership = actor.memberships?.find((item) => item.seasonId === actor.seasonId) ?? null;
  return json(200, {
    member: memberView(actor, membership, actor.memberships ?? [], actor.moneyScale ?? 1)
  });
}

// POST /api/sandbox/auth/change-password
// Requires a valid session and the current password. Other sessions are
// revoked; the current session stays valid.
export async function changePassword({ db, env, body, request, now = new Date() }) {
  const token = parseCookies(request)[SESSION_COOKIE];
  const actor = token ? await getActorFromSession(db, env, token, now) : null;
  if (!actor) return json(401, { error: 'not_authenticated' });
  if (isSuspended(actor)) return json(403, { error: 'account_suspended' });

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
  const rateContext = await checkAuthRateLimit(db, env, 'recovery', identifier, request, now);
  if (!rateContext.rate.allowed) {
    return json(429, { error: 'rate_limited', retryAfterMs: rateContext.rate.retryAfterMs });
  }
  const configurationFailure = emailConfigurationFailure(env);
  if (configurationFailure) return configurationFailure;

  const member = await findMemberByIdentifier(db, identifier);
  if (member && member.email_verified_at && member.email) {
    let base;
    try {
      // Validate before creating a credential so a missing/invalid base URL
      // cannot leave an unusable recovery link or an orphaned token.
      base = appBaseUrl(env);
    } catch (error) {
      if (!(error instanceof EmailNotConfiguredError)) throw error;
      return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
    }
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
      const link = `${base}/sandbox/reset-password?token=${encodeURIComponent(token)}`;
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
  return json(200, { message: 'If the account exists, a recovery email has been sent.' });
}

// POST /api/sandbox/auth/reset-password  { token, newPassword, passwordConfirmation }
// Single-use, expiring token. Redemption is an atomic compare-and-swap batch:
// only the request carrying the winning redemption marker can change the
// password or revoke sessions. All existing sessions are revoked.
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
  const redemptionId = newId('password-reset-redemption');
  const consumedAt = now.toISOString();
  await db.batch([
    {
      sql: `UPDATE password_resets SET used_at = ?, redemption_id = ?
            WHERE id = ? AND used_at IS NULL AND expires_at > ?`,
      params: [consumedAt, redemptionId, record.id, consumedAt]
    },
    {
      sql: `UPDATE members SET password_hash = ?
            WHERE id = (
              SELECT member_id FROM password_resets
              WHERE id = ? AND redemption_id = ?
            )`,
      params: [passwordHash, record.id, redemptionId]
    },
    {
      sql: `UPDATE sessions SET revoked_at = ?
            WHERE member_id = (
              SELECT member_id FROM password_resets
              WHERE id = ? AND redemption_id = ?
            ) AND revoked_at IS NULL`,
      params: [consumedAt, record.id, redemptionId]
    }
  ]);
  const redeemed = await db.get('SELECT redemption_id FROM password_resets WHERE id = ?', [record.id]);
  if (redeemed?.redemption_id !== redemptionId) {
    return json(400, { error: 'invalid_or_expired_token' });
  }
  return json(200, { reset: true });
}
