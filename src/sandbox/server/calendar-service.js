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

function importPayload(row) {
  if (!row?.payload_json) return {};
  try {
    return JSON.parse(row.payload_json);
  } catch {
    return {};
  }
}

function importView(row) {
  if (!row) return null;
  const payload = importPayload(row);
  return {
    importId: row.id,
    source: row.source,
    sourceUrl: payload.sourceUrl ?? null,
    retrievedOn: payload.retrievedOn ?? null,
    academicYear: row.academic_year ?? null,
    academicPeriodId: row.academic_period_id ?? null,
    timeZone: row.time_zone ?? NEW_YORK_TIME_ZONE,
    startDate: row.start_date,
    endDate: row.end_date,
    rowCount: row.row_count,
    createdAt: row.created_at
  };
}

async function requireSchool(db, seasonId) {
  const season = await db.get('SELECT school_id FROM seasons WHERE id = ?', [seasonId]);
  if (!season?.school_id) {
    throw operationError('school tenant is required for academic calendar imports', 409, 'school_tenant_required');
  }
  const school = await db.get('SELECT id FROM schools WHERE id = ?', [season.school_id]);
  if (!school) {
    throw operationError('school tenant is missing for academic calendar imports', 409, 'school_tenant_required');
  }
  return school;
}

async function findAcademicPeriod(db, { seasonId, schoolId, academicYear, startDate, endDate }) {
  const named = await db.get(
    'SELECT * FROM academic_periods WHERE season_id = ? AND school_id = ? AND name = ?',
    [seasonId, schoolId, academicYear]
  );
  const bounded = await db.get(
    'SELECT * FROM academic_periods WHERE season_id = ? AND school_id = ? AND starts_on = ? AND ends_on = ?',
    [seasonId, schoolId, startDate, endDate]
  );
  if (named && (named.starts_on !== startDate || named.ends_on !== endDate)) {
    throw operationError('academic period conflicts with the imported calendar', 409, 'academic_period_conflict');
  }
  if (bounded && named && bounded.id !== named.id) {
    throw operationError('academic period identity conflict', 409, 'academic_period_conflict');
  }
  const period = named ?? bounded;
  const overlap = await db.get(
    `SELECT id, name FROM academic_periods
      WHERE season_id = ? AND (? IS NULL OR id <> ?)
        AND starts_on <= ? AND (ends_on IS NULL OR ends_on >= ?)
      ORDER BY starts_on, id LIMIT 1`,
    [seasonId, period?.id ?? null, period?.id ?? null, endDate, startDate]
  );
  if (overlap) {
    throw operationError('calendar overlaps a different academic period', 409, 'academic_period_conflict');
  }
  return period;
}

function validateAcademicYear(value) {
  if (!/^\d{4}-\d{2}$/.test(value)) throw new RangeError('academicYear must use YYYY-YY format');
  const startYear = Number(value.slice(0, 4));
  const endYear = Number(value.slice(5, 7));
  if (endYear !== (startYear + 1) % 100) {
    throw new RangeError('academicYear must identify consecutive school years');
  }
}

function sameCalendarDay(existing, day, hasExam) {
  return Number(existing.is_session) === day.isSession &&
    existing.label === day.label &&
    (!hasExam || Number(existing.is_exam ?? 0) === day.isExam);
}

