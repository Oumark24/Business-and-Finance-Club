import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { importSchoolCalendar } from '../src/sandbox/server/calendar-service.js';
import { assignResident, processResidentAssignments } from '../src/sandbox/server/resident-service.js';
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
    source: dataset.sourceUrl,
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
  assert.equal(imported.source, dataset.sourceUrl);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1'").n, 292);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND is_session = 1").n, 177);
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = 'season-1' AND is_exam = 1").n, 13);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2026-12-24'").is_session, 0);
  assert.equal(await db.get("SELECT is_session FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-04-22'").is_session, 0);
  assert.equal(await db.get("SELECT is_exam FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-01-26'").is_exam, 1);
  assert.equal(await db.get("SELECT is_exam FROM school_calendar_days WHERE season_id = 'season-1' AND date = '2027-06-15'").is_exam, 1);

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
  const afterExams = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-02-01T12:00:00.000Z' });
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
