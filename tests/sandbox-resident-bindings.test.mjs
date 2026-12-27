import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { assignResident } from '../src/sandbox/server/resident-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createSavingsGoal, contributeToSavingsGoal, listSavings, moveSavingsFunds } from '../src/sandbox/server/savings-service.js';
import { applyForLoan, reviewLoanApplication } from '../src/sandbox/server/loan-service.js';
import { createVenture, isVentureOwner } from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';
import { provisionDefaultAcademicPeriods } from './sandbox-academic-fixtures.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T07:00:00.000Z';
const T2 = '2026-12-19T14:00:00.000Z';
const ADA = 'test-member-ada';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();

async function account(db, ownerId, code) {
  const row = await db.get(
    "SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = ?",
    [ownerId, code]
  );
  assert.ok(row, `missing ${code} account for ${ownerId}`);
  return row;
}

async function cash(db, ownerId, code = 'resident-cash') {
  const row = await account(db, ownerId, code);
  const totals = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [row.id]);
  return totals.debit_total - totals.credit_total;
}

async function wageCount(db, residentId) {
  return (await db.get("SELECT COUNT(*) AS n FROM engine_events WHERE season_id = 'season-1' AND rule = 'wage' AND entity_id = ?", [residentId]))?.n ?? 0;
}

