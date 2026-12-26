// Atomic fixed-window rate limiting backed by the D1-shaped db port.
//
// Every check is one SQL statement: the INSERT ... ON CONFLICT ... WHERE
// clause increments only while the current count is below the limit and
// RETURNING tells the caller whether that attempt was allowed. Concurrent
// requests therefore cannot both pass a stale read. Buckets contain SHA-256
// hashes of identifiers/IP addresses, never passwords, raw tokens, or raw
// account identifiers. Fixed windows expire automatically; successful logins
// clear only their own buckets so a legitimate member is not locked out
// permanently.
//
// Table: auth_rate_limits(bucket, window_start, count).

import { hashToken } from './tokens.js';

export const DEFAULT_RATE_WINDOW_MS = 15 * 60 * 1000;

// Deliberately small, documented defaults. Applications may tune these in
// code after measuring their deployment; no secret or credential is needed
// to configure them.
export const RATE_LIMIT_POLICIES = Object.freeze({
  login: { identifierLimit: 5, ipLimit: 20, windowMs: DEFAULT_RATE_WINDOW_MS },
  registration: { identifierLimit: 5, ipLimit: 10, windowMs: 60 * 60 * 1000 },
  recovery: { identifierLimit: 3, ipLimit: 10, windowMs: DEFAULT_RATE_WINDOW_MS },
  resend: { identifierLimit: 3, ipLimit: 10, windowMs: DEFAULT_RATE_WINDOW_MS },
  'school-join': { identifierLimit: 10, ipLimit: 30, windowMs: DEFAULT_RATE_WINDOW_MS },
  'school-select': { identifierLimit: 20, ipLimit: 40, windowMs: DEFAULT_RATE_WINDOW_MS }
});

function normalized(value, fallback) {
  const text = String(value ?? '').trim().toLowerCase();
  return text || fallback;
}

// Identifier+IP bucket. Hashing is async because it uses Web Crypto, which is
// available in both Cloudflare Workers and the Node test runtime.
export async function rateLimitBucket(action, identifier = '', ip = 'unknown') {
  const [identifierHash, ipHash] = await Promise.all([
    hashToken(normalized(identifier, 'anonymous')),
    hashToken(normalized(ip, 'unknown'))
  ]);
  return `${action}:identifier:${identifierHash}:ip:${ipHash}`;
}

// IP-only bucket. This is what prevents an attacker from bypassing the
// account bucket by changing usernames or email addresses.
export async function rateLimitIpBucket(action, ip = 'unknown') {
  const ipHash = await hashToken(normalized(ip, 'unknown'));
  return `${action}:ip:${ipHash}`;
}

export async function checkRateLimit(db, bucket, { limit = 5, windowMs = DEFAULT_RATE_WINDOW_MS, now = Date.now() } = {}) {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new TypeError('rate limit must be a positive integer');
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw new TypeError('rate window must be positive');
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const row = await db.get(
    `INSERT INTO auth_rate_limits (bucket, window_start, count)
     VALUES (?, ?, 1)
     ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1
     WHERE auth_rate_limits.count < ?
     RETURNING count`,
    [bucket, windowStart, limit]
  );
  if (!row) {
    return { allowed: false, retryAfterMs: Math.max(0, windowStart + windowMs - now) };
  }
  return { allowed: true, remaining: Math.max(0, limit - row.count), count: row.count };
}

// Check buckets in order. The IP bucket is supplied first by auth-service so
// a request already over the IP limit does not consume an account bucket.
export async function checkRateLimitBuckets(db, buckets, { now = Date.now() } = {}) {
  for (const { bucket, limit, windowMs = DEFAULT_RATE_WINDOW_MS } of buckets) {
    const result = await checkRateLimit(db, bucket, { limit, windowMs, now });
    if (!result.allowed) return result;
  }
  return { allowed: true };
}

export async function resetRateLimit(db, bucket, now = Date.now(), windowMs = DEFAULT_RATE_WINDOW_MS) {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  await db.batch([
    {
      sql: 'DELETE FROM auth_rate_limits WHERE bucket = ? AND window_start = ?',
      params: [bucket, windowStart]
    }
  ]);
}
