import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { findSchoolSeason, rotateSchoolCode } from '../src/sandbox/server/school-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const STEWARD = 'test-steward-line';
const MEMBER = 'test-member-ada';

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  for (const [seasonId, accessCode] of [['season-1', '123456'], ['season-2', '654321']]) {
    await initializeEconomy({
      db, seasonId, name: `School ${seasonId}`, openingSupply: 1000,
      accessCode, nowUtc: T0
    });
  }
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${STEWARD}', 'Steward One', '${T0}'),
      ('${MEMBER}', 'Member One', '${T0}'),
      ('other-steward', 'Steward Two', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, school_id, role, status) VALUES
      ('ms-steward', '${STEWARD}', 'season-1', 'school:season-1', 'steward', 'active'),
      ('ms-member', '${MEMBER}', 'season-1', 'school:season-1', 'member', 'active'),
      ('ms-steward-two', 'other-steward', 'season-2', 'school:season-2', 'steward', 'active');
  `);
  return db;
}

async function rejectsCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

test('leadership rotates a unique code without exposing it in the audit event', async (t) => {
  const db = await fixture(t);
  const result = await rotateSchoolCode({ db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1' });
  assert.match(result.schoolCode, /^\d{6}$/);
  assert.notEqual(result.schoolCode, '123456');
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-1']).access_code, result.schoolCode);
  assert.equal(db.get('SELECT access_code FROM seasons WHERE id = ?', ['season-1']).access_code, result.schoolCode);
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-2']).access_code, '654321');
  await rejectsCode(findSchoolSeason(db, '123456'), 'invalid_school_code');
  assert.equal((await findSchoolSeason(db, result.schoolCode)).id, 'season-1');
  const audit = db.get("SELECT * FROM steward_actions WHERE action = 'school_code_rotated'");
  assert.ok(audit);
  assert.equal(audit.detail_json.includes(result.schoolCode), false);
});

test('rotation rejects ordinary members and cross-school leadership attempts', async (t) => {
  const db = await fixture(t);
  await rejectsCode(rotateSchoolCode({ db, actor: { id: MEMBER, seasonId: 'season-1' }, seasonId: 'season-1' }), 'forbidden');
  await rejectsCode(rotateSchoolCode({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1', schoolId: 'school:season-2'
  }), 'forbidden');
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-1']).access_code, '123456');
  assert.equal(db.get('SELECT access_code FROM schools WHERE id = ?', ['school:season-2']).access_code, '654321');
});

test('rotation API requires leadership and returns the new code only to authorized callers', async (t) => {
  const db = await fixture(t);
  const env = { DB: db, SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1' };
  const call = async (user) => {
    const response = await handleSandboxApi(new Request('https://sandbox.local/api/sandbox/steward/schools/rotate-code', {
      method: 'POST',
      headers: { 'x-sandbox-test-user': user, 'content-type': 'application/json' },
      body: JSON.stringify({ schoolId: 'school:season-1' })
    }), env, {});
    return { status: response.status, body: await response.json() };
  };
  const denied = await call(MEMBER);
  assert.equal(denied.status, 403);
  const rotated = await call(STEWARD);
  assert.equal(rotated.status, 201, JSON.stringify(rotated.body));
  assert.match(rotated.body.schoolCode, /^\d{6}$/);
  assert.equal(rotated.body.moneyScale, 100);
});
