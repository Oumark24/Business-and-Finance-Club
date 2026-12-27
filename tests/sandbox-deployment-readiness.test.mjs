import assert from 'node:assert/strict';
import test from 'node:test';

import cloudflareConfig from '../cloudflare.config.ts';
import worker from '../src/sandbox/worker.js';
import { deploymentConfigurationIssues, requiresDeploymentConfiguration } from '../src/sandbox/server/environment.js';
import { assertEmailDeliveryConfigured, requireAppBaseUrl } from '../src/sandbox/server/email.js';
import { syntheticIdentitiesAllowed } from '../src/sandbox/server/identity.js';
import { clearSessionCookie } from '../src/sandbox/server/sessions.js';

const STAGING_ENV_NAMES = [
  'SANDBOX_STAGING_ACCOUNT_ID',
  'SANDBOX_STAGING_DATABASE_ID',
  'SANDBOX_STAGING_DATABASE_NAME',
  'SANDBOX_STAGING_WORKER_NAME',
  'SANDBOX_STAGING_SEASON_ID',
  'SANDBOX_STAGING_APP_BASE_URL',
  'SANDBOX_STAGING_EMAIL_FROM',
  'SANDBOX_STAGING_TURNSTILE_SITE_KEY'
];

test('staging Cloudflare configuration is separate and never enables synthetic identities', (t) => {
  const previous = new Map(STAGING_ENV_NAMES.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, {
    SANDBOX_STAGING_ACCOUNT_ID: 'staging-account',
    SANDBOX_STAGING_DATABASE_ID: 'staging-database',
    SANDBOX_STAGING_DATABASE_NAME: 'staging-db',
    SANDBOX_STAGING_WORKER_NAME: 'staging-worker',
    SANDBOX_STAGING_SEASON_ID: 'staging-season',
    SANDBOX_STAGING_APP_BASE_URL: 'https://staging.example.test',
    SANDBOX_STAGING_EMAIL_FROM: 'staging@example.test',
    SANDBOX_STAGING_TURNSTILE_SITE_KEY: 'staging-site-key'
  });

  const staging = cloudflareConfig({ mode: 'staging' });
  assert.equal(staging.accountId, 'staging-account');
  assert.equal(staging.worker.name, 'staging-worker');
  assert.equal(staging.worker.env.DB.id, 'staging-database');
  assert.equal(staging.worker.env.SANDBOX_SEASON_ID.value, 'staging-season');
  assert.equal(staging.worker.env.ENVIRONMENT.value, 'staging');
  assert.equal(staging.worker.env.SANDBOX_RUNTIME.value, 'staging');
  assert.equal(staging.worker.env.SANDBOX_ALLOW_SYNTHETIC, undefined);
  assert.equal(staging.worker.env.TURNSTILE_REQUIRED.value, 'true');
  assert.equal(staging.worker.env.TURNSTILE_SECRET_KEY.type, 'secret');
  assert.equal(staging.worker.env.RESEND_API_KEY.type, 'secret');
  assert.equal(staging.worker.env.AI_REFLECTION_API_KEY.type, 'secret');
  assert.equal(staging.worker.env.APP_BASE_URL.value, 'https://staging.example.test');

  const development = cloudflareConfig({ mode: 'development' });
  assert.notEqual(development.worker.env.DB.id, staging.worker.env.DB.id);
  assert.equal(development.worker.env.SANDBOX_RUNTIME.value, 'development');
});

test('deployed health configuration reports only safe missing-key names', () => {
  assert.equal(requiresDeploymentConfiguration({ SANDBOX_RUNTIME: 'development' }), false);
  assert.deepEqual(deploymentConfigurationIssues({ SANDBOX_RUNTIME: 'development' }), []);

  const missing = deploymentConfigurationIssues({ ENVIRONMENT: 'production', DB: {} });
  assert.deepEqual(missing, [
    'app_base_url',
    'email_provider',
    'email_from',
    'resend_api_key',
    'turnstile_secret_key',
    'turnstile_site_key'
  ]);
  assert.ok(!JSON.stringify(missing).includes('secret-value'));

  const configured = {
    ENVIRONMENT: 'staging',
    DB: {},
    APP_BASE_URL: 'https://staging.example.test',
    EMAIL_PROVIDER: 'resend',
    EMAIL_FROM: 'staging@example.test',
    RESEND_API_KEY: 'not-a-real-key',
    TURNSTILE_SECRET_KEY: 'not-a-real-secret',
    TURNSTILE_SITE_KEY: 'not-a-real-site-key'
  };
  assert.equal(requiresDeploymentConfiguration(configured), true);
  assert.deepEqual(deploymentConfigurationIssues(configured), []);
  assert.deepEqual(
    deploymentConfigurationIssues({ ...configured, APP_BASE_URL: 'http://insecure.example.test' }),
    ['app_base_url']
  );
});

test('Worker health fails closed for incomplete deployed configuration', async () => {
  const db = {
    async all() {
      return ['journal_entries', 'sessions', 'seasons'].map((name) => ({ name }));
    },
    async get() { return null; },
    async batch() {}
  };
  const request = () => new Request('https://sandbox.example.test/api/sandbox/health');
  const incomplete = await worker.fetch(request(), { DB: db, ENVIRONMENT: 'production' });
  assert.equal(incomplete.status, 503);
  assert.deepEqual(await incomplete.json(), {
    status: 'degraded',
    error: 'environment_not_ready',
    missing: [
      'app_base_url',
      'email_provider',
      'email_from',
      'resend_api_key',
      'turnstile_secret_key',
      'turnstile_site_key'
    ]
  });

  const complete = await worker.fetch(request(), {
    DB: db,
    ENVIRONMENT: 'production',
    APP_BASE_URL: 'https://sandbox.example.test',
    EMAIL_PROVIDER: 'resend',
    EMAIL_FROM: 'no-reply@example.test',
    RESEND_API_KEY: 'not-a-real-key',
    TURNSTILE_SECRET_KEY: 'not-a-real-secret',
    TURNSTILE_SITE_KEY: 'not-a-real-site-key'
  });
  assert.equal(complete.status, 200);
  assert.deepEqual(await complete.json(), { status: 'ok', database: 'connected', ledger: 'available' });
});

test('staging markers override conflicting development-only security settings', () => {
  const env = {
    ENVIRONMENT: 'staging',
    SANDBOX_RUNTIME: 'development',
    SANDBOX_ALLOW_SYNTHETIC: 'true',
    EMAIL_PROVIDER: 'test',
    EMAIL_OUTBOX: [],
    ALLOW_CONSOLE_EMAIL: 'true',
    APP_BASE_URL: 'http://staging.example.test'
  };
  assert.equal(syntheticIdentitiesAllowed(env), false);
  assert.throws(
    () => assertEmailDeliveryConfigured(env),
    (error) => error.message === 'email_not_configured'
  );
  assert.throws(
    () => requireAppBaseUrl(env),
    (error) => error.message === 'email_not_configured'
  );
  const cookie = clearSessionCookie(env, new Request('http://staging.example.test/api/sandbox/auth/logout'));
  assert.match(cookie, /; Secure/);
});
