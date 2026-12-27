import assert from 'node:assert/strict';
import test from 'node:test';

import worker from '../src/sandbox/worker.js';
import cloudflareConfig from '../cloudflare.config.ts';
import {
  assertEmailDeliveryConfigured,
  EmailNotConfiguredError,
  requireAppBaseUrl
} from '../src/sandbox/server/email.js';
import { isProductionRuntime } from '../src/sandbox/server/identity.js';
import { callApi, createAuthContext } from './sandbox-auth-test-helpers.mjs';

const REGISTRATION = {
  username: 'correction-member',
  email: 'correction-member@test.local',
  password: 'CorrectionPassword123!',
  passwordConfirmation: 'CorrectionPassword123!'
};

async function developmentAuthContext(t) {
  const context = await createAuthContext(t);
  context.env.SANDBOX_RUNTIME = 'test';
  context.env.ENVIRONMENT = 'development';
  return context;
}

test('either production marker disables test/console email and HTTP link bases', () => {
  for (const marker of [{ ENVIRONMENT: 'production' }, { SANDBOX_RUNTIME: 'production' }]) {
    const env = {
      ...marker,
      EMAIL_PROVIDER: 'test',
      EMAIL_OUTBOX: [],
      APP_BASE_URL: 'https://sandbox.example.test'
    };
    assert.equal(isProductionRuntime(env), true);
    assert.throws(() => assertEmailDeliveryConfigured(env), EmailNotConfiguredError);
    assert.throws(
      () => assertEmailDeliveryConfigured({ ...env, EMAIL_PROVIDER: 'console', ALLOW_CONSOLE_EMAIL: 'true' }),
      EmailNotConfiguredError
    );
    assert.throws(
      () => requireAppBaseUrl({ ...env, APP_BASE_URL: 'http://sandbox.example.test' }),
      EmailNotConfiguredError
    );
  }
});

test('production registration fails closed when Turnstile is not configured', async (t) => {
  const { db, env } = await createAuthContext(t);
  env.SANDBOX_RUNTIME = 'production';
  env.ENVIRONMENT = 'production';
  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: REGISTRATION
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'turnstile_not_configured');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM members WHERE username = ?', [REGISTRATION.username]).n, 0);
});

test('Turnstile verification is required when explicitly enabled and retains rate limiting', async (t) => {
  const { db, env } = await developmentAuthContext(t);
  env.TURNSTILE_REQUIRED = 'true';
  env.TURNSTILE_SECRET_KEY = 'test-secret';
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ success: true }) };
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '203.0.113.80' },
    body: { ...REGISTRATION, turnstileToken: 'valid-test-token' }
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(calls[0].options.body.get('secret'), 'test-secret');
  assert.equal(calls[0].options.body.get('response'), 'valid-test-token');
  assert.equal(calls[0].options.body.get('remoteip'), '203.0.113.80');
  assert.ok(db.get("SELECT bucket FROM auth_rate_limits WHERE bucket LIKE 'registration:ip:%'"));
});

test('an invalid Turnstile response cannot create an account', async (t) => {
  const { db, env } = await developmentAuthContext(t);
  env.TURNSTILE_REQUIRED = 'true';
  env.TURNSTILE_SECRET_KEY = 'test-secret';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: false }) });
  t.after(() => { globalThis.fetch = originalFetch; });

  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: { ...REGISTRATION, turnstileToken: 'invalid-test-token' }
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'turnstile_failed');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM members WHERE username = ?', [REGISTRATION.username]).n, 0);
});

test('registration idempotency accepts the same canonical body and conflicts on a different body', async (t) => {
  const { db, env } = await developmentAuthContext(t);
  const headers = { 'idempotency-key': 'canonical-registration-key' };
  const first = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', headers, body: REGISTRATION
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const replay = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers,
    body: { ...REGISTRATION, role: 'admin', turnstileToken: 'a-new-challenge-token' }
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.equal(replay.body.duplicate, true);

  const different = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers,
    body: { ...REGISTRATION, email: 'different-member@test.local' }
  });
  assert.equal(different.status, 409);
  assert.equal(different.body.error, 'idempotency_conflict');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM members').n, 4, 'only the original registration may add a member');
});

test('canonical registration evidence remains valid after a later password change', async (t) => {
  const { db, env } = await developmentAuthContext(t);
  db.sqlite.exec(`
    ALTER TABLE registration_keys ADD COLUMN canonical_payload_json TEXT;
    ALTER TABLE registration_keys ADD COLUMN payload_hash TEXT;
  `);
  const headers = { 'idempotency-key': 'canonical-evidence-key' };
  const first = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', headers, body: REGISTRATION
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const stored = db.get('SELECT * FROM registration_keys WHERE idempotency_key = ?', ['canonical-evidence-key']);
  assert.ok(stored.canonical_payload_json);
  assert.ok(stored.payload_hash);
  assert.ok(!stored.canonical_payload_json.includes(REGISTRATION.password));

  db.sqlite.prepare('UPDATE members SET password_hash = ? WHERE id = ?')
    .run('current-password-hash-has-changed', first.body.memberId);
  const replay = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', headers, body: REGISTRATION
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  const different = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers,
    body: { ...REGISTRATION, password: 'DifferentPassword123!', passwordConfirmation: 'DifferentPassword123!' }
  });
  assert.equal(different.status, 409);
  assert.equal(different.body.error, 'idempotency_conflict');
});

