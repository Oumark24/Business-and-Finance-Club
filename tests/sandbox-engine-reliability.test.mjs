import assert from 'node:assert/strict';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { getEconomyStatus } from '../src/sandbox/server/pulse.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { getSupplyProjection, postOrbSupplyAdjustment } from '../src/sandbox/server/supply.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = Date.parse('2026-12-19T00:00:00.000Z');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const migrations = [
  '0001_sandbox_core.sql',
  '0002_sandbox_economy.sql',
  '0003_sandbox_ventures.sql',
  '0004_sandbox_research_stewardship.sql',
  '0005_sandbox_identity.sql',
  '0008_sandbox_engine_reliability.sql'
];

function blankDb(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  return db;
}

async function makeEconomy(t, options = {}) {
  const db = blankDb(t);
  const seasonId = options.seasonId ?? 'season-1';
  const init = await initializeEconomy({
    db,
    seasonId,
    name: options.name ?? 'Reliability Season',
    openingSupply: options.openingSupply ?? 1000,
    dayLengthHours: options.dayLengthHours ?? 24,
    paths: options.paths ?? { earner: { wage: 10, livingCost: 0, rent: 0, tax: 0 } },
    nowUtc: iso(T0)
  });
  return { db, seasonId, init };
}

function addMember(db, seasonId, id, { role = 'member', path = 'earner', cash = true, status = 'active' } = {}) {
  db.sqlite.prepare('INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)').run(id, id, iso(T0));
  db.sqlite.prepare('INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, ?)')
    .run(`membership:${id}`, id, seasonId, role, status);
  if (path) {
    db.sqlite.prepare('INSERT INTO member_paths (season_id, member_id, path) VALUES (?, ?, ?)').run(seasonId, id, path);
  }
  if (cash) {
    db.sqlite.prepare(`INSERT INTO accounts
      (id, season_id, owner_type, owner_id, code, name, category)
      VALUES (?, ?, 'member', ?, 'member-cash', ?, 'asset')`)
      .run(`account:${id}:cash`, seasonId, id, `${id} Cash`);
  }
}

function count(db, table) {
  return db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
}

function policyConfig(overrides = {}) {
  return JSON.stringify({
    dayLengthHours: 24,
    paths: { earner: { wage: 0, livingCost: 0, rent: 0, tax: 0 } },
    ...overrides
  });
}

test('initialization is idempotent and records opening issuance without member allocations', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 500 });
  const firstEntries = count(db, 'journal_entries');
  const firstEvents = count(db, 'engine_events');
  const again = await initializeEconomy({
    db,
    seasonId,
    name: 'Reliability Season',
    openingSupply: 500,
    paths: { earner: { wage: 10 } },
    nowUtc: iso(T0)
  });
  assert.equal(again.status, 'already_initialized');
  assert.equal(count(db, 'journal_entries'), firstEntries);
  assert.equal(count(db, 'engine_events'), firstEvents);
  assert.equal(count(db, 'policy_versions'), 1);
  const retainedPolicy = JSON.parse(db.all('SELECT config_json FROM policy_versions WHERE season_id = ?', [seasonId])[0].config_json);
  assert.equal(retainedPolicy.dayLengthHours, 24, 'retry does not rewrite an explicit legacy policy');
  assert.equal(retainedPolicy.daysPerRealDay, undefined);
  assert.equal(count(db, 'accounts'), 2, 'only city accounts are bootstrapped');
  const supply = await getSupplyProjection(db, seasonId);
  assert.equal(supply.opening, 500);
  assert.equal(supply.openingIssuance, 500);
  assert.equal(supply.outstandingOrbs, 500);
  assert.equal(supply.reconciled, true);
  await assert.rejects(
    initializeEconomy({ db, seasonId, openingSupply: 501, nowUtc: iso(T0) }),
    /opening_supply_conflict/
  );
});