async function apiFinances(db, owner = 'active') {
  const response = await handleSandboxApi(new Request(`https://sandbox.local/api/sandbox/finances?owner=${encodeURIComponent(owner)}`, {
    headers: { 'x-sandbox-test-user': ADA }
  }), { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' }, {});
  return { status: response.status, body: await response.json() };
}

test('resident reassignment preserves every economic binding and scheduler continuity', async (t) => {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db,
    seasonId: 'season-1',
    openingSupply: 100000,
    paths: { earner: { startingCash: 0, wage: 20, livingCost: 5, rent: 2, tax: 1 } },
    baselineDemandEnabled: false,
    nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status, school_id) VALUES
      ('binding-ada-membership', '${ADA}', 'season-1', 'member', 'active', 'school:season-1'),
      ('binding-steward-membership', '${STEWARD}', 'season-1', 'steward', 'active', 'school:season-1');
  `);
  provisionDefaultAcademicPeriods(db);
  const actor = { id: ADA, seasonId: 'season-1' };
  const leader = { id: STEWARD, seasonId: 'season-1' };

  const first = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T0 });
  const firstResident = first.resident.residentId;
  assert.notEqual(firstResident, ADA);
  assert.equal(await cash(db, firstResident), 10000);

  const firstTick = await runScheduledTick({ db, nowUtc: T1, maxDaysPerTick: 1 });
  assert.equal(firstTick.daysProcessed, 1, JSON.stringify(firstTick));
  assert.equal(await cash(db, firstResident), 11200);
  const ownFinances = await apiFinances(db, firstResident);
  assert.equal(ownFinances.status, 200, JSON.stringify(ownFinances.body));
  assert.equal(ownFinances.body.subjectResidentId, firstResident);
  assert.equal(ownFinances.body.availableCash, 11200);
  assert.equal((await apiFinances(db)).status, 200, 'active selector resolves the assigned resident server-side');
  assert.equal((await apiFinances(db, ADA)).status, 403, 'member login ID is not a resident financial owner');

  await listSavings({ db, actor, seasonId: 'season-1' });
  const checking = await account(db, firstResident, 'resident-cash');
  const savings = await account(db, firstResident, 'savings-cash');
  await moveSavingsFunds({
    db, actor, seasonId: 'season-1', direction: 'wallet_to_savings', amount: 10,
    idempotencyKey: 'binding-savings-transfer', occurredAt: T1
  });
  assert.equal(await cash(db, firstResident), 10200);
  assert.equal(await cash(db, firstResident, 'savings-cash'), 1000);
  const goal = await createSavingsGoal({
    db, actor, seasonId: 'season-1', input: { name: 'Resident goal', targetAmount: 20 },
    idempotencyKey: 'binding-goal', occurredAt: T1
  });
  await contributeToSavingsGoal({
    db, actor, seasonId: 'season-1', goalId: goal.goalId, input: { amount: 5 },
    idempotencyKey: 'binding-contribution', occurredAt: T1
  });
  assert.equal(await cash(db, firstResident, 'savings-cash'), 500);
  assert.ok(checking.id && savings.id);

  const application = await applyForLoan({
    db, actor, seasonId: 'season-1', input: { borrowerType: 'resident', principal: 50, termDays: 90 },
    idempotencyKey: 'binding-loan', occurredAt: T1
  });
  const approved = await reviewLoanApplication({
    db, actor: leader, seasonId: 'season-1', applicationId: application.loanId, decision: 'approve', occurredAt: T1
  });
  assert.equal(approved.borrowerId, firstResident);
  assert.equal(approved.subjectResidentId, firstResident);
  assert.equal(await cash(db, firstResident), 15200);

  const venture = await createVenture({
    db, actor, occurredAt: T1,
    input: {
      seasonId: 'season-1', name: 'Binding Bakery', sector: 'food', borough: 'queens',
      offer: 'Bread', price: 10, unitCost: 4, operatingCosts: 2, status: 'active'
    }
  });
  const ventureId = venture.ventureId ?? venture.id ?? venture.venture?.id;
  assert.ok(ventureId, JSON.stringify(venture));
  const ventureRow = await db.get('SELECT * FROM ventures WHERE id = ?', [ventureId]);
  assert.equal(await isVentureOwner(db, actor, ventureRow), true);
  const ownerRow = await db.get('SELECT * FROM venture_owners WHERE venture_id = ?', [ventureId]);
  assert.equal(ownerRow.member_id, ADA);
  assert.equal(ownerRow.resident_id, firstResident);

  const oldWages = await wageCount(db, firstResident);
  const second = await assignResident({ db, actor, seasonId: 'season-1', occurredAt: T2 });
  const secondResident = second.resident.residentId;
  assert.notEqual(secondResident, firstResident);
  assert.equal(await cash(db, firstResident), 15200, 'reassignment must not move old-resident wealth');
  assert.equal(await cash(db, secondResident), 10000, 'new resident starts independently');
  assert.equal((await apiFinances(db, firstResident)).status, 403, 'old resident finances are no longer controlled');
  assert.equal((await apiFinances(db, secondResident)).status, 200, 'new resident finances are available');
  assert.equal(await isVentureOwner(db, actor, ventureRow), false, 'new assignment does not inherit old business');
  const boundOwner = await db.get('SELECT * FROM venture_owners WHERE venture_id = ?', [ventureId]);
  assert.equal(boundOwner.resident_id, firstResident);
  const oldLoan = await db.get('SELECT * FROM loans WHERE id = ?', [application.loanId]);
  assert.equal(oldLoan.borrower_id, firstResident);
  assert.equal(oldLoan.resident_id, firstResident);

  const oldSavings = await listSavings({ db, actor: { ...actor }, seasonId: 'season-1' });
  // The active assignment is now the second resident; old savings remain on
  // the first resident and are not shown as the new resident's money.
  assert.equal(oldSavings.subjectResidentId, secondResident);
  assert.equal(oldSavings.savingsBalance, 0);
  assert.deepEqual(oldSavings.goals, []);
  const oldGoalRows = await db.all('SELECT * FROM savings_goals WHERE member_id = ?', [firstResident]);
  assert.equal(oldGoalRows.length, 1);
  assert.equal(oldGoalRows[0].resident_id, firstResident);
  assert.equal(oldGoalRows[0].actor_member_id, ADA);
  const residentSettings = await db.get('SELECT * FROM member_savings WHERE season_id = ? AND member_id = ?', ['season-1', firstResident]);
  assert.equal(residentSettings.actor_member_id, ADA);

  const secondTick = await runScheduledTick({ db, nowUtc: T2, maxDaysPerTick: 1 });
  assert.equal(secondTick.daysProcessed, 1, JSON.stringify(secondTick));
  assert.ok(await wageCount(db, firstResident) > oldWages, 'former resident continues autonomously');
  assert.ok(await wageCount(db, secondResident) > 0, 'new resident also participates');
  assert.equal(await db.get("SELECT COUNT(*) AS n FROM engine_events WHERE season_id = 'season-1' AND rule = 'wage' AND entity_id = ?", [ADA])?.n ?? 0, 0);

  const journalCount = await db.get('SELECT COUNT(*) AS n FROM journal_entries');
  const eventCount = await db.get('SELECT COUNT(*) AS n FROM engine_events');
  const replay = await runScheduledTick({ db, nowUtc: T2, maxDaysPerTick: 1 });
  assert.equal(replay.daysProcessed, 0, JSON.stringify(replay));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, journalCount.n);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM engine_events')).n, eventCount.n);

  db.sqlite.exec("UPDATE resident_assignments SET status = 'completed', ended_at = '2026-12-19T14:00:00.000Z' WHERE season_id = 'season-1' AND member_id = 'test-member-ada' AND status = 'active'");
  const waiting = await apiFinances(db);
  assert.equal(waiting.status, 409, JSON.stringify(waiting.body));
  assert.equal(waiting.body.error, 'resident_assignment_required');
});
