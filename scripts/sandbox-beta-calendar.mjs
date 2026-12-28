// Seed the public-beta school calendar through the real calendar service so
// onboarding's starting allocation (which assigns a resident and needs an
// academic period + contiguous school calendar) works for beta accounts.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importSchoolCalendar } from '../src/sandbox/server/calendar-service.js';

const ACCOUNT_ID = 'f25150f3dcbb3d8d5507672e8f0694e1';
const DATABASE_ID = '96e13d1b-c405-49cf-9a17-dbf54571a2ca';
const SEASON_ID = 'season-beta-1';
const ADMIN_ID = 'member:beta-admin-oumar';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (process.env.CLOUDFLARE_ACCOUNT_ID !== ACCOUNT_ID) {
  throw new Error(`Set CLOUDFLARE_ACCOUNT_ID to the beta account ${ACCOUNT_ID}`);
}

function remoteDb() {
  function invoke(args) {
    const output = execFileSync('cf', ['d1', 'query', DATABASE_ID, '-q', ...args], {
      cwd: projectRoot,
      env: process.env,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    const result = JSON.parse(output);
    if (!Array.isArray(result) || result.some((item) => !item.success)) {
      throw new Error('The beta remote D1 query failed');
    }
    return result;
  }
  return {
    async get(sql, params = []) {
      return invoke(['--body', JSON.stringify({ sql, params })])[0].results[0] ?? null;
    },
    async all(sql, params = []) {
      return invoke(['--body', JSON.stringify({ sql, params })])[0].results ?? [];
    },
    async batch(statements) {
      const normalized = statements.map(({ sql, params = [] }) => ({ sql, params }));
      // The full academic-year import exceeds the per-argument OS limit, so
      // send ordered chunks. Statement order is preserved (period, import row,
      // then daily rows); each chunk is its own D1 batch.
      const chunkSize = 40;
      for (let offset = 0; offset < normalized.length; offset += chunkSize) {
        const chunk = normalized.slice(offset, offset + chunkSize);
        const result = invoke(['--batch', JSON.stringify(chunk)]);
        if (result.length !== chunk.length) throw new Error('Unexpected beta remote D1 batch response');
      }
    }
  };
}

function* dates(start, end) {
  let current = start;
  while (current <= end) {
    yield current;
    current = new Date(Date.parse(`${current}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
  }
}

// Academic year 2026-27: Aug 24, 2026 through Jun 25, 2027 (306 contiguous days).
const START = '2026-08-24';
const END = '2027-06-25';
const days = [];
for (const date of dates(START, END)) {
  const dayOfWeek = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  days.push({ date, isSession: !isWeekend, isExam: false, label: isWeekend ? 'Weekend' : 'School day' });
}

const db = remoteDb();
const actor = {
  id: ADMIN_ID,
  alias: 'Oumar',
  role: 'admin',
  seasonId: SEASON_ID,
  membershipStatus: 'active'
};
const result = await importSchoolCalendar({
  db,
  actor,
  seasonId: SEASON_ID,
  input: {
    source: 'MHS ORBS beta seeded school calendar',
    academicYear: '2026-27',
    timeZone: 'America/New_York',
    allowHistorical: true,
    days
  },
  idempotencyKey: 'mhs-orbs-beta-calendar-2026-27'
});
console.log(JSON.stringify({ calendarImport: result, dayCount: days.length }, null, 2));
