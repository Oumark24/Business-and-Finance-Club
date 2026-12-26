import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { processPersonalMarketDay } from '../src/sandbox/server/portfolio-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const ADA = 'test-member-ada';
const GRACE = 'test-member-grace';
const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const zeroPath = { startingCash: 0, wage: 0, livingCost: 0, rent: 0, tax: 0 };

async function fixture(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 1000,
    paths: { earner: zeroPath }, baselineDemandEnabled: false, nowUtc: T0
  });
  db.sqlite.exec(`
    INSERT INTO members (id, alias, created_at) VALUES
      ('${ADA}', 'Ada', '${T0}'), ('${GRACE}', 'Grace', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role, status) VALUES
      ('portfolio-m-ada', '${ADA}', 'season-1', 'member', 'active'),
      ('portfolio-m-grace', '${GRACE}', 'season-1', 'member', 'active');
  `);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  async function call(path, user = ADA, { method = 'GET', body } = {}) {
    const response = await handleSandboxApi(new Request(`https://sandbox.local${path}`, {
      method,
      headers: { 'x-sandbox-test-user': user, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, {});
    return { status: response.status, body: await response.json() };
  }
  return { db, call };
}

async function fundMember(db, memberId, amount, key) {
  const base = { seasonId: 'season-1', ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, { ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = 'season-1' AND owner_type = 'city' AND code = 'treasury-cash'");
  const allocation = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'city', ownerId: treasury.owner_id,
    code: 'allocation-expenses', name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });
  await postJournalEntry(db, {
    id: `entry:${key}`, seasonId: 'season-1', idempotencyKey: key, memo: `Fund ${memberId}`, occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Cash allocation', debit: amount, credit: 0 },
      { accountId: capital.id, description: 'Capital allocation', debit: 0, credit: amount },
      { accountId: allocation.id, description: 'Treasury allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  });
}

function balance(db, memberId, code) {
  const account = db.get("SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = ?", [memberId, code]);
  if (!account) return 0;
  const row = db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  return row ? row.debit_total - row.credit_total : 0;
}

test('portfolio trades use persistent quotes, exact fees, and idempotent ledger entries', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 100000, 'portfolio-fund');
  const initial = await call('/api/sandbox/finances/portfolio', ADA);
  assert.equal(initial.status, 200, JSON.stringify(initial.body));
  assert.equal(initial.body.quotes.find((quote) => quote.symbol === 'ORB').price, 1200);

  const buy = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'ORB', side: 'buy', shares: 2, idempotencyKey: 'portfolio-buy-1' }
  });
  assert.equal(buy.status, 201, JSON.stringify(buy.body));
  assert.equal(buy.body.gross, 2400);
  assert.equal(buy.body.fee, 12);
  assert.equal(balance(db, ADA, 'member-cash'), 97588);
  assert.equal(balance(db, ADA, 'investment-ORB'), 2412);
  let position = db.get("SELECT * FROM portfolio_positions WHERE season_id = 'season-1' AND member_id = ? AND symbol = 'ORB'", [ADA]);
  assert.equal(position.shares, 2);
  assert.equal(position.cost_basis, 2412);

  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const replay = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'ORB', side: 'buy', shares: 2, idempotencyKey: 'portfolio-buy-1' }
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);

  const gracePortfolio = await call('/api/sandbox/finances/portfolio', GRACE);
  assert.equal(gracePortfolio.status, 200, JSON.stringify(gracePortfolio.body));
  assert.equal(gracePortfolio.body.positions.length, 0);
  assert.equal(gracePortfolio.body.trades.length, 0);
  const crossMemberSale = await call('/api/sandbox/finances/portfolio/trades', GRACE, {
    method: 'POST', body: { symbol: 'ORB', side: 'sell', shares: 1, memberId: ADA, idempotencyKey: 'portfolio-cross-member' }
  });
  assert.equal(crossMemberSale.status, 409, JSON.stringify(crossMemberSale.body));
  assert.equal(crossMemberSale.body.error, 'insufficient_position');

  // Change only the server quote to create a deterministic gain scenario.
  db.sqlite.prepare("UPDATE personal_market_quotes SET price = 2000 WHERE season_id = 'season-1' AND symbol = 'ORB'").run();
  const sale = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'ORB', side: 'sell', shares: 1, idempotencyKey: 'portfolio-sell-1' }
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(sale.body.gross, 2000);
  assert.equal(sale.body.fee, 10);
  assert.equal(sale.body.releasedCostBasis, 1206);
  assert.equal(sale.body.realizedPl, 784);
  assert.equal(balance(db, ADA, 'member-cash'), 99578);
  assert.equal(balance(db, ADA, 'investment-ORB'), 1206);
  position = db.get("SELECT * FROM portfolio_positions WHERE season_id = 'season-1' AND member_id = ? AND symbol = 'ORB'", [ADA]);
  assert.equal(position.shares, 1);
  assert.equal(position.cost_basis, 1206);

  const tooMany = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'ORB', side: 'sell', shares: 2, idempotencyKey: 'portfolio-too-many' }
  });
  assert.equal(tooMany.status, 409, JSON.stringify(tooMany.body));
  assert.equal(tooMany.body.error, 'insufficient_position');

  const portfolio = await call('/api/sandbox/finances/portfolio', ADA);
  assert.equal(portfolio.status, 200, JSON.stringify(portfolio.body));
  assert.equal(portfolio.body.positions[0].positionValue, 2000);
  assert.equal(portfolio.body.positions[0].positionGainLoss, 794);
  assert.equal(portfolio.body.totals.realizedGainLossCents, 784);
  assert.equal(portfolio.body.totals.unrealizedGainLossCents, 794);
});

