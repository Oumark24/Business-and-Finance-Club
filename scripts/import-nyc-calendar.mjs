#!/usr/bin/env node
// Validate and import a checked-in NYC Public Schools calendar through the
// leadership-only sandbox API. The session cookie is read from the environment
// or an explicit argument and is never printed.

import { readFile } from 'node:fs/promises';
import { normalizeDays } from '../src/sandbox/server/calendar-service.js';

function argument(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function required(value, message) {
  if (!value) throw new Error(message);
  return value;
}

async function main() {
  const datasetPath = argument('dataset', 'data/nycps-2026-27-calendar.json');
  const validateOnly = process.argv.includes('--validate-only');
  const dataset = JSON.parse(await readFile(datasetPath, 'utf8'));
  const days = normalizeDays(dataset);
  const academicYear = required(dataset.academicYear, 'dataset.academicYear is required');
  if (!/^\d{4}-\d{2}$/.test(academicYear)) throw new Error('academicYear must use YYYY-YY format');
  const timeZone = required(dataset.timeZone, 'dataset.timeZone is required');
  if (timeZone !== 'America/New_York') throw new Error('timeZone must be America/New_York');
  const source = required(dataset.source, 'dataset.source is required');
  const sessionDays = days.filter((day) => day.isSession === 1).length;
  const examDays = days.filter((day) => day.isExam === 1).length;

  if (validateOnly) {
    console.log(JSON.stringify({
      dataset: datasetPath,
      academicYear,
      timeZone,
      source,
      sourceUrl: dataset.sourceUrl ?? null,
      rowCount: days.length,
      sessionDays,
      examDays,
      startDate: days[0].date,
      endDate: days.at(-1).date
    }, null, 2));
    return;
  }

  const apiBase = required(argument('api-base', process.env.MHS_API_BASE_URL), 'Provide --api-base or MHS_API_BASE_URL');
  const cookie = required(argument('cookie', process.env.MHS_SESSION_COOKIE), 'Provide --cookie or MHS_SESSION_COOKIE');
  const idempotencyKey = argument('idempotency-key', `nycps-${academicYear}-${days[0].date}-${days.at(-1).date}`);
  const response = await fetch(`${apiBase.replace(/\/+$/, '')}/api/sandbox/calendar`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      source,
      ...(dataset.sourceUrl ? { sourceUrl: dataset.sourceUrl } : {}),
      ...(dataset.retrievedOn ? { retrievedOn: dataset.retrievedOn } : {}),
      academicYear,
      timeZone,
      allowHistorical: true,
      days,
      idempotencyKey
    })
  });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  console.log(JSON.stringify({ status: response.status, body }, null, 2));
  if (!response.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error?.message ?? String(error));
  process.exitCode = 1;
});
