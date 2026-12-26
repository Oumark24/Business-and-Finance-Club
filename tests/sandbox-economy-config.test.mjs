import assert from 'node:assert/strict';
import test from 'node:test';

import { initializeEconomy, normalizeEconomyConfig } from '../src/sandbox/server/initialization.js';
import { getEconomyStatus } from '../src/sandbox/server/pulse.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const migrations = ['0001_sandbox_core.sql', '0002_sandbox_economy.sql', '0008_sandbox_engine_reliability.sql'];

function dbForTest(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  return db;
}

test('baseline demand accepts false and defaults to false when omitted', () => {
  assert.equal(normalizeEconomyConfig({ baselineDemandEnabled: false }).baselineDemandEnabled, false);
  assert.equal(normalizeEconomyConfig().baselineDemandEnabled, false);
});

test('baseline demand true is rejected with a clear unsupported-feature error', () => {
  assert.throws(
    () => normalizeEconomyConfig({ baselineDemandEnabled: true }),
    /baselineDemandEnabled=true is not supported: City Market baseline demand is not implemented/
  );
});

test('continuous clock is the default while explicit legacy policies stay fixed', () => {
  const continuous = normalizeEconomyConfig();
  assert.equal(continuous.daysPerRealDay, 3.5);
  assert.equal(continuous.dayLengthHours, 24 / 3.5);

  const legacy = normalizeEconomyConfig({ dayLengthHours: 24 });
  assert.equal(legacy.dayLengthHours, 24);
  assert.equal(legacy.daysPerRealDay, undefined);

  const custom = normalizeEconomyConfig({ daysPerRealDay: 2 });
  assert.equal(custom.daysPerRealDay, 2);
  assert.equal(custom.dayLengthHours, 12);
});

test('initialization cannot create a policy claiming unsupported demand is enabled', async (t) => {
  const db = dbForTest(t);
  await assert.rejects(
    initializeEconomy({
      db,
      seasonId: 'season-1',
      baselineDemandEnabled: true,
      nowUtc: T0
    }),
    /baselineDemandEnabled=true is not supported/
  );
  for (const table of ['seasons', 'accounts', 'policy_versions', 'simulation_clock']) {
    assert.equal(db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n, 0, `${table} must remain untouched`);
  }
});

test('initialization stores the continuous policy and pulse exposes its exact rate', async (t) => {
  const db = dbForTest(t);
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 0, nowUtc: T0 });
  const policy = db.all('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1'])[0];
  const config = JSON.parse(policy.config_json);
  assert.equal(config.daysPerRealDay, 3.5);
  assert.equal(config.dayLengthHours, 24 / 3.5);

  const status = await getEconomyStatus({ DB: db, SANDBOX_SEASON_ID: 'season-1' });
  assert.equal(status.activePolicy.daysPerRealDay, 3.5);
  assert.equal(status.activePolicy.dayLengthHours, 24 / 3.5);

  const nowUtc = new Date(Date.parse(T0) + 24 * 3600 * 1000).toISOString();
  const firstTick = await runScheduledTick({ db, nowUtc });
  assert.equal(firstTick.daysProcessed, 3, 'one real day produces three completed default periods');
  const replay = await runScheduledTick({ db, nowUtc });
  assert.equal(replay.daysProcessed, 0, 'the default continuous clock replays without more days');
});

test('validation does not rewrite historical policy records', (t) => {
  const db = dbForTest(t);
  db.sqlite.prepare('INSERT INTO seasons (id, name, status, opening_supply, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('season-1', 'Historical', 'active', 0, T0);
  db.sqlite.prepare(`INSERT INTO policy_versions
    (id, season_id, version, effective_from_day, config_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run('policy-historical', 'season-1', 1, 0, JSON.stringify({ baselineDemandEnabled: true }), T0);
  const before = db.all('SELECT * FROM policy_versions WHERE id = ?', ['policy-historical'])[0];
  normalizeEconomyConfig({ baselineDemandEnabled: false });
  const after = db.all('SELECT * FROM policy_versions WHERE id = ?', ['policy-historical'])[0];
  assert.deepEqual(after, before);
});