test('portfolio losses and zero-basis sales remain balanced without zero journal lines', async (t) => {
  const { db, call } = await fixture(t);
  await fundMember(db, ADA, 100000, 'portfolio-loss-fund');
  const buy = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'NOVA', side: 'buy', shares: 1, idempotencyKey: 'portfolio-loss-buy' }
  });
  assert.equal(buy.status, 201, JSON.stringify(buy.body));
  db.sqlite.prepare("UPDATE personal_market_quotes SET price = 700 WHERE season_id = 'season-1' AND symbol = 'NOVA'").run();
  const sale = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'NOVA', side: 'sell', shares: 1, idempotencyKey: 'portfolio-loss-sell' }
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(sale.body.releasedCostBasis, 854);
  assert.equal(sale.body.realizedPl, -158);
  assert.equal(balance(db, ADA, 'investment-NOVA'), 0);
  const saleLines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [sale.body.entryId]);
  assert.equal(saleLines.reduce((sum, line) => sum + line.debit, 0), saleLines.reduce((sum, line) => sum + line.credit, 0));
  assert.equal(saleLines.some((line) => line.debit === 0 && line.credit === 0), false);

  // A legacy/zero-basis holding can still be sold safely. It must not emit a
  // zero-valued investment line, which the ledger correctly rejects.
  db.sqlite.prepare(`INSERT INTO portfolio_positions
    (id, season_id, member_id, symbol, shares, cost_basis, created_at, updated_at)
    VALUES ('position:zero-basis', 'season-1', ?, 'ORB', 1, 0, ?, ?)`).run(GRACE, T0, T0);
  const zeroBasisSale = await call('/api/sandbox/finances/portfolio/trades', GRACE, {
    method: 'POST', body: { symbol: 'ORB', side: 'sell', shares: 1, idempotencyKey: 'portfolio-zero-basis-sell' }
  });
  assert.equal(zeroBasisSale.status, 201, JSON.stringify(zeroBasisSale.body));
  assert.equal(zeroBasisSale.body.releasedCostBasis, 0);
  assert.equal(zeroBasisSale.body.realizedPl, 1194);
  const zeroLines = db.all('SELECT debit, credit FROM journal_lines WHERE entry_id = ?', [zeroBasisSale.body.entryId]);
  assert.equal(zeroLines.length, 2);
  assert.equal(zeroLines.some((line) => line.debit === 0 && line.credit === 0), false);
});

test('market advancement is persistent and unsafe trade arithmetic fails closed', async (t) => {
  const { db, call } = await fixture(t);
  const first = await processPersonalMarketDay({ db, seasonId: 'season-1', day: 30 });
  assert.equal(first.advanced, true, JSON.stringify(first));
  assert.equal(first.marketMonth, '2026-12');
  const replay = await processPersonalMarketDay({ db, seasonId: 'season-1', day: 30 });
  assert.equal(replay.advanced, false, JSON.stringify(replay));
  assert.equal(db.get("SELECT current_month_id FROM personal_market_state WHERE season_id = 'season-1'").current_month_id, '2026-12');

  db.sqlite.prepare("UPDATE personal_market_quotes SET price = ? WHERE season_id = 'season-1' AND symbol = 'ORB'").run(Number.MAX_SAFE_INTEGER);
  const unsafe = await call('/api/sandbox/finances/portfolio/trades', ADA, {
    method: 'POST', body: { symbol: 'ORB', side: 'buy', shares: 2, idempotencyKey: 'portfolio-unsafe' }
  });
  assert.equal(unsafe.status, 400, JSON.stringify(unsafe.body));
  assert.equal(unsafe.body.error, 'validation_failed');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM portfolio_trades WHERE idempotency_key LIKE '%portfolio-unsafe%'").n, 0);
});
