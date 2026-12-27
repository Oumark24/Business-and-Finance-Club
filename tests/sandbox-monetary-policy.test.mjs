import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { getMonetaryPolicyStatus, runMonetaryPolicyDay } from '../src/sandbox/server/monetary-service.js';
import { createEconomyPolicy } from '../src/sandbox/server/policy.js';
import { postOrbSupplyAdjustment } from '../src/sandbox/server/supply.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T01:00:00.000Z';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql') && file <= '0016_sandbox_fractional_orbs.sql')
  .sort();

function database(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  return db;
}

async function season(db, seasonId = 'season-1', openingSupply = 1000) {
  await initializeEconomy({
    db,
    seasonId,
    openingSupply,
    nowUtc: T0,
    monetaryPolicy: {
      monetaryPolicyIntervalDays: 1,
      inflationThresholdBps: 500,
      slowdownThresholdBps: -500,
      rateStepBps: 100,
      supplyStepBps: 100
    }
  });
  const row = await db.get('SELECT * FROM policy_versions WHERE season_id = ? AND version = 1', [seasonId]);
  return row;
}

function observedPolicy(row, observations = {}) {
  return {
    ...row,
    config: { ...JSON.parse(row.config_json), ...observations }
  };
}

function actionCount(db, seasonId) {
  return db.get(
    "SELECT COUNT(*) AS n FROM steward_actions WHERE season_id = ? AND action = 'monetary_policy_action_requested'",
    [seasonId]
  ).n;
}

function supplyEventCount(db, seasonId) {
  return db.get(
    "SELECT COUNT(*) AS n FROM engine_events WHERE season_id = ? AND rule = 'audited-destruction'",
    [seasonId]
  ).n;
}

test('price inflation uses the opening day-zero baseline and exact replay is duplicate', async (t) => {
  const db = database(t);
  const initial = await season(db);
  const policy = observedPolicy(initial, { priceIndexBps: 11000, baselinePriceIndexBps: 10000 });
  const input = { db, seasonId: 'season-1', day: 1, occurredAt: T1, policy };

  const first = await runMonetaryPolicyDay(input);
  assert.equal(first.status, 'posted', JSON.stringify(first));
  assert.equal(first.inflationBps, 1000);
  assert.equal(first.priceInflationBps, 1000);
  assert.equal(first.supplyGrowthBps, 0);
  assert.equal(first.moneySupplyGrowthBps, 0);
  assert.equal(first.policyBasis, 'price_inflation');
  assert.equal(first.type, 'destruction');
  assert.equal(first.amount, 1000);
  assert.equal(first.toRate, 600);
  assert.equal(actionCount(db, 'season-1'), 1);
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 2);
  const ratePolicy = await db.get("SELECT config_json FROM policy_versions WHERE season_id = 'season-1' AND version = 2");
  assert.equal(JSON.parse(ratePolicy.config_json).priceIndexBps, undefined);

  const replay = await runMonetaryPolicyDay(input);
  assert.equal(replay.status, 'duplicate', JSON.stringify(replay));
  assert.equal(actionCount(db, 'season-1'), 1);
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 2);
});

test('zero opening supply is a valid day-zero baseline for a rate-only action', async (t) => {
  const db = database(t);
  const initial = await season(db, 'season-1', 0);
  const policy = observedPolicy(initial, { priceIndexBps: 11000, baselinePriceIndexBps: 10000 });
  const input = { db, seasonId: 'season-1', day: 1, occurredAt: T1, policy };
  const first = await runMonetaryPolicyDay(input);
  assert.equal(first.status, 'posted', JSON.stringify(first));
  assert.equal(first.amount, 0);
  assert.equal(first.supplyStatus, 'not_required');
  assert.equal(first.toRate, 600);
  assert.equal(supplyEventCount(db, 'season-1'), 0);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 2);
  const replay = await runMonetaryPolicyDay(input);
  assert.equal(replay.status, 'duplicate', JSON.stringify(replay));
});

test('money-supply growth is separate and cannot substitute for price inflation', async (t) => {
  const db = database(t);
  const initial = await season(db);
  const policy = observedPolicy(initial, { priceIndexBps: 10000, baselinePriceIndexBps: 10000 });
  await postOrbSupplyAdjustment({
    db,
    seasonId: 'season-1',
    actor: { id: 'system' },
    type: 'issuance',
    amount: 10000,
    idempotencyKey: 'test-supply-growth',
    occurredAt: T1,
    day: 1,
    policyVersionId: initial.id,
    inputMoneyScale: 'storage',
    internal: true
  });

  const result = await runMonetaryPolicyDay({
    db, seasonId: 'season-1', day: 1, occurredAt: T1, policy
  });
  assert.equal(result.status, 'skipped', JSON.stringify(result));
  assert.equal(result.reason, 'within_thresholds');
  assert.equal(result.inflationBps, 0);
  assert.equal(result.supplyGrowthBps, 1000);
  assert.equal(actionCount(db, 'season-1'), 0);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 1);
});

