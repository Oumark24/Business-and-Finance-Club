import assert from 'node:assert/strict';
import test from 'node:test';

import { getDummyPasswordHash } from '../src/sandbox/server/passwords.js';
import {
  callApi,
  createAuthContext,
  latestOutboxToken
} from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };

function failOutboxBeforeWrite(env) {
  const originalPush = env.EMAIL_OUTBOX.push;
  env.EMAIL_OUTBOX.push = () => {
    throw new Error('simulated provider failure');
  };
  return () => {
    env.EMAIL_OUTBOX.push = originalPush;
  };
}

function failOtherVerificationInvalidation(db) {
  const originalBatch = db.batch;
  db.batch = async (statements) => {
    const invalidatesOthers = statements.some(({ sql }) =>
      sql.includes('UPDATE email_verifications SET used_at') && sql.includes('id != ?')
    );
    if (invalidatesOthers) throw new Error('simulated invalidation failure');
    return originalBatch.call(db, statements);
  };
  return () => {
    db.batch = originalBatch;
  };
}

test('successful login preserves the shared IP rate-limit bucket', async (t) => {
  const { db, env } = await createAuthContext(t);
  const headers = { 'cf-connecting-ip': '203.0.113.55' };
  for (let index = 0; index < 19; index += 1) {
    const result = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      headers,
      body: { identifier: `other-account-${index}`, password: 'wrong-password' }
    });
    assert.equal(result.status, 401);
  }

  const success = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    headers,
    body: ALICE
  });
  assert.equal(success.status, 200);
  const ipRows = db.all("SELECT bucket, count FROM auth_rate_limits WHERE bucket LIKE 'login:ip:%'");
  assert.equal(ipRows.length, 1, 'the shared IP bucket must not be erased');
  assert.equal(ipRows[0].count, 20);

  const blocked = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    headers,
    body: { identifier: 'another-other-account', password: 'wrong-password' }
  });
  assert.equal(blocked.status, 429, 'one account login must not reset other accounts\' IP protection');
});

test('known and unknown login paths both perform password verification', async (t) => {
  const { env } = await createAuthContext(t);
  const dummyHash = await getDummyPasswordHash(env);
  assert.equal(await getDummyPasswordHash(env), dummyHash, 'dummy hash should be reusable');
  assert.match(dummyHash, /^pbkdf2\$sha256\$10000\$/);

  const originalDeriveBits = crypto.subtle.deriveBits;
  let derivations = 0;
  crypto.subtle.deriveBits = async function (...args) {
    derivations += 1;
    return originalDeriveBits.apply(this, args);
  };
  try {
    const incorrect = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      body: { identifier: 'alice', password: 'WrongPassword123!' }
    });
    const unknown = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      body: { identifier: 'no-such-account', password: 'WrongPassword123!' }
    });
    assert.equal(incorrect.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(incorrect.body, unknown.body);
    assert.equal(derivations, 2, 'each login path must derive a password hash exactly once');
  } finally {
    crypto.subtle.deriveBits = originalDeriveBits;
  }
});

test('registration provider failure is honest, retry-safe, and recoverable through resend', async (t) => {
  const { db, env } = await createAuthContext(t);
  const body = {
    username: 'retry-member',
    email: 'retry-member@test.local',
    password: 'RetryMemberPassword123!',
    passwordConfirmation: 'RetryMemberPassword123!'
  };
  const restoreOutbox = failOutboxBeforeWrite(env);
  const first = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { 'idempotency-key': 'retry-registration-key' },
    body
  });
  restoreOutbox();
  assert.equal(first.status, 201);
  assert.equal(first.body.emailSent, false);
  assert.equal(first.body.emailError, 'email_delivery_failed');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM members WHERE username = 'retry-member'").n, 1);

  const retryWithoutKey = await callApi(env, '/api/sandbox/auth/register', { method: 'POST', body });
  assert.equal(retryWithoutKey.status, 409);
  const retryWithKey = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { 'idempotency-key': 'retry-registration-key' },
    body
  });
  assert.equal(retryWithKey.status, 200);
  assert.equal(retryWithKey.body.duplicate, true);
  assert.equal(retryWithKey.body.verificationRequired, true);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM members WHERE username = 'retry-member'").n, 1);

  const resend = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'retry-member' }
  });
  assert.equal(resend.status, 200);
  const token = latestOutboxToken(env, 'retry-member@test.local');
  const verified = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token }
  });
  assert.equal(verified.status, 200);
  const login = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'retry-member', password: body.password }
  });
  assert.equal(login.status, 200);
});

