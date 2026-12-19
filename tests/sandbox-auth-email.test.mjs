import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { callApi, createAuthContext, loginAs } from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };

test('recovery fails before issuing a token when APP_BASE_URL is missing or unsafe', async (t) => {
  const { db, env } = await createAuthContext(t);
  delete env.APP_BASE_URL;
  const missing = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  assert.equal(missing.status, 503);
  assert.equal(missing.body.error, 'email_not_configured');
  assert.equal(env.EMAIL_OUTBOX.length, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM password_resets').n, 0);

  env.APP_BASE_URL = 'https://user:password@example.test';
  const unsafe = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  assert.equal(unsafe.status, 503);
  assert.equal(env.EMAIL_OUTBOX.length, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM password_resets').n, 0);
});

test('registration still succeeds without sending a nonfunctional verification email', async (t) => {
  const { env } = await createAuthContext(t);
  delete env.APP_BASE_URL;
  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'no-base-member',
      email: 'no-base-member@test.local',
      password: 'NoBaseMemberPassword123!',
      passwordConfirmation: 'NoBaseMemberPassword123!'
    }
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.emailSent, false);
  assert.equal(result.body.emailError, 'email_not_configured');
  assert.equal(env.EMAIL_OUTBOX.length, 0);
});

test('admin recovery also fails closed before creating a reset credential', async (t) => {
  const { db, env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', 'AdminPassword123!');
  delete env.APP_BASE_URL;
  const result = await callApi(env, '/api/sandbox/admin/members/member-alice/password-reset', {
    method: 'POST',
    cookie: adminCookie
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'email_not_configured');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM password_resets').n, 0);
  assert.equal(env.EMAIL_OUTBOX.length, 0);
});

test('console email delivery never logs token-bearing message bodies', async (t) => {
  const { env } = await createAuthContext(t);
  env.EMAIL_PROVIDER = 'console';
  env.ALLOW_CONSOLE_EMAIL = 'true';
  const messages = [];
  const originalInfo = console.info;
  console.info = (message) => messages.push(String(message));
  try {
    const result = await callApi(env, '/api/sandbox/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'alice' }
    });
    assert.equal(result.status, 200);
  } finally {
    console.info = originalInfo;
  }
  assert.equal(messages.length, 1);
  assert.ok(!messages[0].includes('reset-password?token='));
  assert.ok(!messages[0].includes('Choose a new password'));
  assert.ok(!messages[0].includes('Reset your password:'));
});

test('the sandbox HTML entry suppresses referrers for token-bearing pages', () => {
  const html = readFileSync(new URL('../sandbox/index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="referrer" content="no-referrer"\s*\/>/);
});

test('unconfigured recovery does not enumerate known versus unknown accounts', async (t) => {
  const { env } = await createAuthContext(t);
  delete env.EMAIL_PROVIDER;
  const known = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  const unknown = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'unknown-account' }
  });
  assert.equal(known.status, 503);
  assert.equal(unknown.status, 503);
  assert.deepEqual(known.body, unknown.body);
});

test('real email providers require HTTPS even when ENVIRONMENT is unset', async (t) => {
  const { db, env } = await createAuthContext(t);
  env.EMAIL_PROVIDER = 'resend';
  env.RESEND_API_KEY = 'test-only-key';
  env.EMAIL_FROM = 'no-reply@example.test';
  env.APP_BASE_URL = 'http://insecure.example.test';
  const result = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'email_not_configured');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM password_resets').n, 0);
});