test('current venture prices are not treated as historical inflation without a recorded index baseline', async (t) => {
  const db = database(t);
  const initial = await season(db);
  db.sqlite.exec(`
    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
      VALUES ('venture-price-only', 'season-1', 'Price Only', 'food', 'queens', 'Coffee',
              200, 100, 0, 'active', '${T0}');
  `);
  const result = await runMonetaryPolicyDay({
    db, seasonId: 'season-1', day: 1, occurredAt: T1, policy: initial
  });
  assert.equal(result.status, 'skipped', JSON.stringify(result));
  assert.equal(result.reason, 'price_index_unavailable');
  assert.equal(result.inflationBps, null);
  assert.equal(result.supplyGrowthBps, 0);
  assert.equal(actionCount(db, 'season-1'), 0);
});

test('demand slowdown can ease policy independently of supply growth', async (t) => {
  const db = database(t);
  const initial = await season(db);
  const policy = observedPolicy(initial, { priceIndexBps: 10000, baselinePriceIndexBps: 10000 });
  const result = await runMonetaryPolicyDay({
    db,
    seasonId: 'season-1',
    day: 1,
    occurredAt: T1,
    policy,
    demand: { growthBps: -600 }
  });
  assert.equal(result.status, 'posted', JSON.stringify(result));
  assert.equal(result.type, 'issuance');
  assert.equal(result.toRate, 400);
  assert.equal(result.inflationBps, 0);
  assert.equal(result.demandGrowthBps, -600);
  assert.equal(result.policyBasis, 'demand');
});

test('recorded price-index observations drive policy with transparent baseline days', async (t) => {
  const db = database(t);
  const initial = await season(db);
  await db.batch([
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: ['observation:baseline', JSON.stringify({ day: 0, priceIndexBps: 10000 }), T0]
    },
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: ['observation:current', JSON.stringify({ day: 1, priceIndexBps: 11000 }), T1]
    }
  ]);
  const result = await runMonetaryPolicyDay({
    db, seasonId: 'season-1', day: 1, occurredAt: T1, policy: initial
  });
  assert.equal(result.status, 'posted', JSON.stringify(result));
  assert.equal(result.inflationBps, 1000);
  assert.equal(result.priceIndex.valueBps, 11000);
  assert.equal(result.priceIndex.baselineValueBps, 10000);
  assert.equal(result.priceIndex.day, 1);
  assert.equal(result.priceIndex.baselineDay, 0);
  assert.equal(result.priceIndex.source, 'price_index');
});

test('a failed rate write resumes without duplicating supply and changed payloads conflict', async (t) => {
  const db = database(t);
  const initial = await season(db);
  const policy = observedPolicy(initial, { priceIndexBps: 11000, baselinePriceIndexBps: 10000 });
  const originalBatch = db.batch;
  let failRate = true;
  db.batch = async (statements) => {
    if (failRate && statements.some((statement) => statement.sql.includes('INSERT INTO policy_versions'))) {
      failRate = false;
      throw new Error('injected_rate_failure');
    }
    return originalBatch(statements);
  };
  const input = { db, seasonId: 'season-1', day: 1, occurredAt: T1, policy };

  await assert.rejects(runMonetaryPolicyDay(input), (error) => {
    assert.equal(error.message, 'injected_rate_failure');
    assert.equal(error.failedComponent, 'rate');
    return true;
  });
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 1);

  const resumed = await runMonetaryPolicyDay(input);
  assert.equal(resumed.status, 'posted', JSON.stringify(resumed));
  assert.equal(resumed.supplyStatus, 'duplicate');
  assert.equal(resumed.rateStatus, 'posted');
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 2);

  const replay = await runMonetaryPolicyDay(input);
  assert.equal(replay.status, 'duplicate', JSON.stringify(replay));
  await assert.rejects(
    runMonetaryPolicyDay({ ...input, priceIndexBps: 12000 }),
    /idempotency_conflict/
  );
});

