import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_RATE_WINDOW_MS,
  checkRateLimit
} from '../src/sandbox/server/rate-limit.js';
import { callApi, createAuthContext } from './sandbox-auth-test-helpers.mjs';

const IP = '203.0.113.10';
const ipHeaders = { 'cf-connecting-ip': IP };

test('rate-limit check and increment are atomic under concurrent calls', async (t) => {
  const { db } = await createAuthContext(t);
  const bucket = 'test:atomic';
  const results = await Promise.all(
    Array.from({ length: 8 }, () => checkRateLimit(db, bucket, { limit: 3, now: 1000 }))
  );
  assert.equal(results.filter((result) => result.allowed).length, 3);
  assert.equal(results.filter((result) => !result.allowed).length, 5);
  assert.equal(db.get('SELECT count FROM auth_rate_limits WHERE bucket = ?', [bucket]).count, 3);
});

test('fixed windows expire instead of permanently locking a member out', async (t) => {
  const { db } = await createAuthContext(t);
  const bucket = 'test:expiry';
  const now = 1_000_000;
  assert.equal((await checkRateLimit(db, bucket, { limit: 1, now })).allowed, true);
  assert.equal((await checkRateLimit(db, bucket, { limit: 1, now })).allowed, false);
  assert.equal(
    (await checkRateLimit(db, bucket, { limit: 1, now: now + DEFAULT_RATE_WINDOW_MS + 1 })).allowed,
    true
  );
});

test('IP limits stop identifier rotation and rate records contain no raw secrets', async (t) => {
  const { db, env } = await createAuthContext(t);
  const password = 'not-a-real-password-but-a-secret';
  for (let index = 0; index < 20; index += 1) {
    const result = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      headers: ipHeaders,
      body: { identifier: `missing-${index}`, password }
    });
    assert.equal(result.status, 401, `attempt ${index + 1}`);
  }
  const blocked = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    headers: ipHeaders,
    body: { identifier: 'another-missing-user', password }
  });
  assert.equal(blocked.status, 429);

  const buckets = db.all('SELECT bucket FROM auth_rate_limits').map((row) => row.bucket);
  assert.ok(buckets.length > 0);
  for (const bucket of buckets) {
    assert.ok(!bucket.includes(IP), 'raw IP must not be stored');
    assert.ok(!bucket.includes(password), 'password material must not be stored');
    assert.ok(!bucket.includes('missing-'), 'raw account identifier must not be stored');
  }
});

test('registration is throttled by IP even with unique usernames and emails', async (t) => {
  const { env } = await createAuthContext(t);
  for (let index = 0; index < 10; index += 1) {
    const result = await callApi(env, '/api/sandbox/auth/register', {
      method: 'POST',
      headers: ipHeaders,
      body: {
        username: `bulk${index}`,
        email: `bulk${index}@test.local`,
        password: 'BulkMemberPassword123!',
        passwordConfirmation: 'BulkMemberPassword123!'
      }
    });
    assert.equal(result.status, 201, `registration ${index + 1}`);
  }
  const blocked = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: ipHeaders,
    body: {
      username: 'bulk11',
      email: 'bulk11@test.local',
      password: 'BulkMemberPassword123!',
      passwordConfirmation: 'BulkMemberPassword123!'
    }
  });
  assert.equal(blocked.status, 429);
});

test('generic recovery and resend responses do not reset their rate counters', async (t) => {
  const { env } = await createAuthContext(t);
  for (let index = 0; index < 3; index += 1) {
    const recovery = await callApi(env, '/api/sandbox/auth/forgot-password', {
      method: 'POST',
      headers: ipHeaders,
      body: { identifier: 'unknown-recovery-user' }
    });
    assert.equal(recovery.status, 200);
  }
  const recoveryBlocked = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    headers: ipHeaders,
    body: { identifier: 'unknown-recovery-user' }
  });
  assert.equal(recoveryBlocked.status, 429);

  for (let index = 0; index < 3; index += 1) {
    const resend = await callApi(env, '/api/sandbox/auth/resend-verification', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.11' },
      body: { identifier: 'unknown-resend-user' }
    });
    assert.equal(resend.status, 200);
  }
  const resendBlocked = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '203.0.113.11' },
    body: { identifier: 'unknown-resend-user' }
  });
  assert.equal(resendBlocked.status, 429);
});

test('production ignores spoofed forwarding headers for IP limiting', async (t) => {
  const { env } = await createAuthContext(t);
  env.SANDBOX_RUNTIME = 'production';
  env.ENVIRONMENT = 'production';
  for (let index = 0; index < 20; index += 1) {
    const result = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': `198.51.100.${index + 1}` },
      body: { identifier: `forwarded-missing-${index}`, password: 'wrong-password' }
    });
    assert.equal(result.status, 401);
  }
  const blocked = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.250' },
    body: { identifier: 'forwarded-missing-final', password: 'wrong-password' }
  });
  assert.equal(blocked.status, 429);
});
