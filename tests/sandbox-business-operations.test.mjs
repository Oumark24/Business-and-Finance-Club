import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createVenture, recordRestock } from '../src/sandbox/server/venture-service.js';
import { processBusinessDay } from '../src/sandbox/server/business-operations-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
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

async function fixture(t, { demand = true, operatingCosts = 1, fund = true } = {}) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db,
    seasonId: 'season-1',
    openingSupply: 1000,
    paths: { earner: zeroPath },
    baselineDemandEnabled: demand,
    nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}'), ('${STEWARD}', 'Steward', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('business-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('business-m-grace', '${GRACE}', 'season-1', 'member', 'active'),
      ('business-m-steward', '${STEWARD}', 'season-1', 'steward', 'active');
  `);
  const owner = { id: ADA, role: 'member', seasonId: 'season-1' };
  const created = await createVenture({
    db,
    actor: owner,
    input: {
      seasonId: 'season-1', name: 'Fractional Tacos', sector: 'food', borough: 'queens',
      offer: 'Tacos', price: 10.5, unitCost: 2.25, operatingCosts, status: 'active'
    },
    idempotencyKey: 'business-fixture-venture',
    occurredAt: T0
  });
  const ventureId = created.ventureId;
  const cash = await db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'venture' AND owner_id = ? AND code = 'cash'", [ventureId]);
  const capital = await db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'venture' AND owner_id = ? AND code = 'contributed-capital'", [ventureId]);
  if (fund) {
    await fundFromTreasury(db, { accountId: cash.id, equityAccountId: capital.id, amount: 50000, key: 'fund-business-cash' });
    await recordRestock({
      db, actor: owner, ventureId, amount: 50, inputMoneyScale: 'orbs',
      idempotencyKey: 'business-fixture-restock', seasonId: 'season-1', occurredAt: T0
    });
  }
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  async function call(path, user, { method = 'GET', body } = {}) {
    const response = await handleSandboxApi(new Request(`https://sandbox.local${path}`, {
      method,
      headers: { 'x-sandbox-test-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, {});
    return { status: response.status, body: await response.json() };
  }
  return { db, call, ventureId, owner };
}

function balance(db, accountId) {
  const row = db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accountId]);
  return row ? row.debit_total - row.credit_total : 0;
}

function accountId(db, ownerType, ownerId, code) {
  return db.get('SELECT id FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?', ['season-1', ownerType, ownerId, code])?.id;
}

