import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { estimateDailyDemand } from '../src/sandbox/domain/business-demand.js';
import { createReversalEntry } from '../src/sandbox/domain/ledger.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import {
  assessVentureImpact,
  requestVentureClosure,
  reviewVentureClosure
} from '../src/sandbox/server/business-governance-service.js';
import {
  processBusinessDay,
  updateVentureTerms,
  upsertVentureEmployee
} from '../src/sandbox/server/business-operations-service.js';
import { initializeEconomy, normalizeEconomyConfig } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';
import {
  availableCashFromLedger,
  createVenture,
  recordDistribution,
  recordOperatingExpense,
  recordRestock,
  recordSale
} from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const SEASON = 'season-1';
const ADA = 'demand-closure-ada';
const GRACE = 'demand-closure-grace';
const STEWARD = 'demand-closure-steward';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();

async function fixture(t, { openingSupply = 10000, demand = false } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  const initialization = { db, seasonId: SEASON, openingSupply, nowUtc: T0 };
  // null means omit the flag and exercise the new-economy default.
  if (demand !== null) initialization.baselineDemandEnabled = demand;
  await initializeEconomy(initialization);
  await db.batch([
    ...[ADA, GRACE, STEWARD].map((id, index) => ({
      sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)',
      params: [id, `Member ${index + 1}`, T0]
    })),
    ...[ADA, GRACE, STEWARD].map((id, index) => ({
      sql: "INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, 'active')",
      params: [`membership-${id}`, id, SEASON, index === 2 ? 'steward' : 'member']
    }))
  ]);
  return {
    db,
    owner: { id: ADA, role: 'member', seasonId: SEASON },
    grace: { id: GRACE, role: 'member', seasonId: SEASON },
    steward: { id: STEWARD, role: 'steward', seasonId: SEASON }
  };
}

async function account(db, ownerType, ownerId, code) {
  return db.get(
    'SELECT * FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?',
    [SEASON, ownerType, ownerId, code]
  );
}

async function createBusiness(db, actor, { name, price = 10, unitCost = 1, key }) {
  const created = await createVenture({
    db,
    actor,
    input: {
      seasonId: SEASON,
      name,
      sector: 'food',
      borough: 'queens',
      offer: name,
      price,
      unitCost,
      operatingCosts: 0,
      status: 'active'
    },
    idempotencyKey: key,
    occurredAt: T0
  });
  return created.ventureId;
}

async function fundVenture(db, ventureId, amount = 100000, key = `fund-${ventureId}`) {
  const cash = await account(db, 'venture', ventureId, 'cash');
  const capital = await account(db, 'venture', ventureId, 'contributed-capital');
  const treasury = await account(db, 'city', `city:${SEASON}:treasury`, 'treasury-cash');
  const allocation = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'allocation-expenses',
    name: 'Starting Allocation Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`,
    seasonId: SEASON,
    idempotencyKey: key,
    memo: 'Treasury-funded venture fixture',
    occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Venture funding', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Venture capital', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function restock(db, actor, ventureId, amount, key) {
  return recordRestock({
    db,
    actor,
    ventureId,
    amount,
    inputMoneyScale: 'orbs',
    idempotencyKey: key,
    seasonId: SEASON,
    occurredAt: T0
  });
}

async function marketSale(db, ventureId, quantity, key) {
  const treasury = await account(db, 'city', `city:${SEASON}:treasury`, 'treasury-cash');
  const expense = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'operating-expenses',
    name: 'City Operating Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  return recordSale({
    db,
    actor: { id: 'system', seasonId: SEASON },
    ventureId,
    quantity,
    idempotencyKey: key,
    seasonId: SEASON,
    occurredAt: T0,
    internal: true,
    buyer: {
      type: 'market',
      cashAccountId: treasury.id,
      expenseAccountId: expense.id,
      label: 'shared market'
    },
    day: 1
  });
}

