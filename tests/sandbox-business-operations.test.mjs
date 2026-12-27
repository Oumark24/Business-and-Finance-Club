import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createVenture, recordRestock, recordSale } from '../src/sandbox/server/venture-service.js';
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

async function fundMember(db, memberId, amount, key) {
  const cash = accountId(db, 'member', memberId, 'member-cash');
  const base = { seasonId: 'season-1', ownerType: 'member', ownerId: memberId };
  const capital = await ensureAccount(db, {
    ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution'
  });
  if (!cash) {
    const created = await ensureAccount(db, {
      ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash'
    });
    return fundFromTreasury(db, { accountId: created.id, equityAccountId: capital.id, amount, key });
  }
  return fundFromTreasury(db, { accountId: cash, equityAccountId: capital.id, amount, key });
}

async function fixture(t, { demand = true, operatingCosts = 1, fund = true, openingSupply = 1000 } = {}) {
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

test('quarterly reports aggregate public performance and restrict private ledger lines', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  await fundMember(db, ADA, 10000, 'report-fund-ada');
  await fundMember(db, GRACE, 10000, 'report-fund-grace');
  const owner = { id: ADA, role: 'member', seasonId: 'season-1' };
  const buyer = { id: GRACE, role: 'member', seasonId: 'season-1' };
  await recordSale({ db, actor: owner, ventureId, quantity: 1, idempotencyKey: 'report-sale-ada', occurredAt: T0 });
  await recordSale({ db, actor: buyer, ventureId, quantity: 2, idempotencyKey: 'report-sale-grace', occurredAt: T0 });

  const publicReport = await call(`/api/sandbox/ventures/${ventureId}/reports?quarter=2026-Q4`, GRACE);
  assert.equal(publicReport.status, 200, JSON.stringify(publicReport.body));
  assert.equal(publicReport.body.revenue, 3150);
  assert.equal(publicReport.body.expenses, 675);
  assert.equal(publicReport.body.profitLoss, 2475);
  assert.equal(publicReport.body.saleCount, 2);
  assert.equal(publicReport.body.unitsSold, 3);
  assert.equal(publicReport.body.revenueGrowth, 3150);
  assert.equal(publicReport.body.revenueGrowthBps, null);
  assert.equal(publicReport.body.lines, undefined);

  const deniedPrivate = await call(`/api/sandbox/ventures/${ventureId}/reports/private?quarter=2026-Q4`, GRACE);
  assert.equal(deniedPrivate.status, 403);
  const ownerPrivate = await call(`/api/sandbox/ventures/${ventureId}/reports/private?quarter=2026-Q4`, ADA);
  assert.equal(ownerPrivate.status, 200, JSON.stringify(ownerPrivate.body));
  assert.ok(ownerPrivate.body.lines.length >= 4);
  const stewardPrivate = await call(`/api/sandbox/ventures/${ventureId}/reports/private?quarter=2026-Q4`, STEWARD);
  assert.equal(stewardPrivate.status, 200);
  const stewardReports = await call('/api/sandbox/steward/business-reports?quarter=2026-Q4', STEWARD);
  assert.equal(stewardReports.status, 200);
  assert.equal(stewardReports.body.reports[0].revenue, 3150);
});

