import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { importSchoolCalendar } from '../src/sandbox/server/calendar-service.js';
import { assignResident, getResidentAssignment, processResidentAssignments } from '../src/sandbox/server/resident-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const dataset = JSON.parse(readFileSync(new URL('../data/nycps-2026-27-calendar.json', import.meta.url), 'utf8'));
const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const STEWARD = 'test-steward-line';

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 100000,
    paths: { earner: { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 } },
    baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status, school_id) VALUES
      ('nyc-ada', '${ADA}', 'season-1', 'member', 'active', 'school:season-1'),
      ('nyc-steward', '${STEWARD}', 'season-1', 'steward', 'active', 'school:season-1');
  `);
  return db;
}

test('official NYCPS 2026-27 dataset imports with provenance, replay protection, and exam-aware assignments', async (t) => {
  const db = await fixture(t);
  const input = {
    source: dataset.source,
    sourceUrl: dataset.sourceUrl,
    retrievedOn: dataset.retrievedOn,
    academicYear: dataset.academicYear,
    timeZone: dataset.timeZone,
    allowHistorical: true,
    days: dataset.days
  };
  const imported = await importSchoolCalendar({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1', input,
    idempotencyKey: 'nycps-2026-27-official', occurredAt: '2026-12-26T12:00:00.000Z'
  });
  assert.equal(imported.rowCount, 292);
  assert.equal(imported.academicYear, '2026-27');
  assert.equal(imported.timeZone, 'America/New_York');
  assert.equal(imported.source, dataset.source);
  assert.equal(imported.sourceUrl, dataset.sourceUrl);
  assert.equal(imported.retrievedOn, dataset.retrievedOn);
  const period = await db.get("SELECT * FROM academic_periods WHERE season_id = 'season-1' AND name = '2026-27'");
  assert.ok(period);
  assert.equal(period.starts_on, '2026-09-10');
  assert.equal(period.ends_on, '2027-06-28');
  assert.equal(imported.academicPeriodId, period.id);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND academic_period_id = ?", [period.id]).n, 292);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1'").n, 292);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND is_session = 1").n, 177);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND is_exam = 1").n, 13);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2026-12-24'").is_session, 0);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-04-22'").is_session, 0);
  assert.equal(await db.get("SELECT is_exam FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-01-26'").is_exam, 1);
  assert.equal(await db.get("SELECT is_exam FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-06-15'").is_exam, 1);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-02-01'").is_session, 0);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-06-08'").is_session, 1);

  const replay = await importSchoolCalendar({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1', input,
    idempotencyKey: 'nycps-2026-27-official', occurredAt: '2026-12-26T12:00:00.000Z'
  });
  assert.equal(replay.duplicate, true);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM school_calendar_imports').n, 1);

  const assignment = await assignResident({
    db, actor: { id: ADA, seasonId: 'season-1' }, seasonId: 'season-1', occurredAt: '2027-01-25T12:00:00.000Z'
  });
  db.sqlite.prepare('UPDATE resident_assignments SET school_session_days = 0 WHERE id = ?').run(assignment.assignmentId);
  const examDay = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-26T12:00:00.000Z' });
  assert.equal(examDay.transitioned, 0, JSON.stringify(examDay));
  assert.equal(await db.get('SELECT status FROM resident_assignments WHERE id = ?', [assignment.assignmentId]).status, 'active');
  const professionalDevelopmentDay = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-02-01T12:00:00.000Z' });
  assert.equal(professionalDevelopmentDay.transitioned, 0, JSON.stringify(professionalDevelopmentDay));
  const afterExams = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-02-02T12:00:00.000Z' });
  assert.equal(afterExams.transitioned, 1, JSON.stringify(afterExams));
  assert.equal(await db.get('SELECT status FROM resident_assignments WHERE id = ?', [assignment.assignmentId]).status, 'completed');
});

test('NYC calendar CLI validates the checked-in dataset without credentials', () => {
  const script = fileURLToPath(new URL('../scripts/import-nyc-calendar.mjs', import.meta.url));
  const datasetPath = fileURLToPath(new URL('../data/nycps-2026-27-calendar.json', import.meta.url));
  const output = execFileSync(process.execPath, [script, '--validate-only', '--dataset', datasetPath], { encoding: 'utf8' });
  const summary = JSON.parse(output);
  assert.equal(summary.academicYear, '2026-27');
  assert.equal(summary.rowCount, 292);
  assert.equal(summary.sessionDays, 177);
  assert.equal(summary.examDays, 13);
  assert.equal(summary.timeZone, 'America/New_York');
});

function officialInput() {
  return {
    source: dataset.source,
    sourceUrl: dataset.sourceUrl,
    retrievedOn: dataset.retrievedOn,
    academicYear: dataset.academicYear,
    timeZone: dataset.timeZone,
    allowHistorical: true,
    days: dataset.days
  };
}

async function importOfficial(db, key) {
  return importSchoolCalendar({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1',
    input: officialInput(), idempotencyKey: key, occurredAt: '2026-12-26T12:00:00.000Z'
  });
}

test('official 177-session year rotates 60/60/57 across January 1 and never creates a fourth', async (t) => {
  const db = await fixture(t);
  const imported = await importOfficial(db, 'official-rotation');
  const period = await db.get("SELECT * FROM academic_periods WHERE id = ?", [imported.academicPeriodId]);
  assert.ok(period);
  const sessions = dataset.days.filter((day) => day.isSession === true || day.isSession === 1);
  assert.equal(sessions.length, 177);
  const actor = { id: ADA, seasonId: 'season-1' };
  let assignment = await assignResident({
    db, actor, seasonId: 'season-1', occurredAt: `${sessions[0].date}T00:00:00.000Z`
  });
  assert.equal(assignment.schoolSessionDays, 60);
  const firstResident = assignment.resident.residentId;

  let result = await processResidentAssignments({
    db, seasonId: 'season-1', nowUtc: `${sessions[60].date}T12:00:00.000Z`
  });
  assert.equal(result.transitioned, 1, JSON.stringify(result));
  assignment = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
  assert.equal(assignment.schoolSessionDays, 60);
  assert.notEqual(assignment.resident.residentId, firstResident);

  // January 1 is inside the same academic period, not a new assignment year.
  result = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-01T12:00:00.000Z' });
  assert.equal(result.transitioned, 0, JSON.stringify(result));
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = 'season-1' AND member_id = ? AND academic_period_id = ?", [ADA, period.id]).n, 2);

  result = await processResidentAssignments({
    db, seasonId: 'season-1', nowUtc: `${sessions[120].date}T12:00:00.000Z`
  });
  assert.equal(result.transitioned, 1, JSON.stringify(result));
  assignment = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
  assert.equal(assignment.schoolSessionDays, 57);
  const detailedBeforeCompletion = await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-1' AND population_tier = 'detailed'").n;
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2027-03-25T12:00:00.000Z' }),
    (error) => error.code === 'assignment_limit_reached'
  );

  result = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-06-29T12:00:00.000Z' });
  assert.equal(result.completed, 1, JSON.stringify(result));
  assert.equal(result.transitioned, 0, JSON.stringify(result));
  assert.equal(await getResidentAssignment({ db, actor, seasonId: 'season-1' }), null);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = 'season-1' AND member_id = ? AND academic_period_id = ?", [ADA, period.id]).n, 3);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-1' AND population_tier = 'detailed'").n, detailedBeforeCompletion);
  assert.equal(await db.get("SELECT MAX(date) AS date FROM school_calendar_days WHERE season_id = 'season-1'").date, '2027-06-28');
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND label = 'NYC school-session planning baseline'").n, 0);
});

test('missing, incomplete, and unversioned calendars fail without partial population', async (t) => {
  const db = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 }),
    (error) => error.code === 'academic_period_required'
  );
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-1'").n, 0);

  db.sqlite.exec(`
    INSERT INTO academic_periods (id, school_id, season_id, name, starts_on, ends_on, created_at)
    VALUES ('period-empty', 'school:season-1', 'season-1', 'empty', '2026-09-01', '2026-12-31', '${T0}');
  `);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 }),
    (error) => error.code === 'school_calendar_required'
  );
  db.sqlite.exec(`
    INSERT INTO school_calendar_days (season_id, date, is_session, label, academic_period_id)
    VALUES ('season-1', '2026-12-19', 1, 'only one row', 'period-empty');
  `);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 }),
    (error) => error.code === 'school_calendar_incomplete'
  );
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-1'").n, 0);
});

test('a conflicting import rolls back period, import, and daily writes', async (t) => {
  const db = await fixture(t);
  db.sqlite.exec(`
    INSERT INTO school_calendar_days (season_id, date, is_session, label)
    VALUES ('season-1', '2026-09-10', 1, 'Original unversioned row');
  `);
  const input = {
    source: 'conflicting calendar', academicYear: '2026-27', allowHistorical: true,
    days: [
      { date: '2026-09-10', isSession: true, label: 'Changed row' },
      { date: '2026-09-11', isSession: true, label: 'Next day' }
    ]
  };
  await assert.rejects(
    importSchoolCalendar({
      db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1', input,
      idempotencyKey: 'conflicting-import', occurredAt: '2026-12-26T12:00:00.000Z'
    }),
    (error) => error.code === 'academic_period_conflict'
  );
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM academic_periods').n, 0);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM school_calendar_imports').n, 0);
  assert.equal(await db.get("SELECT label FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2026-09-10'").label, 'Original unversioned row');
});

test('a shorter academic year uses its actual sessions and exhausts safely', async (t) => {
  const db = await fixture(t);
  const days = [];
  for (let timestamp = Date.parse('2026-09-01T00:00:00.000Z'); timestamp <= Date.parse('2026-09-07T00:00:00.000Z'); timestamp += 86400000) {
    const date = new Date(timestamp).toISOString().slice(0, 10);
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    days.push({ date, isSession: weekday !== 0 && weekday !== 6, label: weekday !== 0 && weekday !== 6 ? 'Session' : 'Weekend' });
  }
  assert.equal(days.filter((day) => day.isSession).length, 5);
  await importSchoolCalendar({
    db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1',
    input: { source: 'short year', academicYear: '2026-27', allowHistorical: true, days },
    idempotencyKey: 'short-year', occurredAt: '2026-12-26T12:00:00.000Z'
  });
  const actor = { id: ADA, seasonId: 'season-1' };
  const assignment = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2026-09-01T00:00:00.000Z' });
  assert.equal(assignment.schoolSessionDays, 5);
  db.sqlite.exec(`UPDATE resident_assignments SET status = 'completed', ended_at = '2026-09-07T00:00:00.000Z' WHERE id = '${assignment.assignmentId}'`);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2026-09-07T00:00:00.000Z' }),
    (error) => error.code === 'academic_calendar_exhausted'
  );
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = 'season-1' AND member_id = ?", [ADA]).n, 1);
});
