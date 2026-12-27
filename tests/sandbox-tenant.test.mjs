import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { ensureSchoolTenant } from '../src/sandbox/server/tenant-service.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { findSchoolSeason } from '../src/sandbox/server/school-service.js';
import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';
import {
  callApi,
  latestOutboxToken,
  sessionCookieFrom
} from './sandbox-auth-test-helpers.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const allMigrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();

function envFor(db) {
  return {
    SANDBOX_RUNTIME: 'development',
    ENVIRONMENT: 'test',
    SANDBOX_ALLOW_SYNTHETIC: 'false',
    SANDBOX_SEASON_ID: 'season-1',
    EMAIL_PROVIDER: 'test',
    EMAIL_OUTBOX: [],
    APP_BASE_URL: 'https://sandbox.local',
    PASSWORD_ITERATIONS: '10000',
    DB: db
  };
}

async function registerVerifyLogin(env, suffix) {
  const input = {
    username: `tenant-${suffix}`,
    email: `tenant-${suffix}@test.local`,
    password: 'TenantPassword123!',
    passwordConfirmation: 'TenantPassword123!'
  };
  const registration = await callApi(env, '/api/sandbox/auth/register', { method: 'POST', body: input });
  assert.equal(registration.status, 201, JSON.stringify(registration.body));
  const verification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST', body: { token: latestOutboxToken(env, input.email) }
  });
  assert.equal(verification.status, 200);
  const login = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST', body: { identifier: input.username, password: input.password }
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { memberId: registration.body.memberId, cookie: sessionCookieFrom(login.setCookie) };
}

test('0017 backfills school tenants without changing economy history', (t) => {
  const db = createNodeSqliteDb({ migrations: allMigrations.filter((file) => file < '0017_sandbox_school_tenants.sql') });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at, access_code)
    VALUES ('season-1', 'School A economy', 'active', 1000, '${T0}', '123456');
    INSERT INTO members (id, alias, created_at) VALUES ('member-1', 'Ada', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status)
    VALUES ('membership-1', 'member-1', 'season-1', 'member', 'active');
  `);
  db.sqlite.exec(loadMigration('0017_sandbox_school_tenants.sql'));
  assert.equal(db.get('SELECT school_id FROM seasons WHERE id = ?', ['season-1']).school_id, 'school:season-1');
  assert.equal(db.get('SELECT school_id FROM memberships WHERE id = ?', ['membership-1']).school_id, 'school:season-1');
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-1']).access_code, '123456');
  const before = db.get('SELECT opening_supply FROM seasons WHERE id = ?', ['season-1']).opening_supply;
  db.sqlite.exec(`
    INSERT INTO academic_periods (id, school_id, season_id, name, starts_on, ends_on, created_at)
    VALUES
      ('period-1', 'school:season-1', 'season-1', '2026 Fall', '2026-09-01', '2026-12-19', '${T0}'),
      ('period-2', 'school:season-1', 'season-1', '2027 Spring', '2027-01-01', '2027-06-01', '${T0}');
  `);
  assert.equal(db.get('SELECT opening_supply FROM seasons WHERE id = ?', ['season-1']).opening_supply, before);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM academic_periods WHERE school_id = ?', ['school:season-1']).n, 2);
});

test('real accounts join school tenants and cannot cross school boundaries', async (t) => {
  const db = createNodeSqliteDb({ migrations: allMigrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at, access_code) VALUES
      ('season-1', 'School A economy', 'active', 1000, '${T0}', '123456'),
      ('season-2', 'School B economy', 'active', 2000, '${T0}', '654321'),
      ('season-3', 'School C economy', 'active', 3000, '${T0}', '999999');
  `);
  for (const [seasonId, name, code] of [
    ['season-1', 'School A', '123456'],
    ['season-2', 'School B', '654321'],
    ['season-3', 'School C', '999999']
  ]) {
    await ensureSchoolTenant(db, { seasonId, name, status: 'active', createdAt: T0, accessCode: code });
  }
  const env = envFor(db);
  const { memberId, cookie } = await registerVerifyLogin(env, 'member');
  const joined = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '123456' }
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.school.id, 'school:season-1');
  assert.equal(joined.body.membership.schoolId, 'school:season-1');
  assert.equal(db.get('SELECT school_id FROM memberships WHERE member_id = ? AND season_id = ?', [memberId, 'season-1']).school_id, 'school:season-1');

  const second = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '654321' }
  });
  assert.equal(second.status, 200);
  const selected = await callApi(env, '/api/sandbox/auth/select-school', {
    method: 'POST', cookie, body: { seasonId: 'season-1' }
  });
  assert.equal(selected.status, 200);
  const crossSchool = await callApi(env, `/api/sandbox/finances?owner=${memberId}`, {
    cookie, headers: { 'x-sandbox-school-code': '999999' }
  });
  assert.equal(crossSchool.status, 403);

  await db.batch([{ sql: "UPDATE schools SET status = 'closed' WHERE id = ?", params: ['school:season-2'] }]);
  const closed = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '654321' }
  });
  assert.equal(closed.status, 400);
  assert.equal(closed.body.error, 'invalid_school_code');
});

test('economy initialization provisions a reusable school code', async (t) => {
  const db = createNodeSqliteDb({ migrations: allMigrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({ db, seasonId: 'season-code', openingSupply: 0, accessCode: '123456', nowUtc: T0 });
  const season = await findSchoolSeason(db, '123456');
  assert.equal(season.id, 'season-code');
  assert.equal(season.schoolId, 'school:season-code');
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-code']).access_code, '123456');
  await assert.rejects(
    initializeEconomy({ db, seasonId: 'season-code', openingSupply: 0, accessCode: '654321', nowUtc: T0 }),
    /access_code_conflict/
  );
});