test('ownership transfer is inert until leadership approval and posts sale proceeds once', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  await fundMember(db, GRACE, 10000, 'transfer-fund-buyer');
  const requested = await call(`/api/sandbox/ventures/${ventureId}/transfers`, ADA, {
    method: 'POST', body: { buyerId: GRACE, transferredShare: 100, amount: 50, idempotencyKey: 'transfer-1' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  assert.equal(requested.body.status, 'pending');
  assert.equal(db.get('SELECT member_id FROM venture_owners WHERE venture_id = ?', [ventureId]).member_id, ADA);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM journal_entries WHERE memo LIKE 'Ownership transfer%'").n, 0);
  const denied = await call(`/api/sandbox/ventures/${ventureId}/transfers/${requested.body.transferId}/review`, GRACE, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(denied.status, 403);
  const approved = await call(`/api/sandbox/ventures/${ventureId}/transfers/${requested.body.transferId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve', reviewNote: 'Approved transfer' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'completed');
  assert.equal(db.get('SELECT member_id, share FROM venture_owners WHERE venture_id = ?', [ventureId]).member_id, GRACE);
  assert.equal(db.get('SELECT share FROM venture_owners WHERE venture_id = ?', [ventureId]).share, 100);
  assert.equal(balance(db, accountId(db, 'member', GRACE, 'member-cash')), 5000);
  assert.equal(balance(db, accountId(db, 'member', ADA, 'member-cash')), 5000);
  assert.equal(balance(db, accountId(db, 'member', GRACE, `investment-${ventureId}`)), 5000);
  assert.equal(db.get("SELECT credit_total FROM balance_cache WHERE account_id = (SELECT id FROM accounts WHERE owner_id = ? AND code = 'distribution-income')", [ADA]).credit_total, 5000);
  const replay = await call(`/api/sandbox/ventures/${ventureId}/transfers/${requested.body.transferId}/review`, STEWARD, {
    method: 'POST', body: { decision: 'approve' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.status, 'duplicate');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM journal_entries WHERE memo LIKE 'Ownership transfer%'").n, 1);
  const requestReplay = await call(`/api/sandbox/ventures/${ventureId}/transfers`, ADA, {
    method: 'POST', body: { buyerId: GRACE, transferredShare: 100, amount: 50, idempotencyKey: 'transfer-1' }
  });
  assert.equal(requestReplay.status, 200);
  assert.equal(requestReplay.body.status, 'duplicate');
});

test('low-impact closure is voluntary and preserves the closed business history', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  const closed = await call(`/api/sandbox/ventures/${ventureId}/closure`, ADA, {
    method: 'POST', body: { idempotencyKey: 'close-low' }
  });
  assert.equal(closed.status, 201, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'closed');
  assert.equal(closed.body.approvalRequired, false);
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'closed');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM ventures WHERE id = ?', [ventureId]).n, 1);
  const replay = await call(`/api/sandbox/ventures/${ventureId}/closure`, ADA, {
    method: 'POST', body: { idempotencyKey: 'close-low' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.status, 'duplicate');
});

test('high-impact closure requires leadership and open obligations block closure', async (t) => {
  const { db, call, ventureId, owner } = await fixture(t, { demand: false, operatingCosts: 0, openingSupply: 10000 });
  const statements = [];
  for (let index = 1; index <= 5; index += 1) {
    const memberId = `closure-employee-${index}`;
    statements.push(
      { sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)', params: [memberId, `Employee ${index}`, T0] },
      { sql: "INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, 'season-1', 'member', 'active')", params: [`closure-membership-${index}`, memberId] },
      { sql: "INSERT INTO venture_employees (id, venture_id, season_id, member_id, wage, active, hired_at) VALUES (?, ?, 'season-1', ?, 100, 1, ?)", params: [`closure-employee-row-${index}`, ventureId, memberId, T0] }
    );
  }
  await db.batch(statements);
  await recordRestock({
    db, actor: owner, ventureId, amount: 200, inputMoneyScale: 'orbs',
    idempotencyKey: 'closure-high-restock', seasonId: 'season-1', occurredAt: T0
  });
  await fundMember(db, GRACE, 200000, 'closure-high-buyer-fund');
  await recordSale({
    db, actor: { id: GRACE, role: 'member', seasonId: 'season-1' }, ventureId,
    quantity: 100, idempotencyKey: 'closure-high-sale', seasonId: 'season-1', occurredAt: T0
  });
  const requested = await call(`/api/sandbox/ventures/${ventureId}/closure`, ADA, {
    method: 'POST', body: { idempotencyKey: 'close-high' }
  });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  assert.equal(requested.body.status, 'pending');
  assert.equal(requested.body.approvalRequired, true);
  assert.equal(requested.body.impactLevel, 'high');
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'active');
  const denied = await call(`/api/sandbox/ventures/${ventureId}/closure/review`, GRACE, {
    method: 'POST', body: { closureId: requested.body.closureId, decision: 'approve' }
  });
  assert.equal(denied.status, 403);
  const approved = await call(`/api/sandbox/ventures/${ventureId}/closure/review`, STEWARD, {
    method: 'POST', body: { closureId: requested.body.closureId, decision: 'approve' }
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'closed');
  assert.equal(db.get('SELECT status FROM ventures WHERE id = ?', [ventureId]).status, 'closed');

  const blockedFixture = await fixture(t, { demand: false, operatingCosts: 10, fund: false });
  const policy = await blockedFixture.db.get('SELECT * FROM policy_versions WHERE season_id = ?', ['season-1']);
  await processBusinessDay({ db: blockedFixture.db, seasonId: 'season-1', day: 1, occurredAt: T0, policy });
  const blocked = await blockedFixture.call(`/api/sandbox/ventures/${blockedFixture.ventureId}/closure`, ADA, {
    method: 'POST', body: { idempotencyKey: 'close-blocked' }
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'closure_obligations_open');
});

test('inventory retains its cost basis through terms changes and zero-basis goods sales fail closed', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  await fundMember(db, GRACE, 10000, 'inventory-buyer-fund');
  const zeroListedCost = await call(`/api/sandbox/ventures/${ventureId}/terms`, ADA, {
    method: 'POST', body: { unitCost: 0, idempotencyKey: 'inventory-zero-listed-cost' }
  });
  assert.equal(zeroListedCost.status, 200, JSON.stringify(zeroListedCost.body));
  const sale = await recordSale({
    db, actor: { id: GRACE, role: 'member', seasonId: 'season-1' }, ventureId,
    quantity: 1, idempotencyKey: 'inventory-basis-sale', occurredAt: T0
  });
  assert.equal(sale.cogs, 225);
  assert.equal(balance(db, accountId(db, 'venture', ventureId, 'inventory')), 4775);
  const newListedCost = await call(`/api/sandbox/ventures/${ventureId}/terms`, ADA, {
    method: 'POST', body: { unitCost: 3, idempotencyKey: 'inventory-new-listed-cost' }
  });
  assert.equal(newListedCost.status, 200);
  await assert.rejects(
    recordRestock({
      db, actor: { id: ADA, role: 'member', seasonId: 'season-1' }, ventureId,
      amount: 10, inputMoneyScale: 'orbs', idempotencyKey: 'inventory-basis-conflict', seasonId: 'season-1', occurredAt: T0
    }),
    /Inventory cost basis conflict/
  );

  const emptyFixture = await fixture(t, { demand: false, operatingCosts: 0, fund: false });
  const emptyTerms = await emptyFixture.call(`/api/sandbox/ventures/${emptyFixture.ventureId}/terms`, ADA, {
    method: 'POST', body: { unitCost: 0, idempotencyKey: 'empty-zero-cost' }
  });
  assert.equal(emptyTerms.status, 200);
  await assert.rejects(
    recordSale({
      db: emptyFixture.db, actor: { id: GRACE, role: 'member', seasonId: 'season-1' },
      ventureId: emptyFixture.ventureId, quantity: 1, idempotencyKey: 'zero-basis-sale', occurredAt: T0
    }),
    /positive recorded unit cost basis/
  );
});

test('suspended employees create retryable payroll shortfalls instead of wedging the clock', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  const hired = await call(`/api/sandbox/ventures/${ventureId}/employees`, ADA, {
    method: 'POST', body: { memberId: GRACE, wage: 2.5, idempotencyKey: 'suspended-hire' }
  });
  assert.equal(hired.status, 201);
  db.sqlite.exec("UPDATE memberships SET status = 'suspended' WHERE member_id = 'test-member-grace' AND season_id = 'season-1'");
  const nowUtc = new Date(Date.parse(T0) + 7 * 60 * 60 * 1000).toISOString();
  const result = await runScheduledTick({ db, nowUtc, maxDaysPerTick: 1 });
  assert.equal(result.daysProcessed, 1, JSON.stringify(result));
  assert.equal(result.seasons[0]?.failure ?? null, null);
  assert.equal(db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', ['season-1']).last_completed_day, 1);
  const distress = db.get('SELECT * FROM venture_distress WHERE venture_id = ? AND operation = \'payroll\'', [ventureId]);
  assert.equal(distress.status, 'open');
});

test('co-owners cannot bypass wage controls and member reputation gains are capped per day', async (t) => {
  const { db, call, ventureId } = await fixture(t, { demand: false, operatingCosts: 0 });
  db.sqlite.exec(`
    UPDATE venture_owners SET share = 50 WHERE venture_id = '${ventureId}' AND member_id = '${ADA}';
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('${ventureId}', '${GRACE}', 50);
  `);
  const coOwnerHire = await call(`/api/sandbox/ventures/${ventureId}/employees`, ADA, {
    method: 'POST', body: { memberId: GRACE, wage: 2.5, idempotencyKey: 'co-owner-hire' }
  });
  assert.equal(coOwnerHire.status, 409);
  assert.equal(coOwnerHire.body.error, 'invalid_employee');

  const reputationFixture = await fixture(t, { demand: false, operatingCosts: 0 });
  await fundMember(reputationFixture.db, GRACE, 10000, 'reputation-buyer-fund');
  for (const key of ['reputation-sale-1', 'reputation-sale-2']) {
    await recordSale({
      db: reputationFixture.db, actor: { id: GRACE, role: 'member', seasonId: 'season-1' },
      ventureId: reputationFixture.ventureId, quantity: 1, idempotencyKey: key, occurredAt: T0
    });
  }
  assert.equal(reputationFixture.db.get("SELECT COUNT(*) AS n FROM venture_reputation_events WHERE reason = 'member_purchase'").n, 1);
  assert.equal(reputationFixture.db.get('SELECT COALESCE(SUM(delta), 0) AS n FROM venture_reputation_events').n, 1);
});