test('a missing clock anchor fails closed and initialization repairs only an unprocessed clock', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 0 });
  db.sqlite.exec("UPDATE simulation_clock SET last_completed_at = NULL WHERE season_id = 'season-1'");
  const blocked = await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  assert.equal(blocked.daysProcessed, 0);
  assert.equal(blocked.reason, 'clock_not_initialized');
  await initializeEconomy({ db, seasonId, openingSupply: 0, nowUtc: iso(T0) });
  const clock = db.all('SELECT * FROM simulation_clock WHERE season_id = ?', [seasonId])[0];
  assert.equal(clock.last_completed_at, iso(T0));
  const result = await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  assert.equal(result.daysProcessed, 1);
});

test('policy speed and effective-from ordering control later days without rewriting history', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 0, paths: { earner: { wage: 0 } } });
  await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  db.sqlite.prepare(`INSERT INTO policy_versions
    (id, season_id, version, effective_from_day, config_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run('policy-v2', seasonId, 2, 2, policyConfig({ dayLengthHours: 1 }), iso(T0 + DAY));
  db.sqlite.prepare(`INSERT INTO policy_versions
    (id, season_id, version, effective_from_day, config_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run('policy-v3', seasonId, 3, 1, policyConfig({ dayLengthHours: 2 }), iso(T0 + DAY));
  const result = await runScheduledTick({ db, nowUtc: iso(T0 + DAY + HOUR) });
  assert.equal(result.daysProcessed, 1);
  const runs = db.all('SELECT day, policy_version_id FROM engine_runs ORDER BY day');
  assert.deepEqual(runs.map((row) => [row.day, row.policy_version_id]), [[1, 'policy:season-1:1'], [2, 'policy-v2']]);
  const clock = db.all('SELECT * FROM simulation_clock WHERE season_id = ?', [seasonId])[0];
  assert.equal(clock.last_completed_at, iso(T0 + DAY + HOUR));
  assert.throws(() => db.sqlite.exec("UPDATE policy_versions SET config_json = '{}' WHERE id = 'policy-v2'"), /immutable/);
});