export async function importSchoolCalendar({
  db, actor, seasonId, input = {}, idempotencyKey, occurredAt = new Date().toISOString()
}) {
  await requireTable(db, 'school_calendar_imports', '0030');
  await requireTable(db, 'school_calendar_days', '0023');
  const membership = await leadershipMembership(db, actor, seasonId);
  const timestamp = validTimestamp(occurredAt);
  const source = requiredString(input?.source, 'source', 200);
  const days = normalizeDays(input);
  const academicYear = input?.academicYear ?? null;
  if (academicYear !== null) validateAcademicYear(academicYear);
  const timeZone = input?.timeZone ?? NEW_YORK_TIME_ZONE;
  if (timeZone !== NEW_YORK_TIME_ZONE) throw new RangeError('Calendar timeZone must be America/New_York');
  const sourceUrl = input?.sourceUrl ?? null;
  if (sourceUrl !== null && (typeof sourceUrl !== 'string' || sourceUrl.length > 500)) {
    throw new RangeError('sourceUrl must be a string of at most 500 characters');
  }
  const retrievedOn = input?.retrievedOn ?? null;
  if (retrievedOn !== null) calendarDate(retrievedOn);
  const allowHistorical = input?.allowHistorical === true;
  if (allowHistorical && !academicYear) {
    throw new RangeError('Historical calendar imports require academicYear');
  }
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['calendar-import', seasonId, membership.member_id, key].map((part) => encodeURIComponent(part)).join(':');
  const payloadDays = days.map((day) => ({
    date: day.date,
    isSession: day.isSession,
    label: day.label,
    ...(day.isExam ? { isExam: true } : {})
  }));
  const payload = JSON.stringify({
    source,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(retrievedOn ? { retrievedOn } : {}),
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

  const startDate = days[0].date;
  const endDate = days.at(-1).date;
  const hasImportPeriod = await hasColumn(db, 'school_calendar_imports', 'academic_period_id');
  const hasDayPeriod = await hasColumn(db, 'school_calendar_days', 'academic_period_id');
  if (academicYear && (!hasImportPeriod || !hasDayPeriod)) {
    throw operationError('calendar academic-period schema not available; run migration 0044', 503, 'schema_not_available');
  }
  let school = null;
  let period = null;
  let periodId = null;
  const statements = [];
  if (academicYear) {
    await requireTable(db, 'academic_periods', '0017');
    school = await requireSchool(db, seasonId);
    period = await findAcademicPeriod(db, { seasonId, schoolId: school.id, academicYear, startDate, endDate });
    if (!period) {
      periodId = `academic-period:${crypto.randomUUID()}`;
      period = { id: periodId, school_id: school.id, season_id: seasonId, name: academicYear, starts_on: startDate, ends_on: endDate };
      statements.push({
        sql: `INSERT INTO academic_periods (id, school_id, season_id, name, starts_on, ends_on, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [periodId, school.id, seasonId, academicYear, startDate, endDate, timestamp]
      });
    } else {
      periodId = period.id;
    }
  }

  const importColumns = ['id', 'season_id', 'actor_id', 'source', 'start_date', 'end_date', 'row_count', 'idempotency_key', 'payload_json', 'created_at'];
  const importParams = [`calendar-import:${crypto.randomUUID()}`, seasonId, membership.member_id, source, startDate, endDate, days.length, scoped, payload, timestamp];
  const importId = importParams[0];
  if (hasImportPeriod) {
    importColumns.push('academic_period_id');
    importParams.push(periodId);
  }
  if (await hasColumn(db, 'school_calendar_imports', 'academic_year')) {
    importColumns.push('academic_year');
    importParams.push(academicYear);
  }
  if (await hasColumn(db, 'school_calendar_imports', 'time_zone')) {
    importColumns.push('time_zone');
    importParams.push(timeZone);
  }
  statements.push({
    sql: `INSERT INTO school_calendar_imports (${importColumns.join(', ')})
          VALUES (${importParams.map(() => '?').join(', ')})`,
    params: importParams
  });

  const existingDays = await db.all(
    'SELECT * FROM school_calendar_days WHERE season_id = ? AND date >= ? AND date <= ?',
    [seasonId, startDate, endDate]
  );
  const existingByDate = new Map(existingDays.map((row) => [row.date, row]));
  const hasExam = await hasColumn(db, 'school_calendar_days', 'is_exam');
  for (const day of days) {
    const existingDay = existingByDate.get(day.date);
    if (existingDay) {
      const existingPeriod = existingDay.academic_period_id ?? null;
      if (existingPeriod && existingPeriod !== periodId) {
        throw operationError('calendar day belongs to a different academic period', 409, 'academic_period_conflict');
      }
      // Unknown legacy provenance may be adopted only when the complete day is
      // identical. Never overwrite an unknown or different academic year's data.
      if (academicYear && !existingPeriod && !sameCalendarDay(existingDay, day, hasExam)) {
        throw operationError('calendar day conflicts with unversioned provenance', 409, 'academic_period_conflict');
      }
      if (!academicYear && existingPeriod) {
        throw operationError('calendar day belongs to an academic period', 409, 'academic_period_conflict');
      }
    }
    const columns = ['season_id', 'date', 'is_session', 'label'];
    const params = [seasonId, day.date, day.isSession, day.label];
    const updates = ['is_session = excluded.is_session', 'label = excluded.label'];
    if (hasExam) {
      columns.push('is_exam');
      params.push(day.isExam);
      updates.push('is_exam = excluded.is_exam');
    }
    if (periodId && hasDayPeriod) {
      columns.push('academic_period_id');
      params.push(periodId);
      updates.push('academic_period_id = excluded.academic_period_id');
    }
    statements.push({
      sql: `INSERT INTO school_calendar_days (${columns.join(', ')})
            VALUES (${params.map(() => '?').join(', ')})
            ON CONFLICT(season_id, date) DO UPDATE SET ${updates.join(', ')}`,
      params
    });
  }
  // Period creation, import provenance, and every daily row commit or roll back
  // together. A failed import cannot leave a half-associated academic year.
  await db.batch(statements);
  return importView(await db.get('SELECT * FROM school_calendar_imports WHERE id = ?', [importId]));
}

export async function listSchoolCalendar({ db, actor, seasonId }) {
  await requireTable(db, 'school_calendar_imports', '0030');
  await leadershipMembership(db, actor, seasonId);
  const hasExam = await hasColumn(db, 'school_calendar_days', 'is_exam');
  const hasPeriod = await hasColumn(db, 'school_calendar_days', 'academic_period_id');
  const days = await db.all(
    `SELECT date, is_session AS isSession, label${hasExam ? ', is_exam AS isExam' : ''}${hasPeriod ? ', academic_period_id AS academicPeriodId' : ''} FROM school_calendar_days WHERE season_id = ? ORDER BY date`,
    [seasonId]
  );
  const imports = await db.all(
    'SELECT * FROM school_calendar_imports WHERE season_id = ? ORDER BY created_at, id',
    [seasonId]
  );
  return { days, imports: imports.map(importView) };
}
