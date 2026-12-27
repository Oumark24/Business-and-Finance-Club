import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { importSchoolCalendar } from '../src/sandbox/server/calendar-service.js';
import { assignResident, processResidentAssignments } from '../src/sandbox/server/resident-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 10000,
    paths: { earner: zeroPath }, baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status, school_id) VALUES
      ('calendar-m-ada', '${ADA}', 'season-1', 'member', 'active', 'school:season-1'),
      ('calendar-m-steward', '${STEWARD}', 'season-1', 'steward', 'active', 'school:season-1');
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

const winterDays = [
  { date: '2026-12-20', isSession: false, label: 'Weekend' },
  { date: '2026-12-21', isSession: true, label: 'School session' },
  { date: '2026-12-22', isSession: false, label: 'Winter break' },
  { date: '2026-12-23', isSession: true, label: 'School session' }
];

const apiDays = [
  { date: '2099-01-01', isSession: false, label: 'Weekend' },
  { date: '2099-01-02', isSession: true, label: 'School session' },
  { date: '2099-01-03', isSession: false, label: 'Winter break' },
  { date: '2099-01-04', isSession: true, label: 'School session' }
];

// A complete authoritative fixture for the transition scenario. It includes
// real session days after the imported winter break; no planner rows are needed.
const transitionDays = [];
for (let timestamp = Date.parse('2026-12-19T00:00:00.000Z');
  timestamp <= Date.parse('2027-06-30T00:00:00.000Z'); timestamp += 86400000) {
  const date = new Date(timestamp).toISOString().slice(0, 10);
  const imported = winterDays.find((day) => day.date === date);
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const isSession = date === '2026-12-22' ? false : (imported ? imported.isSession : weekday !== 0 && weekday !== 6);
  transitionDays.push({
    date,
    isSession,
    label: imported?.label ?? (isSession ? 'School session' : 'Weekend or closure')
  });
}

function importBody(overrides = {}) {
  return {
    source: 'NYC public schools winter calendar — test fixture',
    days: apiDays,
    idempotencyKey: 'calendar-import-1',
    ...overrides
  };
}

test('calendar import is leadership-only, validated, replay-safe, and drives session transitions', async (t) => {
  const { db, call } = await fixture(t);
  const forbidden = await call('/api/sandbox/calendar', ADA, { method: 'POST', body: importBody() });
  assert.equal(forbidden.status, 403, JSON.stringify(forbidden.body));

  const noncontiguous = await call('/api/sandbox/calendar', STEWARD, {
    method: 'POST', body: importBody({ days: [winterDays[0], winterDays[2]], idempotencyKey: 'calendar-bad-range' })
  });
  assert.equal(noncontiguous.status, 400, JSON.stringify(noncontiguous.body));
  assert.equal(noncontiguous.body.error, 'validation_failed');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM school_calendar_imports').n, 0);

  const imported = await call('/api/sandbox/calendar', STEWARD, { method: 'POST', body: importBody() });
  assert.equal(imported.status, 201, JSON.stringify(imported.body));
  assert.equal(imported.body.rowCount, 4);
  assert.deepEqual(
    db.all('SELECT date, is_session FROM school_calendar_days WHERE season_id = ? ORDER BY date', ['season-1']).map((row) => [row.date, row.is_session]),
    apiDays.map((day) => [day.date, day.isSession ? 1 : 0])
  );
  const replay = await call('/api/sandbox/calendar', STEWARD, { method: 'POST', body: importBody() });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.equal(replay.body.duplicate, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM school_calendar_imports').n, 1);
  const conflict = await call('/api/sandbox/calendar', STEWARD, {
    method: 'POST', body: importBody({ days: apiDays.map((day) => day.date === '2099-01-03' ? { ...day, label: 'Changed' } : day) })
  });
  assert.equal(conflict.status, 409, JSON.stringify(conflict.body));
  assert.equal(conflict.body.error, 'idempotency_conflict');

  const past = await call('/api/sandbox/calendar', STEWARD, {
    method: 'POST', body: importBody({ days: [{ date: '2026-12-19', isSession: true, label: 'Past' }], idempotencyKey: 'calendar-past' })
  });
  assert.equal(past.status, 400, JSON.stringify(past.body));
  assert.equal(past.body.error, 'calendar_dates_must_be_future');
  const memberRead = await call('/api/sandbox/calendar', ADA);
  assert.equal(memberRead.status, 403, JSON.stringify(memberRead.body));
  const leadershipRead = await call('/api/sandbox/calendar', STEWARD);
  assert.equal(leadershipRead.status, 200, JSON.stringify(leadershipRead.body));
  assert.equal(leadershipRead.body.imports.length, 1);

  // Use an explicit fixture timestamp for the transition scenario; API writes
  // correctly use the real current time and therefore cannot use these past
  // fixture dates for a new import.
  await importSchoolCalendar({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1',
    input: { source: 'NYC public schools winter calendar — transition fixture', academicYear: '2026-27', allowHistorical: true, days: transitionDays },
    idempotencyKey: 'calendar-transition-import', occurredAt: T0
  });

  // Assign after import. The complete imported calendar preserves the break
  // and supplies actual session days without manufacturing planning rows.
  const assignment = await assignResident({ db, actor: { id: ADA, seasonId: 'season-1' }, seasonId: 'season-1', occurredAt: T0 });
  assert.equal(db.get("SELECT is_session FROM school_calendar_days WHERE season_id = ? AND date = '2026-12-22'", ['season-1']).is_session, 0);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = ? AND is_session = 1 AND date < '2099-01-01'", ['season-1']).n, transitionDays.filter((day) => day.isSession).length);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = ? AND label = 'NYC school-session planning baseline'", ['season-1']).n, 0);
  assert.equal(db.get("SELECT MAX(date) AS date FROM school_calendar_days WHERE season_id = ? AND academic_period_id IS NOT NULL", ['season-1']).date, '2027-06-30');
  db.sqlite.prepare('UPDATE resident_assignments SET school_session_days = 1 WHERE id = ?').run(assignment.assignmentId);

  const beforeBreakEnds = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2026-12-22T12:00:00.000Z' });
  assert.equal(beforeBreakEnds.transitioned, 0, JSON.stringify(beforeBreakEnds));
  assert.equal(db.get('SELECT status FROM resident_assignments WHERE id = ?', [assignment.assignmentId]).status, 'active');
  const afterBreakEnds = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2026-12-23T12:00:00.000Z' });
  assert.equal(afterBreakEnds.transitioned, 1, JSON.stringify(afterBreakEnds));
  assert.deepEqual(afterBreakEnds.errors, []);
  assert.equal(db.get('SELECT status FROM resident_assignments WHERE id = ?', [assignment.assignmentId]).status, 'completed');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = ? AND id = ?", ['season-1', assignment.resident.residentId]).n, 1);
});
