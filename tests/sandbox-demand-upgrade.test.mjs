import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { createEconomyPolicy } from '../src/sandbox/server/policy.js';
import { getPolicyForDay } from '../src/sandbox/server/scheduled.js';
import { processBusinessDay } from '../src/sandbox/server/business-operations-service.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { createVenture, recordRestock } from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';

const SEASON = 'season-old';
const UPGRADE = '0048_sandbox_funded_demand_upgrade.sql';
const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-20T00:00:00.000Z';
const T2 = '2026-12-21T00:00:00.000Z';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const beforeUpgrade = migrations.filter((file) => file < UPGRADE);

async function oldEconomy(t) {
  const db = createNodeSqliteDb({ migrations: beforeUpgrade });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: SEASON, openingSupply: 100000,
    baselineDemandEnabled: false, nowUtc: T0
  });
  return db;
}

function applyUpgrade(db) {
  db.sqlite.exec(loadMigration(UPGRADE));
}

async function addMember(db, id, role = 'member') {
  db.sqlite.prepare('INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)').run(id, id, T0);
  db.sqlite.prepare("INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, 'active')")
    .run(`membership:${id}`, id, SEASON, role);
  return { id, role, seasonId: SEASON };
}

async function fundVenture(db, ventureId) {
  const cash = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ? AND code = 'cash'", [SEASON, ventureId]);
  const capital = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ? AND code = 'contributed-capital'", [SEASON, ventureId]);
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [SEASON]);
  const allocation = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:demand-upgrade-fund:${ventureId}`, seasonId: SEASON,
    idempotencyKey: `demand-upgrade-fund:${ventureId}`, memo: 'Demand upgrade fixture funding', occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Venture funding', debit: 100000, credit: 0 },
      { accountId: capital.id, description: 'Venture capital', debit: 0, credit: 100000 },
      { accountId: allocation.id, description: 'Treasury allocation', debit: 100000, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: 100000 }
    ]
  });
}

async function makeVenture(db) {
  const actor = await addMember(db, 'owner');
  const created = await createVenture({
    db, actor,
    input: {
      seasonId: SEASON, name: 'Upgrade Cafe', sector: 'food', borough: 'queens',
      offer: 'Coffee', price: 10, unitCost: 1, operatingCosts: 0, status: 'active'
    },
    idempotencyKey: 'demand-upgrade-venture', occurredAt: T0
  });
  const ventureId = created.ventureId;
  await fundVenture(db, ventureId);
  await recordRestock({
    db, actor, ventureId, amount: 200, inputMoneyScale: 'orbs',
    idempotencyKey: 'demand-upgrade-restock', seasonId: SEASON, occurredAt: T0
  });
  return { actor, ventureId };
}

test('migration upgrades only the legacy default and preserves history on replay', async (t) => {
  const db = await oldEconomy(t);
  const before = await db.get('SELECT * FROM policy_versions WHERE season_id = ? AND version = 1', [SEASON]);
  const entriesBefore = (await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n;
  applyUpgrade(db);
  const policies = await db.all('SELECT * FROM policy_versions WHERE season_id = ? ORDER BY version', [SEASON]);
  assert.equal(policies.length, 2);
  assert.equal(policies[0].config_json, before.config_json);
  assert.equal(policies[1].effective_from_day, 1);
  assert.equal(JSON.parse(policies[1].config_json).baselineDemandEnabled, true);
  assert.equal((await getPolicyForDay(db, SEASON, 0)).id, before.id);
  assert.equal((await getPolicyForDay(db, SEASON, 1)).id, policies[1].id);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM steward_actions WHERE season_id = ? AND action = 'economic_policy_created'", [SEASON])).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, entriesBefore);
  const policyCount = policies.length;
  const auditCount = (await db.get('SELECT COUNT(*) AS n FROM steward_actions')).n;
  applyUpgrade(db);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', [SEASON])).n, policyCount);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM steward_actions')).n, auditCount);
});

test('upgraded demand starts on its effective simulated day with real sales', async (t) => {
  const db = await oldEconomy(t);
  db.sqlite.prepare('UPDATE simulation_clock SET last_completed_day = 1, last_completed_at = ?, updated_at = ? WHERE season_id = ?')
    .run(T1, T1, SEASON);
  applyUpgrade(db);
  const { ventureId } = await makeVenture(db);
  const oldPolicy = await getPolicyForDay(db, SEASON, 1);
  assert.equal(JSON.parse(oldPolicy.config_json).baselineDemandEnabled, false);
  await processBusinessDay({ db, seasonId: SEASON, day: 1, occurredAt: T1, policy: oldPolicy });
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM venture_sales WHERE venture_id = ?', [ventureId])).n, 0);
  const newPolicy = await getPolicyForDay(db, SEASON, 2);
  assert.equal(JSON.parse(newPolicy.config_json).baselineDemandEnabled, true);
  await processBusinessDay({ db, seasonId: SEASON, day: 2, occurredAt: T2, policy: newPolicy });
  assert.ok((await db.get('SELECT COUNT(*) AS n FROM venture_sales WHERE venture_id = ?', [ventureId])).n > 0);
});

test('later demand overrides survive upgrade and explicit true creates a new version', async (t) => {
  const db = await oldEconomy(t);
  const steward = await addMember(db, 'steward', 'steward');
  const first = await db.get('SELECT * FROM policy_versions WHERE season_id = ? AND version = 1', [SEASON]);
  await createEconomyPolicy({
    db, seasonId: SEASON, actor: steward,
    config: { ...JSON.parse(first.config_json), baselineDemandEnabled: false },
    effectiveFromDay: 1, occurredAt: T1, idempotencyKey: 'intentional-demand-off', inputMoneyScale: 'storage'
  });
  applyUpgrade(db);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', [SEASON])).n, 2);
  assert.equal(JSON.parse((await getPolicyForDay(db, SEASON, 1)).config_json).baselineDemandEnabled, false);
  const routine = await initializeEconomy({ db, seasonId: SEASON, openingSupply: 100000, nowUtc: T2 });
  assert.equal(routine.demandUpgradePolicyVersionId, undefined);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', [SEASON])).n, 2);

  db.sqlite.prepare('UPDATE simulation_clock SET last_completed_day = 1, last_completed_at = ?, updated_at = ? WHERE season_id = ?')
    .run(T1, T1, SEASON);
  const explicit = await initializeEconomy({
    db, seasonId: SEASON, openingSupply: 100000, baselineDemandEnabled: true, nowUtc: T2
  });
  assert.equal(explicit.demandUpgradePolicyVersionId, `policy:${SEASON}:3`);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', [SEASON])).n, 3);
  assert.equal(JSON.parse((await getPolicyForDay(db, SEASON, 1)).config_json).baselineDemandEnabled, false);
  assert.equal(JSON.parse((await getPolicyForDay(db, SEASON, 2)).config_json).baselineDemandEnabled, true);
  assert.equal((await db.get('SELECT config_json FROM policy_versions WHERE id = ?', [first.id])).config_json, first.config_json);
});

test('initialization fallback upgrades once without rewriting the old policy', async (t) => {
  const db = await oldEconomy(t);
  const first = await db.get('SELECT * FROM policy_versions WHERE season_id = ? AND version = 1', [SEASON]);
  const result = await initializeEconomy({ db, seasonId: SEASON, openingSupply: 100000, nowUtc: T1 });
  assert.equal(result.demandUpgradePolicyVersionId, `policy:${SEASON}:2`);
  const policies = await db.all('SELECT * FROM policy_versions WHERE season_id = ? ORDER BY version', [SEASON]);
  assert.equal(policies.length, 2);
  assert.equal(policies[0].config_json, first.config_json);
  assert.equal(JSON.parse(policies[1].config_json).baselineDemandEnabled, true);
  const policyCount = policies.length;
  const auditCount = (await db.get('SELECT COUNT(*) AS n FROM steward_actions')).n;
  const replay = await initializeEconomy({ db, seasonId: SEASON, openingSupply: 100000, nowUtc: T2 });
  assert.equal(replay.demandUpgradePolicyVersionId, undefined);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM policy_versions WHERE season_id = ?', [SEASON])).n, policyCount);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM steward_actions')).n, auditCount);
});