test('failed resend preserves old tokens and successful resend invalidates them', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'token-retry-member',
      email: 'token-retry-member@test.local',
      password: 'TokenRetryPassword123!',
      passwordConfirmation: 'TokenRetryPassword123!'
    }
  });
  assert.equal(registration.status, 201);
  const oldToken = latestOutboxToken(env, 'token-retry-member@test.local');
  const oldRecord = db.get('SELECT id, used_at FROM email_verifications WHERE member_id = ?', [registration.body.memberId]);
  assert.equal(oldRecord.used_at, null);

  const restoreOutbox = failOutboxBeforeWrite(env);
  const failed = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'token-retry-member' }
  });
  restoreOutbox();
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error, 'email_delivery_failed');
  assert.equal(failed.body.emailSent, false);
  assert.equal(db.get('SELECT used_at FROM email_verifications WHERE id = ?', [oldRecord.id]).used_at, null);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM email_verifications WHERE member_id = ?', [registration.body.memberId]).n, 1);

  const resent = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'token-retry-member' }
  });
  assert.equal(resent.status, 200);
  const newToken = latestOutboxToken(env, 'token-retry-member@test.local');
  assert.notEqual(newToken, oldToken);
  assert.ok(db.get('SELECT used_at FROM email_verifications WHERE id = ?', [oldRecord.id]).used_at);

  const oldVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: oldToken }
  });
  assert.equal(oldVerification.status, 400);
  const newVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: newToken }
  });
  assert.equal(newVerification.status, 200);
});

test('provider failure removes only the new resend token and preserves the older link', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'provider-failure-member',
      email: 'provider-failure-member@test.local',
      password: 'ProviderFailurePassword123!',
      passwordConfirmation: 'ProviderFailurePassword123!'
    }
  });
  assert.equal(registration.status, 201);
  const oldToken = latestOutboxToken(env, 'provider-failure-member@test.local');
  const oldRecord = db.get('SELECT id, used_at FROM email_verifications WHERE member_id = ?', [registration.body.memberId]);

  const restoreOutbox = failOutboxBeforeWrite(env);
  let failed;
  try {
    failed = await callApi(env, '/api/sandbox/auth/resend-verification', {
      method: 'POST',
      body: { identifier: 'provider-failure-member' }
    });
  } finally {
    restoreOutbox();
  }

  assert.equal(failed.status, 503);
  assert.equal(failed.body.error, 'email_delivery_failed');
  assert.equal(failed.body.emailSent, false);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM email_verifications WHERE member_id = ?', [registration.body.memberId]).n, 1);
  assert.equal(db.get('SELECT used_at FROM email_verifications WHERE id = ?', [oldRecord.id]).used_at, null);

  const oldVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: oldToken }
  });
  assert.equal(oldVerification.status, 200, 'the previously delivered link must remain usable');
});

