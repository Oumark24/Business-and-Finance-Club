// Leadership-audited school calendar imports. A complete contiguous daily
// calendar is required so missing holidays cannot be mistaken for sessions.

import { requireActiveMembership } from './authorization.js';
import { operationError, requiredString, requireTable, validTimestamp } from './business-operations-service.js';
import { hasColumn } from './economic-subject-service.js';

const MAX_CALENDAR_DAYS = 400;
const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);
const NEW_YORK_TIME_ZONE = 'America/New_York';

async function leadershipMembership(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: active club leadership required', 403, 'forbidden');
  }
  return membership;
}

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError('Calendar dates must use YYYY-MM-DD');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Calendar dates must be valid calendar dates');
  }
  return value;
}

function nextDate(value) {
  return new Date(Date.parse(`${value}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
}

export function normalizeDays(input) {
  const source = Array.isArray(input) ? input : input?.days;
  if (!Array.isArray(source) || source.length === 0 || source.length > MAX_CALENDAR_DAYS) {
    throw new RangeError(`Calendar import requires 1 to ${MAX_CALENDAR_DAYS} daily rows`);
  }
  let previousDate = null;
  const days = source.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new RangeError(`Calendar row ${index + 1} is invalid`);
    const date = calendarDate(row.date);
    if (previousDate && date !== nextDate(previousDate)) {
      throw new RangeError('Calendar rows must be sorted, unique, and contiguous');
    }
    previousDate = date;
    const isSession = typeof row.isSession === 'boolean'
      ? (row.isSession ? 1 : 0)
      : row.isSession;
    if (isSession !== 0 && isSession !== 1) throw new RangeError('isSession must be a boolean or 0/1');
    const isExam = row.isExam === undefined ? 0 : (typeof row.isExam === 'boolean' ? (row.isExam ? 1 : 0) : row.isExam);
    if (isExam !== 0 && isExam !== 1) throw new RangeError('isExam must be a boolean or 0/1');
    if (isExam === 1 && isSession !== 1) throw new RangeError('Exam days must also be marked as session days');
    const label = row.label ?? '';
    if (typeof label !== 'string' || label.length > 200) throw new RangeError('Calendar labels must be at most 200 characters');
    return { date, isSession, isExam, label };
  });
  return days;
}

function importView(row) {
  if (!row) return null;
  return {
    importId: row.id,
    source: row.source,
    academicYear: row.academic_year ?? null,
    timeZone: row.time_zone ?? NEW_YORK_TIME_ZONE,
    startDate: row.start_date,
    endDate: row.end_date,
    rowCount: row.row_count,
    createdAt: row.created_at
  };
}

export async function importSchoolCalendar({
  db, actor, seasonId, input = {}, idempotencyKey, occurredAt = new Date().toISOString()
}) {
  await requireTable(db, 'school_calendar_imports', '0030');
  const membership = await leadershipMembership(db, actor, seasonId);
  const timestamp = validTimestamp(occurredAt);
  const source = requiredString(input?.source, 'source', 200);
  const days = normalizeDays(input);
  const academicYear = input?.academicYear ?? null;
  if (academicYear !== null && !/^\d{4}-\d{2}$/.test(academicYear)) {
    throw new RangeError('academicYear must use YYYY-YY format');
  }
  const timeZone = input?.timeZone ?? NEW_YORK_TIME_ZONE;
  if (timeZone !== NEW_YORK_TIME_ZONE) throw new RangeError('Calendar timeZone must be America/New_York');
  const allowHistorical = input?.allowHistorical === true;
  if (allowHistorical && !academicYear) {
    throw new RangeError('Historical calendar imports require academicYear');
  }
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['calendar-import', seasonId, membership.member_id, key].map((part) => encodeURIComponent(part)).join(':');
  // Keep the original payload shape for ordinary imports so pre-metadata
  // idempotency records remain replayable. Historical imports carry explicit
  // provenance and exam flags in the canonical payload.
  const payloadDays = days.map((day) => ({
    date: day.date,
    isSession: day.isSession,
    label: day.label,
    ...(day.isExam ? { isExam: true } : {})
  }));
  const payload = JSON.stringify({
    source,
    ...(academicYear ? { academicYear } : {}),
    ...(input?.timeZone ? { timeZone } : {}),
    ...(allowHistorical ? { allowHistorical: true } : {}),
    days: payloadDays
  });
  const existing = await db.get('SELECT * FROM school_calendar_imports WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.payload_json !== payload) throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    return { ...importView(existing), duplicate: true };
  }
  const today = timestamp.slice(0, 10);
  if (!allowHistorical && days.some((day) => day.date <= today)) {
    throw operationError('Calendar dates must be after the import date', 400, 'calendar_dates_must_be_future');
  }
  const importId = `calendar-import:${crypto.randomUUID()}`;
  const importColumns = ['id', 'season_id', 'actor_id', 'source', 'start_date', 'end_date', 'row_count', 'idempotency_key', 'payload_json', 'created_at'];
  const importParams = [importId, seasonId, membership.member_id, source, days[0].date, days.at(-1).date, days.length, scoped, payload, timestamp];
  if (await hasColumn(db, 'school_calendar_imports', 'academic_year')) {
    importColumns.push('academic_year');
    importParams.push(academicYear);
  }
  if (await hasColumn(db, 'school_calendar_imports', 'time_zone')) {
    importColumns.push('time_zone');
    importParams.push(timeZone);
  }
  const statements = [{
    sql: `INSERT INTO school_calendar_imports (${importColumns.join(', ')})
          VALUES (${importParams.map(() => '?').join(', ')})`,
    params: importParams
  }];
  const hasExam = await hasColumn(db, 'school_calendar_days', 'is_exam');
  for (const day of days) {
    const columns = ['season_id', 'date', 'is_session', 'label'];
    const params = [seasonId, day.date, day.isSession, day.label];
    if (hasExam) {
      columns.push('is_exam');
      params.push(day.isExam);
    }
    statements.push({
      sql: `INSERT INTO school_calendar_days (${columns.join(', ')})
            VALUES (${params.map(() => '?').join(', ')})
            ON CONFLICT(season_id, date) DO UPDATE SET
              is_session = excluded.is_session,
              label = excluded.label${hasExam ? ', is_exam = excluded.is_exam' : ''}`,
      params
    });
  }
  await db.batch(statements);
  return importView(await db.get('SELECT * FROM school_calendar_imports WHERE id = ?', [importId]));
}

export async function listSchoolCalendar({ db, actor, seasonId }) {
  await requireTable(db, 'school_calendar_imports', '0030');
  await leadershipMembership(db, actor, seasonId);
  const hasExam = await hasColumn(db, 'school_calendar_days', 'is_exam');
  const days = await db.all(
    `SELECT date, is_session AS isSession, label${hasExam ? ', is_exam AS isExam' : ''} FROM school_calendar_days WHERE season_id = ? ORDER BY date`,
    [seasonId]
  );
  const imports = await db.all(
    'SELECT * FROM school_calendar_imports WHERE season_id = ? ORDER BY created_at, id',
    [seasonId]
  );
  return { days, imports: imports.map(importView) };
}