test('hash-only registration evidence also survives a later password change', async (t) => {
  const { db, env } = await developmentAuthContext(t);
  db.sqlite.exec('ALTER TABLE registration_keys ADD COLUMN payload_hash TEXT;');
  const headers = { 'idempotency-key': 'hash-only-registration-key' };
  const first = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', headers, body: REGISTRATION
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const stored = db.get('SELECT * FROM registration_keys WHERE idempotency_key = ?', ['hash-only-registration-key']);
  assert.ok(stored.payload_hash);
  assert.equal(stored.canonical_payload_json, undefined);
  assert.ok(!stored.payload_hash.includes(REGISTRATION.password));

  db.sqlite.prepare('UPDATE members SET password_hash = ? WHERE id = ?')
    .run('current-password-hash-has-changed', first.body.memberId);
  const replay = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', headers, body: REGISTRATION
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  const different = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers,
    body: { ...REGISTRATION, password: 'DifferentPassword123!', passwordConfirmation: 'DifferentPassword123!' }
  });
  assert.equal(different.status, 409);
  assert.equal(different.body.error, 'idempotency_conflict');
});

test('Cloudflare development and production configurations remain separate and safe', (t) => {
  const names = [
    'SANDBOX_PRODUCTION_ACCOUNT_ID',
    'SANDBOX_PRODUCTION_DATABASE_ID',
    'SANDBOX_PRODUCTION_DATABASE_NAME',
    'APP_BASE_URL',
    'EMAIL_FROM',
    'TURNSTILE_SITE_KEY'
  ];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.SANDBOX_PRODUCTION_ACCOUNT_ID = 'production-account';
  process.env.SANDBOX_PRODUCTION_DATABASE_ID = 'production-database';
  process.env.SANDBOX_PRODUCTION_DATABASE_NAME = 'production-db';
  process.env.APP_BASE_URL = 'https://sandbox.example.test';
  process.env.EMAIL_FROM = 'no-reply@example.test';
  process.env.TURNSTILE_SITE_KEY = 'public-site-key';

  const development = cloudflareConfig({ mode: 'development' });
  const production = cloudflareConfig({ mode: 'production' });
  assert.equal(development.worker.env.SANDBOX_RUNTIME.value, 'development');
  assert.equal(development.worker.env.SANDBOX_ALLOW_SYNTHETIC.value, 'true');
  assert.equal(production.worker.env.ENVIRONMENT.value, 'production');
  assert.equal(production.worker.env.SANDBOX_RUNTIME.value, 'production');
  assert.equal(production.worker.env.DB.id, 'production-database');
  assert.equal(production.worker.env.SANDBOX_ALLOW_SYNTHETIC, undefined);
  assert.equal(production.worker.env.TURNSTILE_REQUIRED.value, 'true');
  assert.equal(production.worker.env.TURNSTILE_SECRET_KEY.type, 'secret');
  assert.equal(production.worker.env.RESEND_API_KEY.type, 'secret');
});

test('scheduled work is registered with waitUntil and missing DB remains an error', async () => {
  const db = {
    async get() { return null; },
    async all() { return []; },
    async batch() {}
  };
  const pending = [];
  const result = await worker.scheduled({}, { DB: db }, { waitUntil(promise) { pending.push(promise); } });
  assert.equal(pending.length, 1);
  assert.equal(result.reason, 'no_active_season');
  await pending[0];

  await assert.rejects(
    worker.scheduled({}, {}, { waitUntil() {} }),
    (error) => error.code === 'database_unavailable'
  );
});

test('scheduled failures are logged and remain observable through waitUntil', async (t) => {
  const failure = new Error('simulated scheduled database failure');
  const db = {
    async get() { throw failure; },
    async all() { return []; },
    async batch() {}
  };
  const pending = [];
  const messages = [];
  const originalError = console.error;
  console.error = (...args) => messages.push(args);
  t.after(() => { console.error = originalError; });

  const result = worker.scheduled({}, { DB: db }, { waitUntil(promise) { pending.push(promise); } });
  await assert.rejects(result, /simulated scheduled database failure/);
  await assert.rejects(pending[0], /simulated scheduled database failure/);
  assert.ok(messages.some((args) => String(args[0]).includes('[sandbox-scheduled]')));
  assert.ok(
    !messages.flat().some((value) => String(value).includes('simulated scheduled database failure')),
    'raw error messages and SQL parameters must not be copied into application logs'
  );
});
