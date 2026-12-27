import assert from 'node:assert/strict';
import test from 'node:test';

import {
  dueSimulationDays,
  realMillisecondsForSimulationDays,
  simulationDayAtTimestamp
} from '../src/sandbox/domain/economy-clock.js';
import { createDailyEvents } from '../src/sandbox/domain/economic-events.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = Date.parse('2026-12-19T00:00:00.000Z');
const DAY_MS = 24 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

async function postOpeningEntries(db, { openingSupply, memberCash }) {
  await postJournalEntry(db, {
    id: 'entry-opening-issue',
    seasonId: 'season-1',
    idempotencyKey: 'opening-issue-season-1',
    memo: 'Opening supply issuance to Treasury',
    occurredAt: iso(T0),
    lines: [
      { accountId: 'acc-treasury-cash', debit: openingSupply, credit: 0 },
      { accountId: 'acc-orb-control', debit: 0, credit: openingSupply }
    ]
  });
  await postJournalEntry(db, {
    id: 'entry-opening-allocation',
    seasonId: 'season-1',
    idempotencyKey: 'opening-allocation-season-1-member-1',
    memo: 'Member starting allocation',
    occurredAt: iso(T0),
    lines: [
      { accountId: 'acc-member-cash', debit: memberCash, credit: 0 },
      { accountId: 'acc-treasury-cash', debit: 0, credit: memberCash }
    ]
  });
}

