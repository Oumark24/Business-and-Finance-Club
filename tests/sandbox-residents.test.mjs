import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { estimateDailyDemand } from '../src/sandbox/domain/business-demand.js';
import {
  assessLearning,
  assignResident,
  createLearningReflection,
  getResidentAssignment,
  listLearningRecords,
  processResidentAssignments
} from '../src/sandbox/server/resident-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';
import { provisionDefaultAcademicPeriods } from './sandbox-academic-fixtures.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t, { path = zeroPath, openingSupply = 10000, demand = false } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply,
    paths: { earner: path }, baselineDemandEnabled: demand, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status, school_id) VALUES
      ('resident-m-ada', '${ADA}', 'season-1', 'member', 'active', 'school:season-1'),
      ('resident-m-grace', '${GRACE}', 'season-1', 'member', 'active', 'school:season-1'),
      ('resident-m-steward', '${STEWARD}', 'season-1', 'steward', 'active', 'school:season-1');
  `);
  provisionDefaultAcademicPeriods(db);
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

async function residentCash(db, residentId) {
  const account = await db.get(
    "SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'resident-cash'",
    [residentId]
  );
  const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  return cache.debit_total - cache.credit_total;
}

async function spendResidentCash(db, residentId, amount, key) {
  const accounts = await db.all(
    "SELECT id, code FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ?",
    [residentId]
  );
  const cash = accounts.find((account) => account.code === 'resident-cash');
  const living = accounts.find((account) => account.code === 'living-expenses');
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const cityIncome = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id, code: 'income',
    name: 'City Income', category: 'revenue', statementGroup: 'revenue'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: 'Resident living expense', occurredAt: T0,
    lines: [
      { accountId: living.id, description: 'Living expense', debit: amount, credit: 0 },
      { accountId: cash.id, description: 'Resident payment', debit: 0, credit: amount },
      { accountId: treasury.id, description: 'Treasury receipt', debit: amount, credit: 0 },
      { accountId: cityIncome.id, description: 'City income', debit: 0, credit: amount }
    ]
  });
}

async function fundResident(db, residentId, amount, key) {
  const cash = await db.get(
    "SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'resident-cash'",
    [residentId]
  );
  const capital = await db.get(
    "SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = 'contributed-capital'",
    [residentId]
  );
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const allocation = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: 'Resident recovery funding', occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Recovery cash', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Recovery capital', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury recovery allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury recovery payment', debit: 0, credit: amount }
    ]
  });
}

test('resident assignments persist independent ledger circumstances and enforce member and season scope', async (t) => {
  const { db, call } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  const first = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  assert.equal(first.resident.availableCash, 10000);
  assert.equal(first.resident.netWorth, 10000);
  const firstResident = first.resident.residentId;
  assert.equal(await residentCash(db, firstResident), 10000);

  // Change the old resident's real ledger balance before reassignment. The new
  // resident must start from its own allocation, never inherit this wealth.
  await spendResidentCash(db, firstResident, 2500, 'resident-old-expense');
  assert.equal(await residentCash(db, firstResident), 7500);
  const second = await assignResident({
    db, actor, seasonId: 'season-1', occurredAt: '2026-12-20T00:00:00.000Z'
  });
  assert.notEqual(second.resident.residentId, firstResident);
  assert.equal(second.resident.availableCash, 10000);
  assert.equal(await residentCash(db, firstResident), 7500);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM residents WHERE id = ?', [firstResident]).n, 1);
  const oldAssignment = await db.get('SELECT status FROM resident_assignments WHERE id = ?', [first.assignmentId]);
  assert.equal(oldAssignment.status, 'completed');

  const otherMember = await getResidentAssignment({
    db, actor: { id: GRACE, seasonId: 'season-1' }, seasonId: 'season-1', assignmentId: first.assignmentId
  });
  assert.equal(otherMember, null);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-2', occurredAt: T0 }),
    /forbidden/
  );

  const api = await call('/api/sandbox/residents/assignment?history=1', ADA);
  assert.equal(api.status, 200, JSON.stringify(api.body));
  assert.equal(api.body.moneyScale, 100);
  assert.equal(api.body.assignment.resident.availableCash, 10000);
  assert.equal(api.body.assignment.learningRecordCount, 0);
  const graceApi = await call('/api/sandbox/residents/assignment', GRACE);
  assert.equal(graceApi.status, 200);
  assert.equal(graceApi.body.assignment, null);
});

test('school-session assignment transitions are persistent, different-resident, and idempotent', async (t) => {
  const { db } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  const first = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  db.sqlite.exec(`UPDATE resident_assignments SET school_session_days = 1 WHERE id = '${first.assignmentId}'`);
  const nowUtc = '2026-12-22T12:00:00.000Z';
  const transitioned = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc });
  assert.equal(transitioned.transitioned, 1, JSON.stringify(transitioned));
  assert.deepEqual(transitioned.errors, []);
  const rows = await db.all(
    'SELECT id, resident_id, status FROM resident_assignments WHERE season_id = ? AND member_id = ? ORDER BY assigned_at, id',
    ['season-1', ADA]
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'completed');
  assert.equal(rows[1].status, 'active');
  assert.notEqual(rows[0].resident_id, rows[1].resident_id);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM residents WHERE id = ?', [rows[0].resident_id]).n, 1);

  const replay = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc });
  assert.equal(replay.transitioned, 0, JSON.stringify(replay));
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ?', ['season-1', ADA]).n, 2);
});

test('learning reflections use verified Orb facts, preserve records, and assess learning rather than wealth', async (t) => {
  const { db, call } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  const assignment = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const reflection = await createLearningReflection({
    db, env: {}, actor, seasonId: 'season-1', assignmentId: assignment.assignmentId,
    explanation: 'I think the starting allocation came from the shared treasury.'
  });
  assert.equal(reflection.provider, 'verified-record-rules');
  assert.equal(reflection.facts.availableCash, 100);
  assert.equal(reflection.facts.netWorth, 100);
  assert.match(reflection.aiFeedback, /does not judge/);

  const ownRecords = await listLearningRecords({ db, actor, seasonId: 'season-1' });
  assert.equal(ownRecords.length, 1);
  assert.equal(ownRecords[0].facts.availableCash, 100);
  const otherRecords = await listLearningRecords({ db, actor: { id: GRACE, seasonId: 'season-1' }, seasonId: 'season-1' });
  assert.deepEqual(otherRecords, []);
  const leadershipRecords = await listLearningRecords({ db, actor: { id: STEWARD, seasonId: 'season-1' }, seasonId: 'season-1' });
  assert.deepEqual(leadershipRecords, [], 'leadership cannot read another member\'s raw learning record');
  const assessment = await assessLearning({ db, actor, seasonId: 'season-1' });
  assert.equal(assessment.reflectionCount, 1);
  assert.equal(assessment.assignmentCount, 1);
  assert.equal(assessment.score, 15);

  const api = await call('/api/sandbox/residents/learning/reflections', ADA, {
    method: 'POST', body: { assignmentId: assignment.assignmentId, explanation: 'A second verified reflection.' }
  });
  assert.equal(api.status, 201, JSON.stringify(api.body));
  // facts are already Orb-denominated evidence and must not be divided by 100
  // a second time by the browser response conversion contract.
  assert.equal(api.body.record.facts.availableCash, 100);
  assert.equal(api.body.record.facts.netWorth, 100);
});

test('detailed residents use recurring ledger events and replay without duplicate activity', async (t) => {
  const { db } = await fixture(t, {
    path: { startingCash: 0, wage: 20, livingCost: 5, rent: 2, tax: 1 }
  });
  const actor = { id: ADA, seasonId: 'season-1' };
  const assignment = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const residentId = assignment.resident.residentId;
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-1' AND population_tier = 'background'").n, 30);
  assert.equal(await db.get('SELECT COUNT(*) AS n FROM members').n, 3, 'background residents are not club members');
  const nowUtc = '2026-12-19T07:00:00.000Z';
  const first = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(first.daysProcessed, 1, JSON.stringify(first));
  assert.equal(first.seasons[0]?.failure ?? null, null, first.seasons[0]?.failure?.stack);
  // 100 starting + 20 wage - 5 living - 2 rent - 1 tax = 112 Orbs.
  assert.equal(await residentCash(db, residentId), 11200);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const eventCount = db.get('SELECT COUNT(*) AS n FROM engine_events').n;
  const replay = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(replay.daysProcessed, 0, JSON.stringify(replay));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM engine_events').n, eventCount);
});

test('resident expense shortfalls are resident arrears and recover after real funding', async (t) => {
  const { db } = await fixture(t, {
    path: { startingCash: 0, wage: 0, livingCost: 200, rent: 0, tax: 0 }
  });
  const actor = { id: ADA, seasonId: 'season-1' };
  const assignment = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const residentId = assignment.resident.residentId;
  const nowUtc = '2026-12-19T07:00:00.000Z';
  const first = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(first.daysProcessed, 1, JSON.stringify(first));
  const arrears = db.get('SELECT * FROM arrears WHERE debtor_id = ?', [residentId]);
  assert.equal(arrears.debtor_type, 'resident');
  assert.equal(arrears.member_id, null);
  assert.equal(arrears.status, 'open');
  assert.equal(await residentCash(db, residentId), 10000);

  await fundResident(db, residentId, 20000, 'resident-recovery-fund');
  const retry = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(retry.daysProcessed, 0, JSON.stringify(retry));
  assert.equal(db.get('SELECT status FROM arrears WHERE id = ?', [arrears.id]).status, 'settled');
  assert.equal(await residentCash(db, residentId), 10000);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const replay = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(replay.daysProcessed, 0, JSON.stringify(replay));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
});

test('academic periods cap assignments at three and complete without a fourth resident', async (t) => {
  const { db } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  let assignment = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2026-12-21T12:00:00.000Z' });
  assert.equal(assignment.academicPeriodId, 'period-2026');
  for (const [index, date] of ['2026-12-22T12:00:00.000Z', '2026-12-23T12:00:00.000Z', '2026-12-24T12:00:00.000Z'].entries()) {
    db.sqlite.exec(`UPDATE resident_assignments SET school_session_days = 1 WHERE id = '${assignment.assignmentId}'`);
    const result = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: date });
    if (index < 2) {
      assert.equal(result.transitioned, 1, JSON.stringify(result));
      assignment = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
      assert.ok(assignment);
    } else {
      assert.equal(result.transitioned, 0, JSON.stringify(result));
      assert.equal(result.completed, 1, JSON.stringify(result));
      assert.equal(await getResidentAssignment({ db, actor, seasonId: 'season-1' }), null);
    }
  }
  assert.equal(db.get("SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = 'season-1' AND member_id = ? AND academic_period_id = 'period-2026'", [ADA]).n, 3);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2026-12-23T13:00:00.000Z' }),
    (error) => error.code === 'assignment_limit_reached'
  );
});

test('period rollover preserves the old resident and starts the next academic period', async (t) => {
  const { db } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  const first = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const oldResident = first.resident.residentId;
  db.sqlite.exec(`UPDATE resident_assignments SET assigned_at = '2026-12-30T00:00:00.000Z', school_session_days = 1 WHERE id = '${first.assignmentId}'`);
  const result = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-01T12:00:00.000Z' });
  assert.equal(result.transitioned, 1, JSON.stringify(result));
  assert.deepEqual(result.errors, []);
  const current = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
  assert.equal(current.academicPeriodId, 'period-2027');
  assert.notEqual(current.resident.residentId, oldResident);
  assert.equal(db.get('SELECT status FROM resident_assignments WHERE id = ?', [first.assignmentId]).status, 'completed');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM residents WHERE id = ?', [oldResident]).n, 1);
  const replay = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-01T12:00:00.000Z' });
  assert.equal(replay.transitioned, 0, JSON.stringify(replay));
});

test('a previous resident can return in a later academic year without transferring wealth or control', async (t) => {
  const { db } = await fixture(t);
  const actor = { id: ADA, seasonId: 'season-1' };
  const first = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const firstResident = first.resident.residentId;
  await createLearningReflection({
    db, env: {}, actor, seasonId: 'season-1', assignmentId: first.assignmentId,
    explanation: 'I will preserve this learning record across resident experiences.'
  });
  await spendResidentCash(db, firstResident, 2500, 'returning-resident-expense');

  const second = await assignResident({
    db, actor, seasonId: 'season-1', occurredAt: '2026-12-20T12:00:00.000Z', forceNewResident: true
  });
  const third = await assignResident({
    db, actor, seasonId: 'season-1', occurredAt: '2026-12-21T12:00:00.000Z', forceNewResident: true
  });
  assert.equal(new Set([firstResident, second.resident.residentId, third.resident.residentId]).size, 3);
  await assert.rejects(
    assignResident({ db, actor, seasonId: 'season-1', occurredAt: '2026-12-22T12:00:00.000Z', forceNewResident: true }),
    (error) => error.code === 'assignment_limit_reached'
  );

  const rollover = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-01T12:00:00.000Z' });
  assert.equal(rollover.transitioned, 1, JSON.stringify(rollover));
  let current = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
  assert.equal(current.academicPeriodId, 'period-2027');
  assert.notEqual(current.resident.residentId, firstResident, 'an immediate-only return is deferred');

  // Leave only the first resident available for the next investigation. The
  // older resident is eligible again, while the other two remain preserved.
  db.sqlite.prepare("UPDATE residents SET status = 'inactive' WHERE id IN (?, ?)")
    .run(second.resident.residentId, third.resident.residentId);
  db.sqlite.prepare('UPDATE resident_assignments SET school_session_days = 1 WHERE id = ?').run(current.assignmentId);
  const returned = await processResidentAssignments({ db, seasonId: 'season-1', nowUtc: '2027-01-04T12:00:00.000Z' });
  assert.equal(returned.transitioned, 1, JSON.stringify(returned));
  current = await getResidentAssignment({ db, actor, seasonId: 'season-1' });
  assert.equal(current.resident.residentId, firstResident);
  assert.equal(await residentCash(db, firstResident), 7500, 'returning resident retains actual cash');
  assert.equal((await listLearningRecords({ db, actor, seasonId: 'season-1' })).length, 1);

  const graceAssignment = await assignResident({
    db, actor: { id: GRACE, seasonId: 'season-1' }, seasonId: 'season-1', occurredAt: '2027-01-05T12:00:00.000Z'
  });
  assert.notEqual(graceAssignment.resident.residentId, firstResident, 'an active resident cannot have two controllers');
  assert.throws(() => db.sqlite.prepare(`
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, academic_period_id, assignment_index, school_session_days, status, assigned_at)
    VALUES ('duplicate-active-resident', 'season-1', ?, 'test-steward-line', 'period-2027', 99, 1, 'active', '2027-01-05T12:00:00.000Z')
  `).run(firstResident), /UNIQUE constraint failed/);
});

test('background spending weight affects demand without exceeding recorded capacity', () => {
  const venture = {
    id: 'venture-1', status: 'active', sector: 'food', borough: 'queens',
    price: 200, unit_cost: 100
  };
  const competitors = [
    { id: 'competitor-1', status: 'active', sector: 'food', borough: 'queens', price: 100 },
    { id: 'competitor-2', status: 'active', sector: 'food', borough: 'queens', price: 150 }
  ];
  const withoutBackground = estimateDailyDemand({ venture, competitors, reputation: 50, capacity: 3, backgroundWeight: 0 });
  const withBackground = estimateDailyDemand({ venture, competitors, reputation: 50, capacity: 3, backgroundWeight: 5 });
  assert.equal(withoutBackground, 1);
  assert.equal(withBackground, 2);
  assert.equal(estimateDailyDemand({ venture, competitors, reputation: 50, capacity: 1, backgroundWeight: 100 }), 1);
});

test('resident assignment counts work through an async D1-shaped adapter', async (t) => {
  const { db } = await fixture(t);
  const asyncDb = {
    async get(sql, params) { return db.get(sql, params); },
    async all(sql, params) { return db.all(sql, params); },
    async batch(statements) { return db.batch(statements); }
  };
  const actor = { id: ADA, seasonId: 'season-1' };
  const first = await assignResident({
    db: asyncDb, actor, seasonId: 'season-1', occurredAt: T0,
    provisionStartingCash: false, forceNewResident: true
  });
  assert.ok(first.schoolSessionDays > 0, 'the async adapter must return real session counts');
  const second = await assignResident({
    db: asyncDb, actor, seasonId: 'season-1', occurredAt: '2026-12-20T00:00:00.000Z',
    provisionStartingCash: false, forceNewResident: true
  });
  assert.equal(second.assignmentIndex, 2, 'assignment history must be counted through the async adapter');
  assert.notEqual(second.resident.residentId, first.resident.residentId);
});