async function fundMember(db, memberId, amount, key) {
  const base = { seasonId: SEASON, ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, {
    ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
  });
  const capital = await ensureAccount(db, {
    ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution'
  });
  const treasury = await account(db, 'city', `city:${SEASON}:treasury`, 'treasury-cash');
  const allocation = await ensureAccount(db, {
    seasonId: SEASON, ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: SEASON, idempotencyKey: key, memo: 'Member purchase funding', occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Member funding', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Member capital', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

async function memberSale(db, actor, ventureId, quantity, key) {
  return recordSale({
    db, actor, ventureId, quantity, idempotencyKey: key, seasonId: SEASON, occurredAt: T0
  });
}

async function reverseEntry(db, entryId, key) {
  const row = await db.get('SELECT * FROM journal_entries WHERE id = ?', [entryId]);
  const lines = await db.all(
    'SELECT account_id AS accountId, description, debit, credit FROM journal_lines WHERE entry_id = ? ORDER BY id',
    [entryId]
  );
  const reversal = createReversalEntry({
    id: row.id, seasonId: row.season_id, policyVersionId: row.policy_version_id,
    idempotencyKey: row.idempotency_key, memo: row.memo, occurredAt: row.occurred_at,
    reversesEntryId: row.reverses_entry_id, createdAt: row.created_at, lines
  }, { id: `entry:${key}`, idempotencyKey: key, occurredAt: '2026-12-20T00:00:00.000Z' });
  await postJournalEntry(db, reversal);
}

async function reverseSale(db, saleKey) {
  const sale = await db.get('SELECT journal_entry_id FROM venture_sales WHERE idempotency_key = ?', [saleKey]);
  await reverseEntry(db, sale.journal_entry_id, `reversal:${saleKey}`);
  const cogs = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [`${saleKey}:cogs`]);
  if (cogs) await reverseEntry(db, cogs.id, `reversal:${saleKey}:cogs`);
}

async function activePolicy(db) {
  return db.get('SELECT * FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1', [SEASON]);
}

async function addEmployees(db, ventureId, count, prefix) {
  const statements = [];
  for (let index = 1; index <= count; index += 1) {
    const memberId = `${prefix}-${index}`;
    statements.push(
      { sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)', params: [memberId, memberId, T0] },
      {
        sql: "INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, 'member', 'active')",
        params: [`membership-${memberId}`, memberId, SEASON]
      },
      {
        sql: "INSERT INTO venture_employees (id, venture_id, season_id, member_id, wage, active, hired_at) VALUES (?, ?, ?, ?, 100, 1, ?)",
        params: [`employee-${memberId}`, ventureId, SEASON, memberId, T0]
      }
    );
  }
  await db.batch(statements);
}

test('closure impact thresholds survive economy policy normalization', () => {
  const closureImpact = { revenueOrbs: 25, relativeRevenueOrbs: 5, relativeMinVentures: 3 };
  const config = normalizeEconomyConfig({ closureImpact });
  assert.deepEqual(config.closureImpact, closureImpact);
});

test('new economies default to funded demand and market sales conserve supply', async (t) => {
  const { db, owner } = await fixture(t, { openingSupply: 1000, demand: null });
  const policy = await activePolicy(db);
  assert.equal(JSON.parse(policy.config_json).baselineDemandEnabled, true);
  const ventureId = await createBusiness(db, owner, {
    name: 'Funded Tacos', price: 10.5, unitCost: 2.25, key: 'default-demand-venture'
  });
  await fundVenture(db, ventureId, 50000, 'default-demand-fund');
  await restock(db, owner, ventureId, 50, 'default-demand-restock');
  const treasury = await account(db, 'city', `city:${SEASON}:treasury`, 'treasury-cash');
  const treasuryBefore = await availableCashFromLedger(db, treasury.id);
  const supplyBefore = await getSupplyProjection(db, SEASON);

  const result = await processBusinessDay({ db, seasonId: SEASON, day: 1, occurredAt: T0, policy });
  assert.equal(result.skipped, false, JSON.stringify(result));
  const sale = db.get('SELECT * FROM venture_sales WHERE venture_id = ?', [ventureId]);
  assert.equal(sale.buyer_type, 'market');
  assert.equal(sale.quantity, 2);
  const treasuryAfter = await availableCashFromLedger(db, treasury.id);
  assert.ok(treasuryAfter < treasuryBefore, 'the market payer, not a free issuance, funds the sale');
  const supplyAfter = await getSupplyProjection(db, SEASON);
  assert.equal(supplyAfter.outstandingOrbs, supplyBefore.outstandingOrbs);
  assert.equal(supplyAfter.reconciled, true);
  assert.equal(estimateDailyDemand({
    venture: { id: ventureId, status: 'active', sector: 'food', borough: 'queens', price: 1050, unit_cost: 225 },
    customerFunds: 0
  }), 0);
});

test('default demand does not invent revenue for an unfunded market', async (t) => {
  const { db, owner } = await fixture(t, { openingSupply: 0, demand: null });
  const ventureId = await createBusiness(db, owner, { name: 'Unfunded Market', key: 'unfunded-market-venture' });
  const journalBefore = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const result = await processBusinessDay({
    db, seasonId: SEASON, day: 1, occurredAt: T0, policy: await activePolicy(db)
  });
  assert.equal(result.skippedDemand, 1, JSON.stringify(result));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_sales WHERE venture_id = ?', [ventureId]).n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalBefore);
  assert.equal((await getSupplyProjection(db, SEASON)).outstandingOrbs, 0);
});

test('a small sole business at 100 percent revenue share remains low impact', async (t) => {
  const { db, owner, grace } = await fixture(t);
  const ventureId = await createBusiness(db, owner, { name: 'Small Sole', price: 10, key: 'small-sole-venture' });
  await fundVenture(db, ventureId);
  await restock(db, owner, ventureId, 2, 'small-sole-restock');
  await marketSale(db, ventureId, 1, 'small-sole-sale');

  const impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.revenue, 1000);
  assert.equal(impact.marketShareBps, 10000);
  assert.equal(impact.impactLevel, 'low');
  assert.equal(impact.approvalRequired, 0);
  await createBusiness(db, grace, { name: 'Idle Competitor', key: 'small-sole-idle-competitor' });
  const withIdleCompetitor = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(withIdleCompetitor.marketShareBps, 10000);
  assert.equal(withIdleCompetitor.impactLevel, 'low', 'an idle venture does not create a relative impact signal');
  const closure = await requestVentureClosure({
    db, actor: owner, ventureId, seasonId: SEASON, idempotencyKey: 'small-sole-close', occurredAt: T0
  });
  assert.equal(closure.status, 'closed');
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'closed');
});

