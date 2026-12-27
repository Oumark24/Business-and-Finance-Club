import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { ensureBackgroundPopulation } from '../src/sandbox/server/resident-service.js';
import {
  allocateBackgroundLabor,
  backgroundLaborWeights,
  getBackgroundHousehold,
  recordBackgroundWage
} from '../src/sandbox/server/background-population-service.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { processBusinessDay, purchaseVentureInvestment } from '../src/sandbox/server/business-operations-service.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import {
  createVenture,
  recordRestock,
  ventureAccounts
} from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fundFromTreasury(db, { accountId, equityAccountId, amount, key }) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const allocation = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: 'season-1',
    idempotencyKey: key,
    memo: `Treasury allocation ${key}`,
    occurredAt: T0,
    lines: [
      { accountId, description: 'Allocated cash', debit: amount, credit: 0 },
      { accountId: equityAccountId, description: 'Allocated capital', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function fixture(t, { fund = true, demand = true, price = 1, openingSupply = 10000 } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db,
    seasonId: 'season-1',
    openingSupply,
    paths: { earner: zeroPath },
    baselineDemandEnabled: demand,
    nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('background-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('background-m-steward', '${STEWARD}', 'season-1', 'steward', 'active');
  `);
  const owner = { id: ADA, seasonId: 'season-1' };
  const created = await createVenture({
    db,
    actor: owner,
    input: {
      seasonId: 'season-1', name: 'Background Cafe', sector: 'food', borough: 'queens',
      offer: 'Coffee', price, unitCost: 0.2, operatingCosts: 1, status: 'active'
    },
    idempotencyKey: 'background-fixture-venture',
    occurredAt: T0
  });
  const ventureId = created.ventureId;
  const accounts = await ventureAccounts(db, 'season-1', ventureId);
  if (fund) {
    await fundFromTreasury(db, {
      accountId: accounts.cash.id,
      equityAccountId: accounts.contributedCapital.id,
      amount: 100000,
      key: 'background-fixture-fund'
    });
    await recordRestock({
      db, actor: owner, ventureId, amount: 500, inputMoneyScale: 'orbs',
      idempotencyKey: 'background-fixture-restock', seasonId: 'season-1', occurredAt: T0
    });
  }
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  return { db, ventureId, policy, owner };
}

async function balance(db, accountId) {
  const row = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accountId]);
  return row ? row.debit_total - row.credit_total : 0;
}

test('background initialization is idempotent and creates only one aggregate household', async (t) => {
  const { db } = await fixture(t, { fund: false });
  const membersBefore = await db.get('SELECT COUNT(*) AS n FROM members');
  assert.equal(await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 }), 30);
  assert.equal(await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 }), 30);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM members')).n, membersBefore.n);
  const households = await db.all('SELECT * FROM background_households WHERE season_id = ?', ['season-1']);
  assert.equal(households.length, 1);
  const household = await getBackgroundHousehold({ db, seasonId: 'season-1' });
  assert.equal(household.id, households[0].id);
  assert.equal(await balance(db, household.accounts.cash.id), 0);
  const personalAccounts = await db.get(
    "SELECT COUNT(*) AS n FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id LIKE 'background:%'"
  );
  assert.equal(personalAccounts.n, 0, 'lightweight residents do not receive fake personal accounts');
  const labor = await backgroundLaborWeights({ db, seasonId: 'season-1' });
  assert.equal(Object.keys(labor).length, 5);
  assert.ok(Object.values(labor).every((weight) => weight > 0));
});

test('background wages fund household sales and scheduler replay is idempotent', async (t) => {
  const { db, ventureId, policy } = await fixture(t);
  await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 });
  const household = await getBackgroundHousehold({ db, seasonId: 'season-1' });
  const first = await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  assert.equal(first.skipped, false);
  const firstWages = await db.all('SELECT * FROM background_wages WHERE season_id = ? AND day = 1', ['season-1']);
  assert.equal(firstWages.length, 1, 'the food venture pays its recorded background labor stream');
  const labor = await backgroundLaborWeights({ db, seasonId: 'season-1' });
  assert.equal(firstWages[0].amount, labor.food * 100, 'one Orb per weighted worker at the fractional scale');
  assert.ok(firstWages[0].amount > 0);
  assert.equal(await balance(db, household.accounts.cash.id), firstWages[0].amount);

  const second = await processBusinessDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal(second.skipped, false);
  const householdSales = await db.all(
    "SELECT * FROM venture_sales WHERE season_id = 'season-1' AND idempotency_key LIKE 'background-sale:%'"
  );
  assert.equal(householdSales.length, 1, 'wage-funded household cash produces a real sale on the next day');
  assert.equal(householdSales[0].buyer_account_id, household.accounts.cash.id);
  const wages = await db.all('SELECT * FROM background_wages WHERE season_id = ?', ['season-1']);
  const wageTotal = wages.reduce((sum, row) => sum + row.amount, 0);
  const saleTotal = householdSales.reduce((sum, row) => sum + row.total_amount, 0);
  assert.equal(await balance(db, household.accounts.cash.id), wageTotal - saleTotal);
  assert.ok(wageTotal > saleTotal, 'the household retains only unspent wage income');

  const beforeEntries = await db.get('SELECT COUNT(*) AS n FROM journal_entries');
  const beforeWages = await db.get('SELECT COUNT(*) AS n FROM background_wages');
  const beforeSales = await db.get('SELECT COUNT(*) AS n FROM venture_sales');
  const replay = await processBusinessDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal(replay.posted, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, beforeEntries.n);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM background_wages')).n, beforeWages.n);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM venture_sales')).n, beforeSales.n);
  assert.equal(ventureId, householdSales[0].venture_id);
});

test('household demand is bounded by partial cash rather than projected for free', async (t) => {
  const { db, policy } = await fixture(t, { price: 10 });
  await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 });
  const household = await getBackgroundHousehold({ db, seasonId: 'season-1' });
  await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  await processBusinessDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM venture_sales WHERE idempotency_key LIKE 'background-sale:%'")).n, 0);
  const wagesBeforeThirdDay = await db.all('SELECT amount FROM background_wages');
  const wageTotal = wagesBeforeThirdDay.reduce((sum, row) => sum + row.amount, 0);
  assert.equal(await balance(db, household.accounts.cash.id), wageTotal);
  assert.ok(wageTotal < 2 * 1000, 'the fixture has partial, not unlimited, household funds');

  await processBusinessDay({ db, seasonId: 'season-1', day: 3, occurredAt: T0, policy });
  const sales = await db.all("SELECT * FROM venture_sales WHERE idempotency_key LIKE 'background-sale:%'");
  assert.equal(sales.length, 1);
  assert.equal(sales[0].quantity, 1, 'only one unit is affordable before the next wage posting');
  const allWages = await db.all('SELECT amount FROM background_wages');
  const totalWages = allWages.reduce((sum, row) => sum + row.amount, 0);
  const totalSales = sales.reduce((sum, row) => sum + row.total_amount, 0);
  assert.equal(await balance(db, household.accounts.cash.id), totalWages - totalSales);
});

test('background labor and spending never create money without funded venture cash', async (t) => {
  const { db, policy } = await fixture(t, { fund: false });
  await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 });
  const household = await getBackgroundHousehold({ db, seasonId: 'season-1' });
  const result = await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  assert.equal(result.skipped, false);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM background_wages')).n, 0);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM venture_sales WHERE idempotency_key LIKE 'background-sale:%'")).n, 0);
  assert.equal(await balance(db, household.accounts.cash.id), 0);
});

test('background labor allocation conserves weight with capacity and large integers', () => {
  const ventures = [
    { id: 'venture-a', sector: 'food', status: 'active', capacity: 4 },
    { id: 'venture-b', sector: 'food', status: 'active', capacity: 2 },
    { id: 'venture-c', sector: 'food', status: 'active', capacity: 2 },
    { id: 'venture-closed', sector: 'food', status: 'closed', capacity: 100 }
  ];
  const allocated = allocateBackgroundLabor(ventures, { food: 10 });
  assert.deepEqual(allocated, {
    'venture-a': 5, 'venture-b': 3, 'venture-c': 2, 'venture-closed': 0
  });
  assert.equal(Object.values(allocated).reduce((sum, value) => sum + value, 0), 10);
  assert.deepEqual(allocateBackgroundLabor(ventures, { food: 10 }), allocated);

  const largeWeight = Number.MAX_SAFE_INTEGER - 1;
  const large = allocateBackgroundLabor([
    { id: 'large-a', sector: 'food', status: 'active', capacity: 2 },
    { id: 'large-b', sector: 'food', status: 'active', capacity: 1 },
    { id: 'large-c', sector: 'food', status: 'active', capacity: 1 }
  ], { food: largeWeight });
  assert.equal(Object.values(large).reduce((sum, value) => sum + value, 0), largeWeight);
  assert.ok(Object.values(large).every((value) => Number.isSafeInteger(value) && value >= 0));
});

test('three ventures share labor and wages fund household purchases only on the next day', async (t) => {
  const { db, policy, owner, ventureId: fundedVenture } = await fixture(t, { openingSupply: 100000 });
  async function addVenture(name, key, { fund = 100000, restock = true, capacity = false } = {}) {
    const created = await createVenture({
      db, actor: owner,
      input: {
        seasonId: 'season-1', name, sector: 'food', borough: 'queens',
        offer: 'Coffee', price: 1, unitCost: 0.2, operatingCosts: 1, status: 'active'
      },
      idempotencyKey: key,
      occurredAt: T0
    });
    const ventureId = created.ventureId;
    const accounts = await ventureAccounts(db, 'season-1', ventureId);
    if (fund > 0) {
      await fundFromTreasury(db, {
        accountId: accounts.cash.id, equityAccountId: accounts.contributedCapital.id,
        amount: fund, key: `${key}-fund`
      });
    }
    if (restock) {
      await recordRestock({
        db, actor: owner, ventureId, amount: 500, inputMoneyScale: 'orbs',
        idempotencyKey: `${key}-restock`, seasonId: 'season-1', occurredAt: T0
      });
    }
    if (capacity) {
      await purchaseVentureInvestment({
        db, actor: owner, ventureId, seasonId: 'season-1', investmentKey: 'capacity',
        idempotencyKey: `${key}-capacity`, inputMoneyScale: 'orbs', occurredAt: T0,
        policyVersionId: policy.id
      });
    }
    return ventureId;
  }

  // The fixture’s original funded café is the second business; add one
  // higher-capacity business and one unfunded business for three total.
  await addVenture('Labor Cafe A', 'labor-venture-a', { fund: 300000, capacity: true });
  const unfundedVenture = await addVenture('Labor Cafe C', 'labor-venture-c', { fund: 0, restock: false });
  await ensureBackgroundPopulation({ db, seasonId: 'season-1', occurredAt: T0 });
  const household = await getBackgroundHousehold({ db, seasonId: 'season-1' });
  const labor = await backgroundLaborWeights({ db, seasonId: 'season-1' });
  assert.equal(labor.food, 8);
  // Simulate a partially completed day: this valid wage is already immutable
  // and must count against the industry total during the scheduler retry.
  const fundedVentureRow = await db.get('SELECT * FROM ventures WHERE id = ?', [fundedVenture]);
  await recordBackgroundWage({
    db, venture: fundedVentureRow, seasonId: 'season-1', day: 1, household,
    industry: 'food', laborWeight: 3, occurredAt: T0, policyVersionId: policy.id
  });

  const first = await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  assert.equal(first.skipped, false);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM venture_sales WHERE idempotency_key LIKE 'background-sale:%'")).n, 0,
    'today’s wages cannot finance a later venture’s sale');
  const firstWages = await db.all('SELECT * FROM background_wages WHERE day = 1');
  assert.ok(firstWages.length >= 2);
  assert.ok(firstWages.some((row) => row.venture_id === fundedVenture));
  assert.equal(firstWages.some((row) => row.venture_id === unfundedVenture), false,
    'an unfunded venture cannot create a wage receipt');
  const allocatedWeight = firstWages.reduce((sum, row) => sum + (row.labor_weight ?? 0), 0);
  assert.ok(allocatedWeight > 0 && allocatedWeight <= labor.food);
  const firstWageTotal = firstWages.reduce((sum, row) => sum + row.amount, 0);
  assert.equal(await balance(db, household.accounts.cash.id), firstWageTotal);

  const beforeReplay = {
    entries: (await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n,
    wages: (await db.get('SELECT COUNT(*) AS n FROM background_wages')).n,
    sales: (await db.get('SELECT COUNT(*) AS n FROM venture_sales')).n
  };
  const replayFirst = await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  assert.equal(replayFirst.posted, 0, JSON.stringify(replayFirst));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, beforeReplay.entries);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM background_wages')).n, beforeReplay.wages);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM venture_sales')).n, beforeReplay.sales);

  await processBusinessDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  const householdSales = await db.all("SELECT * FROM venture_sales WHERE idempotency_key LIKE 'background-sale:%'");
  assert.ok(householdSales.length > 0, 'recorded wages fund real sales on the following day');
  const allWages = await db.all('SELECT * FROM background_wages');
  const wageTotal = allWages.reduce((sum, row) => sum + row.amount, 0);
  const saleTotal = householdSales.reduce((sum, row) => sum + row.total_amount, 0);
  assert.equal(await balance(db, household.accounts.cash.id), wageTotal - saleTotal);
  assert.ok(allWages.reduce((sum, row) => sum + (row.labor_weight ?? 0), 0) <= labor.food * 2);

  const beforeSecondReplay = {
    entries: (await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n,
    wages: (await db.get('SELECT COUNT(*) AS n FROM background_wages')).n,
    sales: (await db.get('SELECT COUNT(*) AS n FROM venture_sales')).n
  };
  const replaySecond = await processBusinessDay({ db, seasonId: 'season-1', day: 2, occurredAt: T0, policy });
  assert.equal(replaySecond.posted, 0, JSON.stringify(replaySecond));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, beforeSecondReplay.entries);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM background_wages')).n, beforeSecondReplay.wages);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM venture_sales')).n, beforeSecondReplay.sales);
});
