import assert from 'node:assert/strict';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { joinSchool } from '../src/sandbox/server/school-service.js';
import { isSchoolCode, normalizeSchoolCode } from '../src/sandbox/domain/schools.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const MIGRATIONS = [
  '0001_sandbox_core.sql',
  '0005_sandbox_identity.sql',
  '0014_sandbox_schools.sql'
];

function fixture(t) {
  const db = createNodeSqliteDb({ migrations: MIGRATIONS });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at, access_code)
      VALUES
        ('season-1', 'School One', 'active', 0, '2026-01-01T00:00:00.000Z', '111111'),
        ('season-2', 'School Two', 'active', 0, '2026-01-02T00:00:00.000Z', '222222'),
        ('season-3', 'School Three', 'active', 0, '2026-01-03T00:00:00.000Z', '333333'),
        ('season-closed', 'Closed School', 'closed', 0, '2026-01-04T00:00:00.000Z', '444444');
    INSERT INTO members (id, alias, created_at)
      VALUES ('member-1', 'Member One', '2026-01-01T00:00:00.000Z');
    INSERT INTO memberships (id, member_id, season_id, role, status)
      VALUES ('membership-1', 'member-1', 'season-1', 'member', 'active');
  `);
  return db;
}

function apiRequest(path, { schoolCode, member = 'test-member-ada', method = 'GET', body } = {}) {
  const headers = { 'x-sandbox-test-user': member };
  if (schoolCode !== undefined) headers['x-sandbox-school-code'] = schoolCode;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`https://sandbox.local${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
}

test('school codes accept exactly six or seven digits', () => {
  assert.equal(normalizeSchoolCode(' 123456 '), '123456');
  assert.equal(normalizeSchoolCode('1234567'), '1234567');
  for (const value of ['12345', '12345678', '12a456', '', null]) {
    assert.equal(isSchoolCode(value), false, String(value));
  }
});

test('school code migration enforces format and uniqueness', (t) => {
  const db = fixture(t);
  assert.throws(
    () => db.sqlite.exec("UPDATE seasons SET access_code = '12345' WHERE id = 'season-2'"),
    /CHECK/
  );
  assert.throws(
    () => db.sqlite.exec("UPDATE seasons SET access_code = '111111' WHERE id = 'season-2'"),
    /UNIQUE/
  );
});

test('joinSchool creates only an ordinary active membership and is idempotent', async (t) => {
  const db = fixture(t);
  const first = await joinSchool({ db, actor: { id: 'member-1' }, body: { schoolCode: '222222' } });
  assert.equal(first.joined, true);
  assert.equal(first.membership.role, 'member');
  assert.equal(first.membership.status, 'active');

  db.sqlite.exec("UPDATE memberships SET role = 'steward' WHERE member_id = 'member-1' AND season_id = 'season-2'");
  const second = await joinSchool({ db, actor: { id: 'member-1' }, body: { schoolCode: '222222' } });
  assert.equal(second.joined, false);
  assert.equal(second.membership.role, 'steward', 'a repeated join must not change an existing role');
});

test('joinSchool rejects invalid, closed, and suspended memberships', async (t) => {
  const db = fixture(t);
  await assert.rejects(
    joinSchool({ db, actor: { id: 'member-1' }, body: { schoolCode: 'bad' } }),
    (error) => error.code === 'invalid_school_code'
  );
  await assert.rejects(
    joinSchool({ db, actor: { id: 'member-1' }, body: { schoolCode: '444444' } }),
    (error) => error.code === 'invalid_school_code'
  );
  db.sqlite.exec("INSERT INTO memberships (id, member_id, season_id, role, status) VALUES ('suspended-1', 'member-1', 'season-2', 'member', 'suspended')");
  await assert.rejects(
    joinSchool({ db, actor: { id: 'member-1' }, body: { schoolCode: '222222' } }),
    (error) => error.code === 'account_suspended'
  );
});

test('join endpoint authenticates the actor and rejects anonymous requests', async (t) => {
  const db = fixture(t);
  db.sqlite.exec("INSERT INTO members (id, alias, created_at) VALUES ('test-member-ada', 'Ada', '2026-01-01T00:00:00.000Z')");
  const env = { DB: db, SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1' };
  const joined = await handleSandboxApi(
    apiRequest('/api/sandbox/auth/join-school', { method: 'POST', body: { schoolCode: '222222' } }),
    env,
    {}
  );
  assert.equal(joined.status, 200);
  const body = await joined.json();
  assert.equal(body.joined, true);
  assert.equal(body.membership.role, 'member');
  assert.equal(db.get("SELECT role FROM memberships WHERE member_id = 'test-member-ada' AND season_id = 'season-2'").role, 'member');

  const anonymous = await handleSandboxApi(
    new Request('https://sandbox.local/api/sandbox/auth/join-school', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ schoolCode: '222222' })
    }),
    env,
    {}
  );
  assert.equal(anonymous.status, 401);
});

test('school selection changes only the authorized season projection', async (t) => {
  const db = fixture(t);
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at)
      VALUES ('test-member-ada', 'Ada', '2026-01-01T00:00:00.000Z');
    INSERT INTO memberships (id, member_id, season_id, role, status)
      VALUES
        ('ada-1', 'test-member-ada', 'season-1', 'member', 'active'),
        ('ada-2', 'test-member-ada', 'season-2', 'member', 'active');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group)
      VALUES
        ('cash-1', 'season-1', 'member', 'test-member-ada', 'member-cash', 'Cash', 'asset', 'cash'),
        ('cash-2', 'season-2', 'member', 'test-member-ada', 'member-cash', 'Cash', 'asset', 'cash');
    INSERT INTO balance_cache (account_id, debit_total, credit_total)
      VALUES ('cash-1', 100, 0), ('cash-2', 200, 0);
  `);
  const env = { DB: db, SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1' };
  const read = async (schoolCode) => {
    const response = await handleSandboxApi(
      apiRequest('/api/sandbox/finances?owner=test-member-ada', { schoolCode }),
      env,
      {}
    );
    return { status: response.status, body: await response.json() };
  };

  const defaultSchool = await read(undefined);
  assert.equal(defaultSchool.status, 200);
  assert.equal(defaultSchool.body.availableCash, 100);

  const selectedSchool = await read('222222');
  assert.equal(selectedSchool.status, 200);
  assert.equal(selectedSchool.body.availableCash, 200);

  const noMembership = await read('333333');
  assert.equal(noMembership.status, 403);
  const invalid = await read('not-a-code');
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, 'invalid_school_code');
});
