// Explicit academic-period fixtures for tests that exercise resident rotation.
// Production imports use the authoritative calendar service; these helpers only
// establish the same complete, contiguous input shape without network access.

function eachDate(startsOn, endsOn, callback) {
  const start = Date.parse(`${startsOn}T00:00:00.000Z`);
  const end = Date.parse(`${endsOn}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    throw new RangeError('invalid academic fixture boundaries');
  }
  for (let timestamp = start; timestamp <= end; timestamp += 86400000) {
    callback(new Date(timestamp).toISOString().slice(0, 10));
  }
}

export function provisionAcademicPeriod(db, {
  seasonId = 'season-1',
  schoolId = `school:${seasonId}`,
  periodId,
  name = periodId,
  startsOn,
  endsOn,
  isSession = (date) => {
    const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    return day !== 0 && day !== 6 ? 1 : 0;
  },
  label = (date, session) => session ? 'Test school session' : 'Weekend or closure'
} = {}) {
  if (!periodId || !startsOn || !endsOn) throw new RangeError('period fixture requires id and boundaries');
  db.sqlite.prepare(`
    INSERT INTO academic_periods (id, school_id, season_id, name, starts_on, ends_on, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `).run(periodId, schoolId, seasonId, name, startsOn, endsOn, '2026-01-01T00:00:00.000Z');
  const hasPeriodLink = db.sqlite.prepare('PRAGMA table_info(school_calendar_days)').all()
    .some((column) => column.name === 'academic_period_id');
  const insert = db.sqlite.prepare(`
    INSERT INTO school_calendar_days
      (season_id, date, is_session, label${hasPeriodLink ? ', academic_period_id' : ''})
    VALUES (?, ?, ?, ?${hasPeriodLink ? ', ?' : ''})
    ON CONFLICT(season_id, date) DO NOTHING
  `);
  eachDate(startsOn, endsOn, (date) => {
    const session = isSession(date) ? 1 : 0;
    insert.run(seasonId, date, session, label(date, session), ...(hasPeriodLink ? [periodId] : []));
  });
}

export function provisionDefaultAcademicPeriods(db) {
  provisionAcademicPeriod(db, {
    periodId: 'period-2026', name: '2026 school year', startsOn: '2026-09-01', endsOn: '2026-12-31'
  });
  provisionAcademicPeriod(db, {
    periodId: 'period-2027', name: '2027 school year', startsOn: '2027-01-01', endsOn: '2027-06-30'
  });
}
