import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { syncSeasonNotifications } from '../src/sandbox/server/notification-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 1000,
    paths: { earner: zeroPath }, baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('notice-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('notice-m-grace', '${GRACE}', 'season-1', 'member', 'active'),
      ('notice-m-steward', '${STEWARD}', 'season-1', 'steward', 'active');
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

test('cash-request notifications synchronize once and read state is member-private', async (t) => {
  const { db, call } = await fixture(t);
  const requested = await call('/api/sandbox/finances/cash-requests', ADA, {
    method: 'POST', body: { requestType: 'deposit', amount: 10, idempotencyKey: 'notice-deposit' }
  });
  assert.equal(requested.status, 201);
  const approved = await call(`/api/sandbox/finances/cash-requests/${requested.body.requestId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const firstTick = await runScheduledTick({ db, nowUtc: T0, maxDaysPerTick: 1 });
  assert.equal(firstTick.notificationErrors.length, 0, JSON.stringify(firstTick.notificationErrors));
  const secondTick = await runScheduledTick({ db, nowUtc: T0, maxDaysPerTick: 1 });
  assert.equal(secondTick.notificationErrors.length, 0, JSON.stringify(secondTick.notificationErrors));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM notifications').n, 1);

  const own = await call('/api/sandbox/notifications', ADA);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.unreadCount, 1);
  assert.equal(own.body.notifications[0].type, 'cash_request_approved');
  const other = await call('/api/sandbox/notifications', GRACE);
  assert.deepEqual(other.body.notifications, []);
  const leadership = await call('/api/sandbox/notifications', STEWARD);
  assert.deepEqual(leadership.body.notifications, []);
  const notificationId = own.body.notifications[0].notificationId;
  const denied = await call(`/api/sandbox/notifications/${notificationId}/read`, GRACE, { method: 'POST', body: {} });
  assert.equal(denied.status, 404);
  const read = await call(`/api/sandbox/notifications/${notificationId}/read`, ADA, { method: 'POST', body: {} });
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.ok(read.body.readAt);
  const firstReadAt = read.body.readAt;
  const replay = await call(`/api/sandbox/notifications/${notificationId}/read`, ADA, { method: 'POST', body: {} });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.readAt, firstReadAt);
  const after = await call('/api/sandbox/notifications', ADA);
  assert.equal(after.body.unreadCount, 0);
});

test('completed resident assignments produce persistent attention items without duplicate rows', async (t) => {
  const { db, call } = await fixture(t);
  db.sqlite.exec(`
    INSERT INTO residents (id, season_id, alias, background, population_tier, path, spending_weight, status, created_at)
    VALUES ('resident-notice', 'season-1', 'Persistent Resident', 'Test resident', 'detailed', 'earner', 1, 'active', '${T0}');
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, assignment_index, school_session_days, status, assigned_at, ended_at)
    VALUES ('assignment-notice', 'season-1', 'resident-notice', '${ADA}', 1, 60, 'completed', '${T0}', '${T0}');
  `);
  const first = await syncSeasonNotifications({ db, seasonId: 'season-1' });
  assert.deepEqual(first.errors, []);
  const second = await syncSeasonNotifications({ db, seasonId: 'season-1' });
  assert.deepEqual(second.errors, []);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM notifications WHERE event_key LIKE 'resident-assignment:%'").n, 1);
  const own = await call('/api/sandbox/notifications', ADA);
  assert.equal(own.body.notifications[0].type, 'resident_assignment_completed');
  assert.match(own.body.notifications[0].body, /remains in the shared economy/);
});