test('a large employer remains high impact and requires reviewed closure', async (t) => {
  const { db, owner, steward } = await fixture(t, { openingSupply: 100000 });
  const ventureId = await createBusiness(db, owner, { name: 'Large Employer', key: 'large-employer-venture' });
  await addEmployees(db, ventureId, 5, 'large-employer-employee');
  await fundVenture(db, ventureId);
  await restock(db, owner, ventureId, 200, 'large-employer-restock');
  await marketSale(db, ventureId, 100, 'large-employer-sale');
  const impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.employeeCount, 5);
  assert.equal(impact.impactLevel, 'high');
  const requested = await requestVentureClosure({
    db, actor: owner, ventureId, seasonId: SEASON, idempotencyKey: 'large-employer-close', occurredAt: T0
  });
  assert.equal(requested.status, 'pending');
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'active');
  const approved = await reviewVentureClosure({
    db, actor: steward, closureId: requested.closureId, seasonId: SEASON,
    decision: 'approve', occurredAt: T0
  });
  assert.equal(approved.status, 'closed');
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'closed');
});

test('a small team with moderate revenue is not high impact from one threshold', async (t) => {
  const { db, owner } = await fixture(t);
  const ventureId = await createBusiness(db, owner, { name: 'Neighborhood Retailer', key: 'neighborhood-retailer' });
  await addEmployees(db, ventureId, 5, 'neighborhood-employee');
  await fundVenture(db, ventureId);
  await restock(db, owner, ventureId, 2, 'neighborhood-restock');
  await marketSale(db, ventureId, 1, 'neighborhood-sale');
  const impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.employeeCount, 5);
  assert.equal(impact.absoluteIndicatorCount, 1);
  assert.equal(impact.impactLevel, 'low');
  assert.equal(impact.approvalRequired, 0);
});

test('temporary revenue is netted through immutable reversal entries', async (t) => {
  const { db, owner } = await fixture(t);
  const ventureId = await createBusiness(db, owner, { name: 'Temporary Revenue', key: 'temporary-revenue-venture' });
  await addEmployees(db, ventureId, 5, 'temporary-revenue-employee');
  const cash = await account(db, 'venture', ventureId, 'cash');
  const revenue = await account(db, 'venture', ventureId, 'revenue');
  const treasury = await account(db, 'city', `city:${SEASON}:treasury`, 'treasury-cash');
  const expense = await ensureAccount(db, {
    seasonId: SEASON,
    ownerType: 'city',
    ownerId: treasury.owner_id,
    code: 'operating-expenses',
    name: 'City Operating Expenses',
    category: 'expense',
    statementGroup: 'operating'
  });
  const amount = 100000;
  const entry = {
    id: 'entry:temporary-revenue',
    seasonId: SEASON,
    idempotencyKey: 'temporary-revenue',
    memo: 'Temporary revenue fixture',
    occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Temporary receipt', debit: amount, credit: 0 },
      { accountId: expense.id, description: 'Temporary market purchase', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Temporary market payment', debit: 0, credit: amount },
      { accountId: revenue.id, description: 'Temporary revenue', debit: 0, credit: amount }
    ]
  };
  await postJournalEntry(db, entry);
  assert.equal((await assessVentureImpact(db, ventureId, SEASON)).impactLevel, 'high');
  const reversal = createReversalEntry(entry, {
    id: 'entry:temporary-revenue-reversal',
    idempotencyKey: 'temporary-revenue-reversal',
    occurredAt: '2026-12-20T00:00:00.000Z'
  });
  await postJournalEntry(db, reversal);
  const impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.revenue, 0);
  assert.equal(impact.impactLevel, 'low');
});