test('owner terms, employees, and predefined investments are authorized and replay-safe', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  const terms = await call(`/api/sandbox/ventures/${ventureId}/terms`, ADA, {
    method: 'POST',
    body: { offer: 'Updated tacos', price: 12.25, unitCost: 2.5, operatingCosts: 0, idempotencyKey: 'terms-1' }
  });
  assert.equal(terms.status, 200, JSON.stringify(terms.body));
  assert.equal(db.get('SELECT price FROM ventures WHERE id = ?', [ventureId]).price, 1225);
  const termsReplay = await call(`/api/sandbox/ventures/${ventureId}/terms`, ADA, {
    method: 'POST',
    body: { offer: 'Updated tacos', price: 12.25, unitCost: 2.5, operatingCosts: 0, idempotencyKey: 'terms-1' }
  });
  assert.equal(termsReplay.status, 200);
  assert.equal(termsReplay.body.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_term_changes').n, 1);
  const deniedTerms = await call(`/api/sandbox/ventures/${ventureId}/terms`, GRACE, {
    method: 'POST', body: { price: 1, idempotencyKey: 'terms-denied' }
  });
  assert.equal(deniedTerms.status, 403);

  const hired = await call(`/api/sandbox/ventures/${ventureId}/employees`, ADA, {
    method: 'POST', body: { memberId: GRACE, wage: 2.5, idempotencyKey: 'hire-grace' }
  });
  assert.equal(hired.status, 201, JSON.stringify(hired.body));
  assert.equal(hired.body.employee.wage, 250);
  const hireReplay = await call(`/api/sandbox/ventures/${ventureId}/employees`, ADA, {
    method: 'POST', body: { memberId: GRACE, wage: 2.5, idempotencyKey: 'hire-grace' }
  });
  assert.equal(hireReplay.status, 200);
  assert.equal(hireReplay.body.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_employees').n, 1);
  const deniedHire = await call(`/api/sandbox/ventures/${ventureId}/employees`, GRACE, {
    method: 'POST', body: { memberId: ADA, wage: 1, idempotencyKey: 'hire-denied' }
  });
  assert.equal(deniedHire.status, 403);

  const options = await call(`/api/sandbox/ventures/${ventureId}/investments`, GRACE);
  assert.equal(options.status, 200);
  assert.equal(options.body.investments.find((item) => item.key === 'capacity').cost, 50000);
  const purchased = await call(`/api/sandbox/ventures/${ventureId}/investments`, ADA, {
    method: 'POST', body: { investmentKey: 'quality', idempotencyKey: 'invest-quality' }
  });
  assert.equal(purchased.status, 201, JSON.stringify(purchased.body));
  assert.equal(purchased.body.purchase.cost, 25000);
  assert.equal(purchased.body.purchase.reputationDelta, 5);
  const investmentReplay = await call(`/api/sandbox/ventures/${ventureId}/investments`, ADA, {
    method: 'POST', body: { investmentKey: 'quality', idempotencyKey: 'invest-quality' }
  });
  assert.equal(investmentReplay.status, 200);
  assert.equal(investmentReplay.body.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_investment_purchases').n, 1);
  const reputation = await call(`/api/sandbox/ventures/${ventureId}/reputation`, GRACE);
  assert.equal(reputation.body.reputation, 55);
  const publicDirectory = await call('/api/sandbox/ventures', GRACE);
  const publicVenture = publicDirectory.body.ventures.find((venture) => venture.id === ventureId);
  assert.equal(publicVenture.canViewPrivate, false);
  assert.equal(publicVenture.cash, undefined);
  assert.equal(publicVenture.revenue, undefined);
  assert.equal(publicVenture.unitCost, undefined);
  assert.equal(publicVenture.reputation, 55);
  assert.equal(publicVenture.employeeCount, 1);
  const ownerDirectory = await call('/api/sandbox/ventures', ADA);
  assert.equal(ownerDirectory.body.ventures.find((venture) => venture.id === ventureId).canViewPrivate, true);

  const deniedManagement = await call(`/api/sandbox/ventures/${ventureId}/management`, GRACE);
  assert.equal(deniedManagement.status, 403);
  const management = await call(`/api/sandbox/ventures/${ventureId}/management`, STEWARD);
  assert.equal(management.status, 200, JSON.stringify(management.body));
  assert.equal(management.body.employees.length, 1);
  assert.equal(management.body.investments.length, 1);
  assert.equal(management.body.termChanges.length, 1);
});

test('scheduler posts market sales, payroll, and routine expenses once per simulated day', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: true, operatingCosts: 1 });
  const hired = await call(`/api/sandbox/ventures/${ventureId}/employees`, ADA, {
    method: 'POST', body: { memberId: GRACE, wage: 2.5, idempotencyKey: 'scheduler-hire' }
  });
  assert.equal(hired.status, 201, JSON.stringify(hired.body));
  const nowUtc = new Date(Date.parse(T0) + 7 * 60 * 60 * 1000).toISOString();
  const first = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(first.seasons[0]?.failure ?? null, null, first.seasons[0]?.failure?.stack);
  assert.equal(first.daysProcessed, 1, JSON.stringify(first));
  const sale = db.get('SELECT * FROM venture_sales WHERE venture_id = ?', [ventureId]);
  assert.equal(sale.buyer_type, 'market');
  assert.equal(sale.buyer_id, null);
  assert.equal(sale.quantity, 2);
  assert.equal(sale.total_amount, 2100);
  assert.equal(db.get('SELECT amount FROM venture_payrolls WHERE venture_id = ?', [ventureId]).amount, 250);
  assert.equal(db.get('SELECT amount FROM venture_expenses WHERE venture_id = ? AND category = \'operating\'', [ventureId]).amount, 100);
  assert.equal(db.get('SELECT COALESCE(SUM(delta), 0) AS score FROM venture_reputation_events WHERE venture_id = ?', [ventureId]).score, 1);
  const ventureCash = accountId(db, 'venture', ventureId, 'cash');
  const inventory = accountId(db, 'venture', ventureId, 'inventory');
  const employeeCash = accountId(db, 'member', GRACE, 'member-cash');
  assert.equal(balance(db, ventureCash), 46750);
  assert.equal(balance(db, inventory), 4550);
  assert.equal(balance(db, employeeCash), 250);
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const saleCount = db.get('SELECT COUNT(*) AS n FROM venture_sales').n;
  const second = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(second.daysProcessed, 0, JSON.stringify(second));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_sales').n, saleCount);
});

test('business shortfall is visible and a later retry resolves without duplicating the operation', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 10, fund: false });
  const policy = await db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  const first = await processBusinessDay({ db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  assert.equal(first.shortfalls, 1, JSON.stringify(first));
  const distress = db.get('SELECT * FROM venture_distress WHERE venture_id = ?', [ventureId]);
  assert.equal(distress.status, 'open');
  assert.equal(distress.operation, 'operating_expense');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_expenses').n, 0);
  assert.equal(db.get('SELECT delta FROM venture_reputation_events WHERE venture_id = ?', [ventureId]).delta, -10);

  const cash = accountId(db, 'venture', ventureId, 'cash');
  const capital = accountId(db, 'venture', ventureId, 'contributed-capital');
  await fundFromTreasury(db, { accountId: cash, equityAccountId: capital, amount: 100000, key: 'fund-after-shortfall' });
  const terms = await call(`/api/sandbox/ventures/${ventureId}/terms`, ADA, {
    method: 'POST', body: { operatingCosts: 0, idempotencyKey: 'stop-routine-expense' }
  });
  assert.equal(terms.status, 200, JSON.stringify(terms.body));
  const second = await processBusinessDay({
    db, seasonId: 'season-1', day: 2, occurredAt: new Date(Date.parse(T0) + 7 * 60 * 60 * 1000).toISOString(), policy
  });
  assert.equal(second.retried, 1, JSON.stringify(second));
  assert.equal(db.get('SELECT status FROM venture_distress WHERE id = ?', [distress.id]).status, 'resolved');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_expenses').n, 1);
  const operationKey = distress.operation_key;
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries WHERE idempotency_key = ?', [operationKey]).n, 1);
  const third = await processBusinessDay({
    db, seasonId: 'season-1', day: 3, occurredAt: new Date(Date.parse(T0) + 14 * 60 * 60 * 1000).toISOString(), policy
  });
  assert.equal(third.retried, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_expenses').n, 1);
});
