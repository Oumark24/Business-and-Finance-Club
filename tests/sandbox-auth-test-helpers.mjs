// Shared helpers for authentication/account-management integration tests.
// These tests exercise the REAL session-cookie auth path with synthetic
// identities explicitly disabled and the `test` email provider outbox. The
// environment is non-production so the test provider is allowed; dedicated
// production-runtime tests cover the fail-closed provider/Turnstile rules.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { hashPassword } from '../src/sandbox/server/passwords.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

export const MIGRATIONS = [
  '0001_sandbox_core.sql',
  '0002_sandbox_economy.sql',
  '0003_sandbox_ventures.sql',
  '0004_sandbox_research_stewardship.sql',
  '0005_sandbox_identity.sql',
  '0006_sandbox_auth_redemption.sql',
  '0007_sandbox_verification_lock.sql',
  '0013_sandbox_ownership_consent.sql',
  '0018_sandbox_venture_applications.sql'
];

export const SEED_NOW = '2026-12-19T00:00:00.000Z';

export async function createAuthContext(t, { full = false } = {}) {
  const migrations = full
    ? readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort()
    : MIGRATIONS;
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  const env = {
    // Development without synthetic opt-in disables header identities while
    // retaining the real session-cookie path and the test email outbox.
    SANDBOX_RUNTIME: 'development',
    ENVIRONMENT: 'test',
    SANDBOX_ALLOW_SYNTHETIC: 'false',
    SANDBOX_SEASON_ID: 'season-1',
    EMAIL_PROVIDER: 'test',
    EMAIL_OUTBOX: [],
    APP_BASE_URL: 'https://sandbox.local',
    // Fast PBKDF2 for tests; production default is 100000 (see passwords.js).
    PASSWORD_ITERATIONS: '10000',
    DB: db
  };

  if (full) {
    await initializeEconomy({
      db,
      seasonId: 'season-1',
      name: 'Test Season',
      openingSupply: 10000,
      accessCode: '123456',
      baselineDemandEnabled: false,
      nowUtc: SEED_NOW
    });
  } else {
    db.sqlite.exec(`
      INSERT INTO seasons (id, name, status, opening_supply, created_at)
        VALUES ('season-1', 'Test Season', 'active', 1000, '${SEED_NOW}');
    `);
  }

  const iterations = { PASSWORD_ITERATIONS: '10000' };
  const adminHash = await hashPassword('AdminPassword123!', iterations);
  const aliceHash = await hashPassword('AlicePassword123!', iterations);
  const bobHash = await hashPassword('BobPassword12345!', iterations);

  const insertMember = db.sqlite.prepare(`
    INSERT INTO members (id, alias, username, email, password_hash, email_verified_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertMember.run('member-admin', 'Admin Alias', 'admin', 'admin@test.local', adminHash, SEED_NOW, SEED_NOW);
  insertMember.run('member-alice', 'Alice Alias', 'alice', 'alice@test.local', aliceHash, SEED_NOW, SEED_NOW);
  insertMember.run('member-bob', 'Bob Alias', 'bob', 'bob@test.local', bobHash, SEED_NOW, SEED_NOW);

  const insertMembership = db.sqlite.prepare(`
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, 'season-1', ?, 'active')
  `);
  insertMembership.run('mship-admin', 'member-admin', 'admin');
  insertMembership.run('mship-alice', 'member-alice', 'member');
  insertMembership.run('mship-bob', 'member-bob', 'member');
  if (full) {
    db.sqlite.exec("UPDATE memberships SET school_id = 'school:season-1' WHERE season_id = 'season-1'");
  }

  return { db, env };
}

export function apiRequest(path, { method = 'GET', headers = {}, body, cookie } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) {
    finalHeaders.cookie = cookie;
    // Browser same-origin mutations send Origin. Keep an explicitly supplied
    // malicious origin intact so the CSRF tests can exercise rejection.
    if (!finalHeaders.origin) finalHeaders.origin = 'https://sandbox.local';
  }
  if (body !== undefined) finalHeaders['content-type'] = 'application/json';
  return new Request(`https://sandbox.local${path}`, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
}

export async function callApi(env, path, options = {}) {
  const response = await handleSandboxApi(apiRequest(path, options), env, {});
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { response, status: response.status, body, setCookie: response.headers.get('set-cookie') };
}

export function sessionCookieFrom(setCookie) {
  assert.ok(setCookie, 'expected a Set-Cookie header');
  return setCookie.split(';')[0];
}

export async function loginAs(env, identifier, password) {
  const result = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier, password }
  });
  assert.equal(result.status, 200, `login failed for ${identifier}: ${JSON.stringify(result.body)}`);
  return sessionCookieFrom(result.setCookie);
}

// Extracts a single-use token from the most recent outbox email for `to`.
export function latestOutboxToken(env, to, kind = 'verify-email') {
  const messages = env.EMAIL_OUTBOX.filter((message) => message.to === to);
  assert.ok(messages.length > 0, `expected an outbox email for ${to}`);
  const message = messages[messages.length - 1];
  const match = message.text.match(new RegExp(`${kind}\\?token=([A-Za-z0-9_-]+)`));
  assert.ok(match, `expected a ${kind} link in email: ${message.text}`);
  return match[1];
}

export function lastOutboxMessage(env, to) {
  const messages = env.EMAIL_OUTBOX.filter((message) => message.to === to);
  assert.ok(messages.length > 0, `expected an outbox email for ${to}`);
  return messages[messages.length - 1];
}
