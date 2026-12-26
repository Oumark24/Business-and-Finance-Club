// Leadership-audited school calendar imports. A complete contiguous daily
// calendar is required so missing holidays cannot be mistaken for sessions.

import { requireActiveMembership } from './authorization.js';
import { operationError, requiredString, requireTable, validTimestamp } from './business-operations-service.js';

const MAX_CALENDAR_DAYS = 400;
const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);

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

function normalizeDays(input) {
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
    const label = row.label ?? '';
    if (typeof label !== 'string' || label.length > 200) throw new RangeError('Calendar labels must be at most 200 characters');
    return { date, isSession, label };
  });
  return days;
}

function importView(row) {
  if (!row) return null;
  return {
    importId: row.id,
    source: row.source,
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
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['calendar-import', seasonId, membership.member_id, key].map((part) => encodeURIComponent(part)).join(':');
  const payload = JSON.stringify({ source, days });
  const existing = await db.get('SELECT * FROM school_calendar_imports WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.payload_json !== payload) throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    return { ...importView(existing), duplicate: true };
  }
  const today = timestamp.slice(0, 10);
  if (days.some((day) => day.date <= today)) {
    throw operationError('Calendar dates must be after the import date', 400, 'calendar_dates_must_be_future');
  }
  const importId = `calendar-import:${crypto.randomUUID()}`;
  const statements = [{
    sql: `INSERT INTO school_calendar_imports
            (id, season_id, actor_id, source, start_date, end_date, row_count, idempotency_key, payload_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [importId, seasonId, membership.member_id, source, days[0].date, days.at(-1).date, days.length, scoped, payload, timestamp]
  }];
  for (const day of days) {
    statements.push({
      sql: `INSERT INTO school_calendar_days (season_id, date, is_session, label)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(season_id, date) DO UPDATE SET
              is_session = excluded.is_session,
              label = excluded.label`,
      params: [seasonId, day.date, day.isSession, day.label]
    });
  }
  await db.batch(statements);
  return importView(await db.get('SELECT * FROM school_calendar_imports WHERE id = ?', [importId]));
}

export async function listSchoolCalendar({ db, actor, seasonId }) {
  await requireTable(db, 'school_calendar_imports', '0030');
  await leadershipMembership(db, actor, seasonId);
  const days = await db.all(
    'SELECT date, is_session AS isSession, label FROM school_calendar_days WHERE season_id = ? ORDER BY date',
    [seasonId]
  );
  const imports = await db.all(
    'SELECT * FROM school_calendar_imports WHERE season_id = ? ORDER BY created_at, id',
    [seasonId]
  );
  return { days, imports: imports.map(importView) };
}