test('relative market share can identify an economy-wide business below absolute revenue', async (t) => {
  const { db, owner, grace, steward } = await fixture(t);
  const first = await createBusiness(db, owner, { name: 'Economy Wide', price: 600, key: 'economy-wide-first' });
  const second = await createBusiness(db, grace, { name: 'Other Business', price: 600, key: 'economy-wide-second' });
  await fundVenture(db, first, 100000, 'economy-wide-fund-first');
  await fundVenture(db, second, 100000, 'economy-wide-fund-second');
  await restock(db, owner, first, 2, 'economy-wide-restock-first');
  await restock(db, grace, second, 2, 'economy-wide-restock-second');
  await marketSale(db, first, 1, 'economy-wide-sale-first');
  await marketSale(db, second, 1, 'economy-wide-sale-second');

  const impact = await assessVentureImpact(db, first, SEASON);
  assert.equal(impact.revenue, 60000);
  assert.ok(impact.revenue < 100000, 'below the absolute revenue trigger');
  assert.equal(impact.marketShareBps, 5000);
  assert.equal(impact.impactLevel, 'high');
  await createBusiness(db, steward, { name: 'Idle Third Venture', key: 'economy-wide-idle-third' });
  const independentlyConfigured = await assessVentureImpact(db, first, SEASON, {
    closureImpact: { revenueOrbs: 100000, relativeRevenueOrbs: 1, relativeMinVentures: 3 }
  });
  assert.equal(independentlyConfigured.impactLevel, 'high', 'relative floor is independent of absolute revenue threshold');
});

test('closed ventures reject new operating mutations without posting or provisioning', async (t) => {
  const { db, owner } = await fixture(t);
  const ventureId = await createBusiness(db, owner, { name: 'Closed Operations', key: 'closed-operations-venture' });
  await requestVentureClosure({
    db, actor: owner, ventureId, seasonId: SEASON, idempotencyKey: 'closed-operations-close', occurredAt: T0
  });
  const journalBefore = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const accountsBefore = db.get('SELECT COUNT(*) AS n FROM accounts').n;
  const attempts = [
    () => recordRestock({ db, actor: owner, ventureId, amount: 1, idempotencyKey: 'closed-restock', seasonId: SEASON }),
    () => recordOperatingExpense({ db, actor: owner, ventureId, amount: 1, idempotencyKey: 'closed-expense', seasonId: SEASON }),
    () => recordSale({ db, actor: owner, ventureId, quantity: 1, idempotencyKey: 'closed-sale', seasonId: SEASON }),
    () => recordDistribution({ db, actor: owner, ventureId, amount: 1, idempotencyKey: 'closed-distribution', seasonId: SEASON }),
    () => updateVentureTerms({ db, actor: owner, ventureId, seasonId: SEASON, input: { price: 20 }, idempotencyKey: 'closed-terms' }),
    () => upsertVentureEmployee({ db, actor: owner, ventureId, seasonId: SEASON, memberId: GRACE, wage: 1, idempotencyKey: 'closed-employee' })
  ];
  for (const attempt of attempts) {
    await assert.rejects(attempt, (error) => error?.code === 'venture_not_active' || /not active/.test(error?.message ?? ''));
  }
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalBefore);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM accounts').n, accountsBefore);
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'closed');
});