test('delivered resend token survives invalidation failure and can verify the account', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'invalidation-failure-member',
      email: 'invalidation-failure-member@test.local',
      password: 'InvalidationFailurePassword123!',
      passwordConfirmation: 'InvalidationFailurePassword123!'
    }
  });
  assert.equal(registration.status, 201);
  const oldToken = latestOutboxToken(env, 'invalidation-failure-member@test.local');

  const restoreInvalidation = failOtherVerificationInvalidation(db);
  let resend;
  try {
    resend = await callApi(env, '/api/sandbox/auth/resend-verification', {
      method: 'POST',
      body: { identifier: 'invalidation-failure-member' }
    });
  } finally {
    restoreInvalidation();
  }

  assert.equal(resend.status, 200);
  assert.equal(resend.body.emailSent, true, 'the provider accepted the email');
  assert.equal(resend.body.olderTokensInvalidated, false);
  assert.equal(resend.body.error, undefined, 'invalidation failure must not be reported as delivery failure');
  assert.match(resend.body.message, /Older verification links could not be invalidated/);

  const newToken = latestOutboxToken(env, 'invalidation-failure-member@test.local');
  assert.notEqual(newToken, oldToken);
  const records = db.all('SELECT id, used_at FROM email_verifications WHERE member_id = ?', [registration.body.memberId]);
  assert.equal(records.length, 2, 'both the delivered and older tokens must be preserved');
  assert.ok(records.every((record) => record.used_at === null), 'invalidation failure must leave both tokens unused');

  const newVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: newToken }
  });
  assert.equal(newVerification.status, 200, 'the delivered token must remain usable');
  const member = db.get('SELECT email_verified_at FROM members WHERE id = ?', [registration.body.memberId]);
  assert.ok(member.email_verified_at, 'the delivered token must verify the account');

  const oldVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: oldToken }
  });
  assert.equal(oldVerification.status, 200, 'the older token must also remain usable after invalidation failure');
});

test('D1 resend lease prevents concurrent token invalidation across requests', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'lock-member',
      email: 'lock-member@test.local',
      password: 'LockMemberPassword123!',
      passwordConfirmation: 'LockMemberPassword123!'
    }
  });
  assert.equal(registration.status, 201);
  const oldToken = latestOutboxToken(env, 'lock-member@test.local');

  env.EMAIL_PROVIDER = 'resend';
  env.RESEND_API_KEY = 'test-only-key';
  env.EMAIL_FROM = 'no-reply@example.test';
  const originalFetch = globalThis.fetch;
  let markFetchStarted;
  const fetchStarted = new Promise((resolve) => { markFetchStarted = resolve; });
  let releaseFetch;
  const fetchGate = new Promise((resolve) => { releaseFetch = resolve; });
  let fetchCalls = 0;
  let deliveredToken;
  globalThis.fetch = async (url, options) => {
    fetchCalls += 1;
    const message = JSON.parse(options.body);
    deliveredToken = message.text.match(/token=([A-Za-z0-9_-]+)/)?.[1];
    markFetchStarted();
    await fetchGate;
    return { ok: true, status: 200, json: async () => ({ id: 'resend-lock-message' }) };
  };

  const firstRequest = callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'lock-member' }
  });
  firstRequest.catch(() => {});
  try {
    await fetchStarted;
    const second = await callApi(env, '/api/sandbox/auth/resend-verification', {
      method: 'POST',
      body: { identifier: 'lock-member' }
    });
    assert.equal(second.status, 503);
    assert.equal(second.body.error, 'verification_in_progress');
    assert.equal(fetchCalls, 1, 'the lock holder alone may send email');
    releaseFetch();
    const first = await firstRequest;
    assert.equal(first.status, 200);
  } finally {
    releaseFetch();
    globalThis.fetch = originalFetch;
    await firstRequest.catch(() => {});
  }

  assert.equal(db.get('SELECT COUNT(*) AS n FROM email_verification_locks').n, 0);
  const tokens = db.all('SELECT used_at FROM email_verifications WHERE member_id = ?', [registration.body.memberId]);
  assert.equal(tokens.length, 2);
  assert.equal(tokens.filter((token) => token.used_at === null).length, 1);
  assert.ok(deliveredToken);
  const oldVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: oldToken }
  });
  assert.equal(oldVerification.status, 400);
  const newVerification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: deliveredToken }
  });
  assert.equal(newVerification.status, 200);
});

test('an expired resend lease does not permanently block verification recovery', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'expired-lock-member',
      email: 'expired-lock-member@test.local',
      password: 'ExpiredLockPassword123!',
      passwordConfirmation: 'ExpiredLockPassword123!'
    }
  });
  assert.equal(registration.status, 201);
  db.sqlite.prepare('INSERT INTO email_verification_locks (member_id, locked_at, owner_id) VALUES (?, ?, ?)')
    .run(registration.body.memberId, 0, 'stale-owner');
  const result = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'expired-lock-member' }
  });
  assert.equal(result.status, 200);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM email_verification_locks').n, 0);
});