test('catch-up is bounded and repeated ticks never duplicate events', async (t) => {
  const { db, seasonId } = await makeEconomy(t);
  addMember(db, seasonId, 'member-1');
  const now = iso(T0 + 5 * DAY);
  const first = await runScheduledTick({ db, nowUtc: now, maxDaysPerTick: 2 });
  assert.equal(first.daysProcessed, 2);
  assert.equal(count(db, 'engine_runs'), 2);
  const second = await runScheduledTick({ db, nowUtc: now, maxDaysPerTick: 2 });
  assert.equal(second.daysProcessed, 2);
  const third = await runScheduledTick({ db, nowUtc: now, maxDaysPerTick: 2 });
  assert.equal(third.daysProcessed, 1);
  const entries = count(db, 'journal_entries');
  const events = count(db, 'engine_events');
  const replay = await runScheduledTick({ db, nowUtc: now });
  assert.equal(replay.daysProcessed, 0);
  assert.equal(count(db, 'journal_entries'), entries);
  assert.equal(count(db, 'engine_events'), events);
  assert.equal(db.all('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])[0].last_completed_day, 5);
});

test('concurrent ticks claim each day once and preserve the supply identity', async (t) => {
  const { db, seasonId } = await makeEconomy(t);
  addMember(db, seasonId, 'member-1');
  const now = iso(T0 + 3 * DAY);
  await Promise.all([runScheduledTick({ db, nowUtc: now }), runScheduledTick({ db, nowUtc: now })]);
  assert.equal(count(db, 'engine_runs'), 3);
  assert.equal(count(db, 'engine_events'), 4, 'opening event plus one wage event per day');
  assert.equal(count(db, 'journal_entries'), 4, 'opening entry plus one wage entry per day');
  assert.equal(db.all('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])[0].last_completed_day, 3);
  assert.equal((await getSupplyProjection(db, seasonId)).reconciled, true);
});

test('a failed completion is recorded and retry does not duplicate posted events', async (t) => {
  const { db, seasonId } = await makeEconomy(t);
  addMember(db, seasonId, 'member-1');
  let injected = false;
  const failingDb = {
    get: db.get.bind(db),
    all: db.all.bind(db),
    async batch(statements) {
      if (!injected && statements.some(({ sql }) => sql.includes('INSERT INTO engine_snapshots'))) {
        injected = true;
        throw new Error('injected snapshot failure');
      }
      return db.batch(statements);
    }
  };
  const failed = await runScheduledTick({ db: failingDb, nowUtc: iso(T0 + DAY) });
  assert.equal(failed.reason, 'season_processing_failed');
  const failedRun = db.all('SELECT * FROM engine_runs WHERE season_id = ?', [seasonId])[0];
  assert.equal(failedRun.status, 'failed');
  assert.match(failedRun.error_message, /injected snapshot failure/);
  assert.equal(db.all('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])[0].last_completed_day, 0);
  const entriesAfterFailure = count(db, 'journal_entries');
  const eventsAfterFailure = count(db, 'engine_events');
  const retry = await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  assert.equal(retry.daysProcessed, 1);
  assert.equal(count(db, 'journal_entries'), entriesAfterFailure);
  assert.equal(count(db, 'engine_events'), eventsAfterFailure);
  assert.equal(db.all('SELECT status FROM engine_runs WHERE season_id = ?', [seasonId])[0].status, 'completed');
  assert.equal(db.all('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])[0].last_completed_day, 1);
});

test('open arrears retry with the original key and settle after funding', async (t) => {
  const { db, seasonId } = await makeEconomy(t, {
    openingSupply: 100,
    paths: { earner: { wage: 0, livingCost: 40 } }
  });
  addMember(db, seasonId, 'member-1');
  const first = await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  assert.equal(first.eventsArrears, 1);
  assert.equal(db.all('SELECT status FROM arrears')[0].status, 'open');
  await postJournalEntry(db, {
    id: 'entry:member-funding',
    seasonId,
    idempotencyKey: 'member-funding:1',
    memo: 'Test funding for arrears retry',
    occurredAt: iso(T0 + DAY),
    lines: [
      { accountId: 'account:member-1:cash', debit: 40, credit: 0 },
      { accountId: 'account:season-1:treasury-cash', debit: 0, credit: 40 }
    ]
  });
  const retry = await runScheduledTick({ db, nowUtc: iso(T0 + DAY + HOUR) });
  assert.equal(retry.arrearsSettled, 1, JSON.stringify(retry));
  const arrears = db.all('SELECT * FROM arrears')[0];
  assert.equal(arrears.status, 'settled');
  assert.ok(arrears.settlement_entry_id);
  const event = db.all('SELECT * FROM engine_events WHERE rule = ?', ['living-cost'])[0];
  assert.equal(event.status, 'posted');
  assert.ok(event.journal_entry_id);
  const entries = count(db, 'journal_entries');
  await runScheduledTick({ db, nowUtc: iso(T0 + DAY + HOUR) });
  assert.equal(count(db, 'journal_entries'), entries);
});

test('treasury wage shortfalls record a city debtor rather than a member debtor', async (t) => {
  const { db, seasonId } = await makeEconomy(t, {
    openingSupply: 0,
    paths: { earner: { wage: 100, livingCost: 0 } }
  });
  addMember(db, seasonId, 'member-1');
  await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  const arrears = db.all('SELECT * FROM arrears')[0];
  assert.equal(arrears.member_id, null);
  assert.equal(arrears.debtor_type, 'city');
  assert.equal(arrears.creditor_type, 'member');
  assert.equal(arrears.creditor_id, 'member-1');
});

test('supply adjustments are role-checked, idempotent, and reconciled', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 1000 });
  addMember(db, seasonId, 'steward-1', { role: 'steward', path: null, cash: false });
  addMember(db, seasonId, 'member-1');
  const actor = { id: 'steward-1', seasonId };
  const issued = await postOrbSupplyAdjustment({
    db, seasonId, actor, type: 'issuance', amount: 100,
    idempotencyKey: 'issue-test', occurredAt: iso(T0)
  });
  assert.equal(issued.status, 'posted');
  const duplicate = await postOrbSupplyAdjustment({
    db, seasonId, actor, type: 'issuance', amount: 100,
    idempotencyKey: 'issue-test', occurredAt: iso(T0)
  });
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(count(db, 'journal_entries'), 2);
  await postOrbSupplyAdjustment({
    db, seasonId, actor, type: 'destruction', amount: 40,
    idempotencyKey: 'destroy-test', occurredAt: iso(T0)
  });
  const supply = await getSupplyProjection(db, seasonId);
  assert.equal(supply.issued, 100);
  assert.equal(supply.destroyed, 40);
  assert.equal(supply.outstandingOrbs, 1060);
  assert.equal(supply.reconciled, true);
  await assert.rejects(
    postOrbSupplyAdjustment({
      db, seasonId, actor: { id: 'member-1', seasonId }, type: 'issuance', amount: 1,
      idempotencyKey: 'forbidden-issue', occurredAt: iso(T0)
    }),
    (error) => error.status === 403
  );
  await assert.rejects(
    postOrbSupplyAdjustment({
      db, seasonId, actor, type: 'destruction', amount: 999999,
      idempotencyKey: 'too-much-destruction', occurredAt: iso(T0)
    }),
    /insufficient_funds/
  );
});

test('concurrent supply destruction cannot overdraw Treasury cash', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 100 });
  addMember(db, seasonId, 'steward-1', { role: 'steward', path: null, cash: false });
  const actor = { id: 'steward-1', seasonId };
  const attempts = await Promise.allSettled([80, 80].map((amount, index) => postOrbSupplyAdjustment({
    db,
    seasonId,
    actor,
    type: 'destruction',
    amount,
    idempotencyKey: `concurrent-destruction-${index}`,
    occurredAt: iso(T0)
  })));
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === 'rejected').length, 1);
  const supply = await getSupplyProjection(db, seasonId);
  assert.equal(supply.outstandingOrbs, 20);
  assert.equal(supply.reconciled, true);
  const treasury = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    'account:season-1:treasury-cash'
  ])[0];
  assert.ok(treasury.debit_total - treasury.credit_total >= 0);
});