test('an obligation appearing before the closure batch prevents both writes', async (t) => {
  const { db, owner } = await fixture(t);
  const ventureId = await createBusiness(db, owner, { name: 'Closure Race', key: 'closure-race-venture' });
  const originalBatch = db.batch.bind(db);
  let injected = false;
  const racingDb = {
    ...db,
    async batch(statements) {
      if (!injected && statements.some((statement) => statement.sql.includes('INSERT INTO venture_closures'))) {
        injected = true;
        await originalBatch([{
          sql: `INSERT INTO venture_distress
                  (id, venture_id, season_id, day, operation, operation_key, amount, status, created_at)
                VALUES ('distress-closure-race', ?, ?, 1, 'operating_expense', 'closure-race-key', 100, 'open', ?)`,
          params: [ventureId, SEASON, T0]
        }]);
      }
      return originalBatch(statements);
    }
  };
  await assert.rejects(
    requestVentureClosure({
      db: racingDb, actor: owner, ventureId, seasonId: SEASON,
      idempotencyKey: 'closure-race-close', occurredAt: T0
    }),
    (error) => error?.code === 'closure_obligations_open'
  );
  assert.equal(injected, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_closures').n, 0);
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'active');
});

test('customer metrics distinguish units, transactions, verified identities, and reversals', async (t) => {
  const { db, owner, grace, steward } = await fixture(t, { openingSupply: 100000 });
  const ventureId = await createBusiness(db, owner, { name: 'Customer Metrics Cafe', key: 'customer-metrics-venture' });
  await fundVenture(db, ventureId);
  await restock(db, owner, ventureId, 300, 'customer-metrics-restock');
  await fundMember(db, GRACE, 200000, 'customer-metrics-grace-fund');
  await fundMember(db, STEWARD, 200000, 'customer-metrics-steward-fund');
  await memberSale(db, grace, ventureId, 100, 'customer-metrics-grace-sale');
  await memberSale(db, steward, ventureId, 1, 'customer-metrics-steward-sale');

  let impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.unitsSold, 101);
  assert.equal(impact.salesTransactions, 2);
  assert.equal(impact.uniqueCustomers, 2);
  assert.equal(impact.verifiedCustomerCount, 2);
  assert.equal(impact.aggregateCustomerCount, 0);
  assert.equal(impact.customerMeasurement, 'verified');

  await reverseSale(db, 'customer-metrics-grace-sale');
  impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.unitsSold, 1);
  assert.equal(impact.salesTransactions, 1);
  assert.equal(impact.uniqueCustomers, 1);
  assert.equal(impact.verifiedCustomerCount, 1);
  assert.equal(impact.customerCount, 1);

  const closure = await requestVentureClosure({
    db, actor: owner, ventureId, seasonId: SEASON, idempotencyKey: 'customer-metrics-close', occurredAt: T0
  });
  assert.equal(closure.unitsSold, 1);
  assert.equal(closure.salesTransactions, 1);
  assert.equal(closure.verifiedCustomerCount, 1);
  assert.equal(closure.customerMeasurement, 'verified');
  const stored = await db.get('SELECT * FROM venture_closures WHERE venture_id = ?', [ventureId]);
  assert.equal(stored.units_sold, 1);
  assert.equal(stored.sales_transactions, 1);
  assert.equal(stored.verified_customer_count, 1);
});

test('aggregate and unidentified buyers are not verified unique customers', async (t) => {
  const { db, owner } = await fixture(t, { openingSupply: 100000 });
  const ventureId = await createBusiness(db, owner, { name: 'Aggregate Buyer Cafe', key: 'aggregate-buyer-venture' });
  await fundVenture(db, ventureId);
  await restock(db, owner, ventureId, 200, 'aggregate-buyer-restock');
  await marketSale(db, ventureId, 100, 'aggregate-buyer-sale');
  let impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.unitsSold, 100);
  assert.equal(impact.salesTransactions, 1);
  assert.equal(impact.verifiedCustomerCount, 0);
  assert.equal(impact.aggregateCustomerCount, 1);
  assert.equal(impact.uniqueCustomers, 1);
  assert.equal(impact.customerMeasurement, 'aggregate');

  db.sqlite.prepare(`
    INSERT INTO venture_sales
      (id, venture_id, season_id, buyer_id, buyer_type, buyer_account_id, quantity, total_amount, idempotency_key, journal_entry_id, created_at)
    VALUES ('unidentified-sale', ?, ?, NULL, 'market', NULL, 5, 50, 'unidentified-sale-key', NULL, ?)
  `).run(ventureId, SEASON, T0);
  impact = await assessVentureImpact(db, ventureId, SEASON);
  assert.equal(impact.unitsSold, 105);
  assert.equal(impact.salesTransactions, 2);
  assert.equal(impact.verifiedCustomerCount, 0);
  assert.equal(impact.uniqueCustomers, 1);
  assert.equal(impact.unidentifiedRecords, 1);
  assert.equal(impact.customerMeasurement, 'incomplete');
  assert.equal(impact.impactLevel, 'low');
});
