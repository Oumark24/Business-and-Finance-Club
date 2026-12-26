import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 0, nowUtc: T0 });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('mship-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('mship-grace', '${GRACE}', 'season-1', 'member', 'active'),
      ('mship-steward', '${STEWARD}', 'season-1', 'steward', 'active');
  `);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  async function call(path, user, { method = 'GET', body } = {}) {
    const response = await handleSandboxApi(new Request(`https://sandbox.local${path}`, {
      method,
      headers: { 'x-sandbox-test-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, {});
    return { status: response.status, body: await response.json() };
  }
  return { db, call };
}

const input = (key = 'application-1') => ({
  name: 'Tacos', sector: 'food', borough: 'queens', offer: 'Tacos',
  price: 10.5, unitCost: 2.25, operatingCosts: 0, status: 'active', idempotencyKey: key
});

test('business application is inert until leadership approval and approval is idempotent', async (t) => {
  const { db, call } = await fixture(t);
  const submitted = await call('/api/sandbox/ventures', ADA, { method: 'POST', body: input() });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  assert.equal(submitted.body.status, 'pending');
  assert.ok(submitted.body.applicationId);
  assert.equal(submitted.body.ventureId, null);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM ventures').n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_owners').n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, 0);

  const denied = await call(`/api/sandbox/ventures/applications/${submitted.body.applicationId}/review`, ADA, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(denied.status, 403);
  const approved = await call(`/api/sandbox/ventures/applications/${submitted.body.applicationId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve', reviewNote: 'Approved for club' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'approved');
  const ventureId = approved.body.ventureId;
  assert.ok(ventureId);
  assert.equal(db.get('SELECT price FROM ventures WHERE id = ?', [ventureId]).price, 1050);
  assert.equal(db.get('SELECT member_id FROM venture_owners WHERE venture_id = ?', [ventureId]).member_id, ADA);
  assert.equal(db.get('SELECT status FROM venture_applications WHERE id = ?', [submitted.body.applicationId]).status, 'approved');

  const replay = await call('/api/sandbox/ventures', ADA, { method: 'POST', body: input() });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  const reviewReplay = await call(`/api/sandbox/ventures/applications/${submitted.body.applicationId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(reviewReplay.status, 200);
  assert.equal(reviewReplay.body.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM ventures').n, 1);

  const directory = await call('/api/sandbox/ventures', GRACE);
  assert.equal(directory.status, 200);
  assert.equal(directory.body.ventures.length, 1);
  assert.equal(directory.body.moneyScale, 100);
  assert.equal(directory.body.ventures[0].price, 1050);
});

test('business rejection preserves history and one active business limit is enforced', async (t) => {
  const { db, call } = await fixture(t);
  const first = await call('/api/sandbox/ventures', ADA, { method: 'POST', body: input('application-limit') });
  assert.equal(first.status, 201);
  const second = await call('/api/sandbox/ventures', ADA, { method: 'POST', body: input('application-second') });
  assert.equal(second.status, 409);
  assert.equal(second.body.error, 'business_limit_reached');
  const rejected = await call(`/api/sandbox/ventures/applications/${first.body.applicationId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'reject', reviewNote: 'Needs revision' }
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.status, 'rejected');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM ventures').n, 0);
  const applications = await call('/api/sandbox/ventures/applications', STEWARD);
  assert.equal(applications.body.applications.length, 1);
  assert.equal(applications.body.applications[0].reviewNote, 'Needs revision');

  const grace = await call('/api/sandbox/ventures', GRACE, { method: 'POST', body: input('grace-application') });
  assert.equal(grace.status, 201);
  const graceApproved = await call(`/api/sandbox/ventures/applications/${grace.body.applicationId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(graceApproved.status, 200);
  const graceSecond = await call('/api/sandbox/ventures', GRACE, { method: 'POST', body: input('grace-second') });
  assert.equal(graceSecond.status, 409);
  assert.equal(graceSecond.body.error, 'business_limit_reached');
});
