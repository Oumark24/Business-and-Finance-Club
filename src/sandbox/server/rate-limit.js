// Fixed-window rate limiting backed by the D1-shaped db port. Used for
// brute-force protection on login, registration resend, and password
// recovery endpoints. Buckets are derived from the route + client identifier
// (username/email or IP); no credentials or tokens are ever stored.
//
// Table: auth_rate_limits(bucket, window_start, count).

export async function checkRateLimit(db, bucket, { limit = 5, windowMs = 15 * 60 * 1000, now = Date.now() } = {}) {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const row = await db.get('SELECT count FROM auth_rate_limits WHERE bucket = ? AND window_start = ?', [
    bucket,
    windowStart
  ]);
  const count = row?.count ?? 0;
  if (count >= limit) return { allowed: false, retryAfterMs: windowStart + windowMs - now };

  await db.batch([
    {
      sql: `INSERT INTO auth_rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
            ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1`,
      params: [bucket, windowStart]
    }
  ]);
  return { allowed: true, remaining: limit - count - 1 };
}

export async function resetRateLimit(db, bucket, now = Date.now()) {
  const windowMs = 15 * 60 * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  await db.batch([
    {
      sql: 'DELETE FROM auth_rate_limits WHERE bucket = ? AND window_start = ?',
      params: [bucket, windowStart]
    }
  ]);
}

export function rateLimitBucket(action, identifier, ip = 'unknown') {
  return `${action}:${String(identifier).toLowerCase()}:${ip}`;
}