function createEconomyDb(t, { wage = 100, livingCost = 50, memberCash = 1000, openingSupply = 2000, daysPerRealDay } = {}) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0002_sandbox_economy.sql', '0008_sandbox_engine_reliability.sql']
  });
  const clockConfig = daysPerRealDay === undefined
    ? { dayLengthHours: 24 }
    : { dayLengthHours: 24 / daysPerRealDay, daysPerRealDay };
  const policyConfig = JSON.stringify({
    ...clockConfig,
    paths: { earner: { wage, livingCost, rent: 0, tax: 0 } }
  });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-1', 'Test Season', 'active', ${openingSupply}, '${iso(T0)}');
    INSERT INTO members (id, alias, created_at) VALUES ('member-1', 'Ada', '${iso(T0)}');
    INSERT INTO memberships (id, member_id, season_id, role)
      VALUES ('mship-1', 'member-1', 'season-1', 'member');
    INSERT INTO member_paths (season_id, member_id, path)
      VALUES ('season-1', 'member-1', 'earner');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category) VALUES
      ('acc-treasury-cash', 'season-1', 'city', 'city-treasury', 'treasury-cash', 'Treasury Cash', 'asset'),
      ('acc-member-cash', 'season-1', 'member', 'member-1', 'member-cash', 'Member Cash', 'asset'),
      ('acc-orb-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Currency Control', 'equity');
    INSERT INTO policy_versions (id, season_id, version, effective_from_day, config_json, created_at)
      VALUES ('policy-1', 'season-1', 1, 0, '${policyConfig}', '${iso(T0)}');
    INSERT INTO simulation_clock (season_id, last_completed_day, last_completed_at, updated_at)
      VALUES ('season-1', 0, '${iso(T0)}', '${iso(T0)}');
  `);
  t.after(() => db.sqlite.close());
  return { db, ready: postOpeningEntries(db, { openingSupply, memberCash }) };
}

async function createReadyDb(t, options) {
  const { db, ready } = createEconomyDb(t, options);
  await ready;
  return db;
}

function count(db, table) {
  return db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
}

function accountBalance(db, accountId) {
  const row = db.all('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    accountId
  ])[0];
  return row ? row.debit_total - row.credit_total : 0;
}

test('dueSimulationDays returns ordered contiguous UTC periods without skipping', () => {
  const days = dueSimulationDays({
    nowUtc: iso(T0 + 3 * DAY_MS),
    lastCompletedAt: iso(T0),
    dayLengthHours: 24
  });
  assert.equal(days.length, 3);
  assert.deepEqual(days.map((day) => day.day), [1, 2, 3]);
  for (let index = 0; index < days.length; index += 1) {
    assert.equal(Date.parse(days[index].endUtc) - Date.parse(days[index].startUtc), DAY_MS);
    if (index > 0) {
      assert.equal(days[index].startUtc, days[index - 1].endUtc, 'periods must be contiguous');
    }
  }
  assert.equal(days[0].startUtc, iso(T0));
  assert.equal(days[2].endUtc, iso(T0 + 3 * DAY_MS));

  const noneDue = dueSimulationDays({
    nowUtc: iso(T0 + DAY_MS - 1),
    lastCompletedAt: iso(T0),
    dayLengthHours: 24
  });
  assert.equal(noneDue.length, 0);
});

test('dueSimulationDays defaults to exact 3.5 simulated days per real day', () => {
  const oneRealDay = dueSimulationDays({ nowUtc: iso(T0 + DAY_MS), lastCompletedAt: iso(T0) });
  assert.equal(oneRealDay.length, 3);

  const twoRealDays = dueSimulationDays({
    nowUtc: iso(T0 + 2 * DAY_MS),
    lastCompletedAt: iso(T0),
    daysPerRealDay: 3.5
  });
  assert.equal(twoRealDays.length, 7);
  assert.equal(twoRealDays[6].endUtc, iso(T0 + 2 * DAY_MS), 'seven periods total exactly two real days');
  for (let index = 1; index < twoRealDays.length; index += 1) {
    assert.equal(twoRealDays[index].startUtc, twoRealDays[index - 1].endUtc);
  }

  const bounded = dueSimulationDays({
    nowUtc: iso(T0 + 2 * DAY_MS),
    lastCompletedAt: iso(T0),
    daysPerRealDay: 3.5,
    maxDays: 3
  });
  assert.deepEqual(bounded, twoRealDays.slice(0, 3), 'bounded catch-up uses the same period boundaries');

  const firstBoundaryMs = 24685714; // exact boundary is 24685714.285... ms
  assert.equal(dueSimulationDays({
    nowUtc: iso(T0 + firstBoundaryMs),
    lastCompletedAt: iso(T0),
    daysPerRealDay: 3.5
  }).length, 0, 'a fractional boundary is not completed early');
  assert.equal(dueSimulationDays({
    nowUtc: iso(T0 + firstBoundaryMs + 1),
    lastCompletedAt: iso(T0),
    daysPerRealDay: 3.5
  }).length, 1);

  const legacy = dueSimulationDays({
    nowUtc: iso(T0 + DAY_MS),
    lastCompletedAt: iso(T0),
    dayLengthHours: 24
  });
  assert.equal(legacy.length, 1, 'an explicit legacy policy is not silently accelerated');
  const fractionalLegacy = dueSimulationDays({
    nowUtc: iso(T0 + DAY_MS),
    lastCompletedAt: iso(T0),
    dayLengthHours: 1 / 3,
    maxDays: 1
  });
  assert.equal(fractionalLegacy[0].endUtc, iso(T0 + 1200000), 'legacy fractional periods keep their original math');
});

test('dueSimulationDays uses UTC storage across New York DST transitions', () => {
  for (const [start, end] of [
    ['2026-03-07T12:00:00.000Z', '2026-03-10T12:00:00.000Z'], // US DST start 2026-03-08
    ['2026-10-31T12:00:00.000Z', '2026-11-03T12:00:00.000Z'] // US DST end 2026-11-01
  ]) {
    const days = dueSimulationDays({ nowUtc: end, lastCompletedAt: start, dayLengthHours: 24 });
    assert.equal(days.length, 3);
    for (const day of days) {
      assert.match(day.startUtc, /Z$/);
      assert.match(day.endUtc, /Z$/);
      assert.equal(Date.parse(day.endUtc) - Date.parse(day.startUtc), DAY_MS, 'days stay 24h in UTC');
    }
  }
});

test('simulation-day conversion preserves the continuous fractional clock', () => {
  const thirtyDays = realMillisecondsForSimulationDays({ days: 30, daysPerRealDay: 3.5 });
  assert.equal(thirtyDays, 740571429n);
  assert.equal(realMillisecondsForSimulationDays({ days: 30, dayLengthHours: 24 }), 30n * BigInt(DAY_MS));
  // A continuous rate is authoritative when a compatibility dayLengthHours
  // projection is also serialized in a policy.
  assert.equal(
    realMillisecondsForSimulationDays({ days: 1, daysPerRealDay: 3.5, dayLengthHours: 24 }),
    24685715n
  );

  assert.equal(simulationDayAtTimestamp({
    timestamp: iso(T0), lastCompletedAt: iso(T0), lastCompletedDay: 0, daysPerRealDay: 3.5
  }), 0);
  assert.equal(simulationDayAtTimestamp({
    timestamp: iso(T0 + DAY_MS), lastCompletedAt: iso(T0), lastCompletedDay: 0, daysPerRealDay: 3.5
  }), 3);
  assert.equal(simulationDayAtTimestamp({
    timestamp: iso(T0 + 2 * DAY_MS), lastCompletedAt: iso(T0), lastCompletedDay: 0, daysPerRealDay: 3.5
  }), 7);
  assert.equal(simulationDayAtTimestamp({
    timestamp: iso(T0 + 24685714), lastCompletedAt: iso(T0), lastCompletedDay: 0, daysPerRealDay: 3.5
  }), 0, 'the fractional half-day is not rounded away');
  assert.equal(simulationDayAtTimestamp({
    timestamp: iso(T0 + 24685715), lastCompletedAt: iso(T0), lastCompletedDay: 0, daysPerRealDay: 3.5
  }), 1);
});

test('createDailyEvents returns deterministic ordered events with derived keys', () => {
  const events = createDailyEvents({
    season: { id: 'season-1', accounts: { treasuryCash: 'acc-treasury-cash' } },
    policyVersion: {
      id: 'policy-1',
      config: { paths: { earner: { wage: 100, livingCost: 50, rent: 7, tax: 3 } } }
    },
    day: 2,
    members: [{ id: 'member-1', path: 'earner', cashAccountId: 'acc-member-cash' }]
  });
  assert.deepEqual(
    events.map((event) => event.key),
    [
      'season-1:day:2:wage:member-1',
      'season-1:day:2:living-cost:member-1',
      'season-1:day:2:rent:member-1',
      'season-1:day:2:tax:member-1'
    ]
  );
  const wage = events[0];
  assert.equal(wage.debitAccountId, 'acc-member-cash', 'wage pays the member');
  assert.equal(wage.creditAccountId, 'acc-treasury-cash');
  const livingCost = events[1];
  assert.equal(livingCost.creditAccountId, 'acc-member-cash', 'living cost is paid by the member');
  assert.equal(livingCost.debitAccountId, 'acc-treasury-cash');
  assert.equal(livingCost.amount, 50);

  const replay = createDailyEvents({
    season: { id: 'season-1', accounts: { treasuryCash: 'acc-treasury-cash' } },
    policyVersion: {
      id: 'policy-1',
      config: { paths: { earner: { wage: 100, livingCost: 50, rent: 7, tax: 3 } } }
    },
    day: 2,
    members: [{ id: 'member-1', path: 'earner', cashAccountId: 'acc-member-cash' }]
  });
  assert.deepEqual(replay, events, 'event creation must be deterministic');

  assert.throws(() =>
    createDailyEvents({
      season: { id: 'season-1', accounts: { treasuryCash: 'acc-treasury-cash' } },
      policyVersion: { id: 'policy-1', config: { paths: {} } },
      day: 1,
      members: [{ id: 'member-1', path: 'unknown', cashAccountId: 'acc-member-cash' }]
    })
  );
});

test('runScheduledTick catches up fourteen missed days exactly once', async (t) => {
  const db = await createReadyDb(t);
  const nowUtc = iso(T0 + 14 * DAY_MS);
  const result = await runScheduledTick({ db, nowUtc });
  assert.equal(result.daysProcessed, 14);

  assert.equal(count(db, 'engine_runs'), 14);
  const runDays = db.all('SELECT DISTINCT day FROM engine_runs ORDER BY day').map((row) => row.day);
  assert.deepEqual(runDays, Array.from({ length: 14 }, (_, index) => index + 1));

  const wageEvents = db.all("SELECT * FROM engine_events WHERE rule = 'wage'");
  assert.equal(wageEvents.length, 14);
  assert.equal(new Set(wageEvents.map((event) => event.day)).size, 14, '14 unique day keys');
  assert.equal(count(db, 'engine_events'), 28, 'wage + living-cost per day');
  assert.equal(count(db, 'journal_entries'), 2 + 28, 'two opening entries plus daily postings');

  const clock = db.all('SELECT * FROM simulation_clock WHERE season_id = ?', ['season-1'])[0];
  assert.equal(clock.last_completed_day, 14);
  assert.equal(clock.last_completed_at, nowUtc);

  // Replaying the same tick is a no-op.
  const again = await runScheduledTick({ db, nowUtc });
  assert.equal(again.daysProcessed, 0);
  assert.equal(count(db, 'engine_events'), 28);
  assert.equal(count(db, 'journal_entries'), 30);
});

test('3.5x catch-up is bounded and idempotent across clock replay', async (t) => {
  const db = await createReadyDb(t, { daysPerRealDay: 3.5 });
  const nowUtc = iso(T0 + 2 * DAY_MS);
  const first = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 3 });
  assert.equal(first.daysProcessed, 3);
  const second = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 4 });
  assert.equal(second.daysProcessed, 4);

  const clock = db.all('SELECT * FROM simulation_clock WHERE season_id = ?', ['season-1'])[0];
  assert.equal(clock.last_completed_day, 7);
  assert.equal(clock.last_completed_at, nowUtc);
  assert.deepEqual(
    db.all('SELECT day FROM engine_runs ORDER BY day').map((row) => row.day),
    Array.from({ length: 7 }, (_, index) => index + 1)
  );

  const entries = count(db, 'journal_entries');
  const events = count(db, 'engine_events');
  const replay = await runScheduledTick({ db, nowUtc });
  assert.equal(replay.daysProcessed, 0);
  assert.equal(count(db, 'journal_entries'), entries);
  assert.equal(count(db, 'engine_events'), events);

  // Replaying from the original anchor must reconstruct the same fractional
  // period boundaries and reconcile completed runs without posting again.
  db.sqlite.exec(
    "UPDATE simulation_clock SET last_completed_day = 0, last_completed_at = '2026-12-19T00:00:00.000Z' WHERE season_id = 'season-1'"
  );
  const lostClockReplay = await runScheduledTick({ db, nowUtc });
  assert.equal(lostClockReplay.daysProcessed, 7);
  assert.equal(count(db, 'journal_entries'), entries);
  assert.equal(count(db, 'engine_events'), events);
  assert.equal(count(db, 'engine_runs'), 7);
  const repairedClock = db.all('SELECT * FROM simulation_clock WHERE season_id = ?', ['season-1'])[0];
  assert.equal(repairedClock.last_completed_day, 7);
  assert.equal(repairedClock.last_completed_at, nowUtc);
});

test('replaying a completed day after a lost clock update posts no duplicates', async (t) => {
  const db = await createReadyDb(t);
  const nowUtc = iso(T0 + DAY_MS);
  await runScheduledTick({ db, nowUtc });
  const entriesAfterFirstRun = count(db, 'journal_entries');
  const eventsAfterFirstRun = count(db, 'engine_events');

  // Simulate a crash between posting and advancing the clock.
  db.sqlite.exec(
    "UPDATE simulation_clock SET last_completed_day = 0, last_completed_at = '2026-12-19T00:00:00.000Z' WHERE season_id = 'season-1'"
  );
  const replay = await runScheduledTick({ db, nowUtc });
  assert.equal(replay.daysProcessed, 1);
  assert.equal(count(db, 'journal_entries'), entriesAfterFirstRun, 'no duplicate journal entries');
  assert.equal(count(db, 'engine_events'), eventsAfterFirstRun, 'no duplicate engine events');
  assert.equal(count(db, 'engine_runs'), 1, 'no duplicate run records');
  const statuses = db.all('SELECT DISTINCT status FROM engine_events').map((row) => row.status);
  assert.deepEqual(statuses, ['posted']);
});

test('policy changes apply only after the current day boundary', async (t) => {
  const db = await createReadyDb(t);
  await runScheduledTick({ db, nowUtc: iso(T0 + DAY_MS) });

  const configV2 = JSON.stringify({
    dayLengthHours: 24,
    paths: { earner: { wage: 200, livingCost: 50, rent: 0, tax: 0 } }
  });
  db.sqlite.exec(`
    INSERT INTO policy_versions (id, season_id, version, effective_from_day, config_json, created_at)
      VALUES ('policy-2', 'season-1', 2, 2, '${configV2}', '${iso(T0 + DAY_MS)}');
  `);
  await runScheduledTick({ db, nowUtc: iso(T0 + 2 * DAY_MS) });

  const runs = db.all('SELECT day, policy_version_id FROM engine_runs ORDER BY day');
  assert.deepEqual(
    runs.map((run) => [run.day, run.policy_version_id]),
    [
      [1, 'policy-1'],
      [2, 'policy-2']
    ]
  );
  const wageAmounts = db.all(`
    SELECT je.id, jl.debit
      FROM journal_entries je JOIN journal_lines jl ON jl.entry_id = je.id
     WHERE je.idempotency_key LIKE '%:wage:%' AND jl.debit > 0
       AND jl.account_id = 'acc-member-cash'
     ORDER BY je.idempotency_key
  `);
  assert.deepEqual(
    wageAmounts.map((row) => row.debit),
    [100, 200],
    'day 1 keeps policy v1 member wage; day 2 uses policy v2'
  );
  const cityWageAmounts = db.all(`
    SELECT jl.debit
      FROM journal_entries je
      JOIN journal_lines jl ON jl.entry_id = je.id
      JOIN accounts a ON a.id = jl.account_id
     WHERE je.idempotency_key LIKE '%:wage:%'
       AND a.owner_type = 'city' AND a.code = 'operating-expenses'
     ORDER BY je.idempotency_key
  `);
  assert.deepEqual(cityWageAmounts.map((row) => row.debit), [100, 200],
    'each wage also records the equal city expense side');
});

test('keeps issuance destruction and circulation identity reconciled', async (t) => {
  const db = await createReadyDb(t);
  await runScheduledTick({ db, nowUtc: iso(T0 + 3 * DAY_MS) });

  const supplyIdentity = async () => {
    const season = db.all('SELECT opening_supply FROM seasons WHERE id = ?', ['season-1'])[0];
    const issued = db.all(
      "SELECT COALESCE(SUM(amount), 0) AS n FROM engine_events WHERE event_type = 'issuance'"
    )[0].n;
    const destroyed = db.all(
      "SELECT COALESCE(SUM(amount), 0) AS n FROM engine_events WHERE event_type = 'destruction'"
    )[0].n;
    const control = db.all(
      "SELECT debit_total, credit_total FROM balance_cache WHERE account_id = 'acc-orb-control'"
    )[0];
    const outstanding = control.credit_total - control.debit_total;
    return { opening: season.opening_supply, issued, destroyed, outstanding };
  };

  let identity = await supplyIdentity();
  assert.equal(
    identity.outstanding,
    identity.opening + identity.issued - identity.destroyed,
    'ending = opening + issuance - destruction'
  );
  assert.equal(identity.outstanding, 2000);
  // All daily events are transfers: total cash is conserved.
  assert.equal(accountBalance(db, 'acc-member-cash') + accountBalance(db, 'acc-treasury-cash'), 2000);

  // An audited destruction of city-held Orbs is recorded as an engine event.
  await postJournalEntry(db, {
    id: 'entry-destruction-100',
    seasonId: 'season-1',
    idempotencyKey: 'destruction-season-1-100',
    memo: 'Audited destruction of Treasury-held Orbs',
    occurredAt: iso(T0 + 3 * DAY_MS),
    lines: [
      { accountId: 'acc-orb-control', debit: 100, credit: 0 },
      { accountId: 'acc-treasury-cash', debit: 0, credit: 100 }
    ]
  });
  db.sqlite.exec(`
    INSERT INTO engine_events (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount, status, journal_entry_id, created_at)
      VALUES ('event-destruction-100', 'season-1', 3, 'audited-destruction', 'city-treasury',
              'destruction-season-1-100', 'destruction', 100, 'posted', 'entry-destruction-100', '${iso(T0 + 3 * DAY_MS)}');
  `);

  identity = await supplyIdentity();
  assert.equal(identity.outstanding, 1900);
  assert.equal(
    identity.outstanding,
    identity.opening + identity.issued - identity.destroyed,
    'supply identity still reconciles after destruction'
  );
});

test('shortfalls create visible arrears instead of negative balances', async (t) => {
  const db = await createReadyDb(t, { wage: 0, livingCost: 40, memberCash: 30 });
  const result = await runScheduledTick({ db, nowUtc: iso(T0 + DAY_MS) });
  assert.equal(result.daysProcessed, 1);
  assert.equal(result.eventsArrears, 1);

  const arrears = db.all('SELECT * FROM arrears');
  assert.equal(arrears.length, 1);
  assert.equal(arrears[0].amount, 40);
  assert.equal(arrears[0].status, 'open');
  assert.equal(arrears[0].member_id, 'member-1');

  const events = db.all('SELECT * FROM engine_events');
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'arrears');
  assert.equal(events[0].journal_entry_id, null, 'shortfall is not posted as a journal entry');

  assert.equal(accountBalance(db, 'acc-member-cash'), 30, 'balance never goes negative');
  assert.equal(count(db, 'journal_entries'), 2, 'only the opening entries exist');
});