test('economy status API is aggregate-only and exposes clock, policy, and supply', async (t) => {
  const { db, seasonId } = await makeEconomy(t, { openingSupply: 100 });
  addMember(db, seasonId, 'test-member-ada');
  const env = { SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: seasonId, DB: db };
  const response = await handleSandboxApi(
    new Request('https://sandbox.local/api/sandbox/economy/status', {
      headers: { 'x-sandbox-test-user': 'test-member-ada' }
    }),
    env,
    {}
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.aggregateOnly, true);
  assert.equal(body.clock.lastCompletedDay, 0);
  assert.equal(body.activePolicy.version, 1);
  assert.equal(body.supply.reconciled, true);
  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes('test-member-ada'));
  assert.ok(!serialized.includes('account:'));
  const direct = await getEconomyStatus(env);
  assert.equal(direct.openArrears.count, 0);
});

test('all active seasons are processed and incomplete member setup is reported', async (t) => {
  const db = blankDb(t);
  for (const seasonId of ['season-1', 'season-2']) {
    await initializeEconomy({ db, seasonId, openingSupply: 0, dayLengthHours: 24, nowUtc: iso(T0) });
  }
  const multi = await runScheduledTick({ db, nowUtc: iso(T0 + DAY) });
  assert.equal(multi.daysProcessed, 2);
  assert.equal(count(db, 'engine_runs'), 2);

  addMember(db, 'season-1', 'broken-member', { path: null, cash: false });
  const broken = await runScheduledTick({ db, nowUtc: iso(T0 + 2 * DAY) });
  assert.equal(broken.daysProcessed, 2, 'complete seasons continue despite one incomplete member');
  assert.equal(broken.memberSetupIssues, 1);
  assert.equal(broken.seasons.find((season) => season.seasonId === 'season-1').memberSetupIssues, 1);
  assert.equal((await getEconomyStatus({ DB: db, SANDBOX_SEASON_ID: 'season-1' })).memberSetupIssues, 1);
});