test('scheduler retries a partial monetary action without advancing a failed day', async (t) => {
  const db = database(t);
  await season(db);
  await db.batch([
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES ('scheduler-observation:base', 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: [JSON.stringify({ day: 0, priceIndexBps: 10000 }), T0]
    },
    {
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES ('scheduler-observation:current', 'season-1', 'system', 'price_index_observation', ?, ?)`,
      params: [JSON.stringify({ day: 1, priceIndexBps: 11000 }), T1]
    }
  ]);
  const originalBatch = db.batch;
  let failRate = true;
  db.batch = async (statements) => {
    if (failRate && statements.some((statement) => statement.sql.includes('INSERT INTO policy_versions'))) {
      failRate = false;
      throw new Error('injected_scheduler_rate_failure');
    }
    return originalBatch(statements);
  };
  const nowUtc = '2026-12-20T00:00:00.000Z';
  const failed = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(failed.daysProcessed, 0, JSON.stringify(failed));
  assert.match(failed.seasons[0]?.failure?.message ?? '', /injected_scheduler_rate_failure/);
  assert.equal(db.get("SELECT last_completed_day FROM simulation_clock WHERE season_id = 'season-1'").last_completed_day, 0);

  const resumed = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(resumed.daysProcessed, 1, JSON.stringify(resumed));
  assert.equal(resumed.seasons[0]?.failure ?? null, null);
  assert.equal(db.get("SELECT last_completed_day FROM simulation_clock WHERE season_id = 'season-1'").last_completed_day, 1);
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = 'season-1'").n, 2);
});

test('policy status is bounded to the simulation day rather than a future version', async (t) => {
  const db = database(t);
  await season(db);
  const futureInput = {
    db,
    seasonId: 'season-1',
    actor: { id: 'system' },
    config: { loanAprBps: 700 },
    effectiveFromDay: 10,
    occurredAt: T1,
    idempotencyKey: 'future-policy',
    inputMoneyScale: 'storage',
    internal: true
  };
  await createEconomyPolicy({ ...futureInput, config: { loanAprBps: 600 }, effectiveFromDay: 1, idempotencyKey: 'current-policy' });
  await createEconomyPolicy(futureInput);
  const initialStatus = await getMonetaryPolicyStatus({ db, seasonId: 'season-1' });
  assert.equal(initialStatus.policy.version, 1);
  assert.equal(initialStatus.policy.loanAprBps, 500);

  db.sqlite.exec("UPDATE simulation_clock SET last_completed_day = 1, last_completed_at = '2026-12-19T01:00:00.000Z' WHERE season_id = 'season-1'");
  const currentStatus = await getMonetaryPolicyStatus({ db, seasonId: 'season-1' });
  assert.equal(currentStatus.policy.version, 2);
  assert.equal(currentStatus.policy.loanAprBps, 600);
  assert.notEqual(currentStatus.policy.effectiveFromDay, 10);
});

test('policy idempotency is season/actor scoped and payload changes fail closed', async (t) => {
  const db = database(t);
  await season(db, 'season-1');
  await season(db, 'season-2');
  const input = {
    db,
    seasonId: 'season-1',
    actor: { id: 'actor-a' },
    config: { loanAprBps: 600 },
    effectiveFromDay: 1,
    occurredAt: T1,
    idempotencyKey: 'shared-policy-key',
    inputMoneyScale: 'storage',
    internal: true
  };
  const first = await createEconomyPolicy(input);
  assert.equal(first.status, 'posted');
  const otherSeason = await createEconomyPolicy({ ...input, seasonId: 'season-2' });
  assert.equal(otherSeason.status, 'posted');
  const otherActor = await createEconomyPolicy({ ...input, actor: { id: 'actor-b' } });
  assert.equal(otherActor.status, 'posted');
  const duplicate = await createEconomyPolicy(input);
  assert.equal(duplicate.status, 'duplicate');
  await assert.rejects(
    createEconomyPolicy({ ...input, config: { loanAprBps: 700 } }),
    /idempotency_conflict/
  );
});

test('automatic action keys do not replay across seasons', async (t) => {
  const db = database(t);
  const firstPolicy = observedPolicy(await season(db, 'season-1'), {
    priceIndexBps: 11000, baselinePriceIndexBps: 10000
  });
  const secondPolicy = observedPolicy(await season(db, 'season-2'), {
    priceIndexBps: 11000, baselinePriceIndexBps: 10000
  });
  const first = await runMonetaryPolicyDay({
    db, seasonId: 'season-1', day: 1, occurredAt: T1, policy: firstPolicy
  });
  const second = await runMonetaryPolicyDay({
    db, seasonId: 'season-2', day: 1, occurredAt: T1, policy: secondPolicy
  });
  assert.equal(first.status, 'posted', JSON.stringify(first));
  assert.equal(second.status, 'posted', JSON.stringify(second));
  assert.notEqual(first.key, second.key);
  assert.equal(supplyEventCount(db, 'season-1'), 1);
  assert.equal(supplyEventCount(db, 'season-2'), 1);
});
