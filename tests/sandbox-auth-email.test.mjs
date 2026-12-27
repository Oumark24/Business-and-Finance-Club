import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { callApi, createAuthContext, loginAs } from './sandbox-auth-test-helpers.mjs';
import { sendEmail } from '../src/sandbox/server/email.js';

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
  assert.ok(!messages[0].includes('alice'), 'recipient identifiers must not be logged');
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

test('Resend adapter uses the documented request and requires a provider message id', async () => {
  let request;
  const result = await sendEmail({
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'test-resend-secret',
    EMAIL_FROM: 'Club <no-reply@example.test>',
    APP_BASE_URL: 'https://sandbox.example.test',
    EMAIL_FETCH: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ id: 'resend-message-123' }) };
    }
  }, {
    to: 'member@example.test',
    subject: 'Verify your account',
    text: 'Verify: https://sandbox.example.test/sandbox/verify-email?token=test-token'
  });
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.options.headers.authorization, 'Bearer test-resend-secret');
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.to, ['member@example.test']);
  assert.equal(body.from, 'Club <no-reply@example.test>');
  assert.match(body.text, /verify-email\?token=test-token/);
  assert.equal(result.delivery, 'resend');
  assert.equal(result.providerId, 'resend-message-123');
  assert.ok(!JSON.stringify(result).includes('test-resend-secret'));
});

test('Resend failures do not expose credentials or token-bearing response bodies', async () => {
  const base = {
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'test-resend-secret',
    EMAIL_FROM: 'no-reply@example.test',
    APP_BASE_URL: 'https://sandbox.example.test'
  };
  for (const status of [401, 403, 500]) {
    await assert.rejects(
      sendEmail({
        ...base,
        EMAIL_FETCH: async () => ({
          ok: false,
          status,
          json: async () => ({ message: 'token=test-token must not be logged' })
        })
      }, { to: 'member@example.test', subject: 'Verify', text: 'token=test-token' }),
      (error) => {
        assert.match(error.message, new RegExp(`email_delivery_failed:${status}`));
        assert.ok(!error.message.includes('test-token'));
        assert.ok(!error.message.includes('test-resend-secret'));
        return true;
      }
    );
  }
  await assert.rejects(
    sendEmail({
      ...base,
      EMAIL_FETCH: async () => { throw new Error('network secret=test-resend-secret token=test-token'); }
    }, { to: 'member@example.test', subject: 'Verify', text: 'token=test-token' }),
    (error) => {
      assert.equal(error.message, 'email_delivery_failed:network');
      assert.ok(!error.message.includes('test-token'));
      return true;
    }
  );
  await assert.rejects(
    sendEmail({
      ...base,
      EMAIL_FETCH: async () => ({ ok: true, status: 200, json: async () => ({ unexpected: true }) })
    }, { to: 'member@example.test', subject: 'Verify', text: 'token=test-token' }),
    /email_delivery_failed:invalid_response/
  );
});
