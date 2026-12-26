import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { sandboxFetch } from '../src/sandbox/api-client.js';
import { handleSandboxApi } from '../src/sandbox/server/api.js';
import { ensureAccount } from '../src/sandbox/server/accounts.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { buildCanonicalPayload, compareCanonicalPayloads, postJournalEntry, verifyIdempotencyMatch } from '../src/sandbox/server/ledger-service.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { createVenture } from '../src/sandbox/server/venture-service.js';
import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';
const MEMBER = 'test-member-ada';
const OTHER_MEMBER = 'test-member-grace';
const STEWARD = 'test-steward-line';
const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((file) => file.endsWith('.sql'))
  .sort();

function fractionalDb(t) {
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  return db;
}

async function seedMember(db, seasonId = 'season-1') {
  await db.batch([
    {
      sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)',
      params: [MEMBER, 'Ada Fractional', T0]
    },
    {
      sql: 'INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, ?)',
      params: ['membership-fractional', MEMBER, seasonId, 'member', 'active']
    },
    {
      sql: 'INSERT INTO member_paths (season_id, member_id, path) VALUES (?, ?, ?)',
      params: [seasonId, MEMBER, 'earner']
    }
  ]);
  const cash = await ensureAccount(db, {
    seasonId,
    ownerType: 'member',
    ownerId: MEMBER,
    code: 'member-cash',
    name: 'Member Cash',
    category: 'asset',
    statementGroup: 'cash'
  });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND code = 'treasury-cash'", [seasonId]);
  // Move part of the existing Treasury cash to the member through the ledger.
  // These are storage units: 500 Orbs = 50000 hundredths.
  await postJournalEntry(db, {
    id: `entry:seed-cash:${seasonId}`,
    seasonId,
    idempotencyKey: `seed-cash:${seasonId}`,
    memo: 'Seed fractional member cash',
    occurredAt: T0,
    lines: [
      { accountId: cash.id, description: 'Member cash', debit: 50000, credit: 0 },
      { accountId: treasury.id, description: 'Treasury funding', debit: 0, credit: 50000 }
    ]
  });
  return cash;
}

function clientFor(t, db) {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };
  globalThis.fetch = async (path, options = {}) => {
    const headers = new Headers(options.headers);
    headers.set('x-sandbox-test-user', MEMBER);
    const request = new Request(`https://sandbox.local${path}`, { ...options, headers });
    return handleSandboxApi(request, env, {});
  };
  return { env, identity: { id: MEMBER, synthetic: true, moneyScale: 100 } };
}

async function approveApplication(env, applicationId) {
  const response = await handleSandboxApi(new Request(`https://sandbox.local/api/sandbox/ventures/applications/${applicationId}/review`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sandbox-test-user': STEWARD },
    body: JSON.stringify({ decision: 'approve' })
  }), env, {});
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return JSON.parse(text);
}

test('fractional API input is converted once and the complete sale chain stays in hundredths', async (t) => {
  const db = fractionalDb(t);
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 1000, nowUtc: T0 });
  assert.equal(db.get('SELECT opening_supply FROM seasons WHERE id = ?', ['season-1']).opening_supply, 100000);
  await seedMember(db);
  const { identity, env } = clientFor(t, db);
  await db.batch([
    { sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)', params: [STEWARD, 'Steward', T0] },
    { sql: 'INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, ?)', params: ['membership-steward', STEWARD, 'season-1', 'steward', 'active'] }
  ]);

  const created = await sandboxFetch('/api/sandbox/ventures', identity, {
    method: 'POST',
    body: {
      name: 'Tacos', sector: 'food', borough: 'queens', offer: 'Tacos',
      price: 10.5, unitCost: 2.25, operatingCosts: 0, status: 'active', idempotencyKey: 'create-fractional'
    }
  });
  assert.equal(created.price, 10.5);
  assert.equal(created.unitCost, 2.25);
  assert.equal(created.moneyScale, 100);
  assert.equal(created.status, 'pending');
  const approved = await approveApplication(env, created.applicationId);
  created.ventureId = approved.ventureId;
  const venture = db.get('SELECT * FROM ventures WHERE id = ?', [created.ventureId]);
  assert.equal(venture.price, 1050);
  assert.equal(venture.unit_cost, 225);
  // This assertion distinguishes the old browser+server double conversion,
  // which would have stored 105000 instead of 1050.
  assert.notEqual(venture.price, 105000);

  // Fund the venture and its inventory through balanced ledger entries so the
  // fractional sale also exercises COGS and inventory, not just cash.
  const ventureCash = db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ? AND code = 'cash'", ['season-1', created.ventureId]);
  const inventory = db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ? AND code = 'inventory'", ['season-1', created.ventureId]);
  const treasury = db.get("SELECT * FROM accounts WHERE season_id = ? AND code = 'treasury-cash'", ['season-1']);
  await postJournalEntry(db, {
    id: 'entry:fund-venture', seasonId: 'season-1', idempotencyKey: 'fund-venture', memo: 'Fund venture', occurredAt: T0,
    lines: [
      { accountId: ventureCash.id, debit: 10000, credit: 0 },
      { accountId: treasury.id, debit: 0, credit: 10000 }
    ]
  });
  await postJournalEntry(db, {
    id: 'entry:stock-venture', seasonId: 'season-1', idempotencyKey: 'stock-venture', memo: 'Stock venture', occurredAt: T0,
    lines: [
      { accountId: inventory.id, debit: 5000, credit: 0 },
      { accountId: ventureCash.id, debit: 0, credit: 5000 }
    ]
  });

  const sold = await sandboxFetch(`/api/sandbox/ventures/${created.ventureId}/sales`, identity, {
    method: 'POST', body: { quantity: 2, idempotencyKey: 'sale-fractional' }
  });
  assert.equal(sold.amount, 21);
  assert.equal(sold.cogs, 4.5);
  assert.equal(sold.moneyScale, 100);
  const sale = db.get('SELECT * FROM venture_sales WHERE venture_id = ?', [created.ventureId]);
  assert.equal(sale.total_amount, 2100);
  assert.equal(sale.quantity, 2);
  const memberCash = db.get("SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?", [db.get("SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ? AND code = 'member-cash'", ['season-1', MEMBER]).id]);
  assert.equal(memberCash.debit_total - memberCash.credit_total, 47900);

  const replay = await sandboxFetch(`/api/sandbox/ventures/${created.ventureId}/sales`, identity, {
    method: 'POST', body: { quantity: 2, idempotencyKey: 'sale-fractional' }
  });
  assert.equal(replay.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM venture_sales').n, 1);

  const finances = await sandboxFetch(`/api/sandbox/finances?owner=${MEMBER}`, identity);
  assert.equal(finances.availableCash, 479);
  const ledger = await sandboxFetch(`/api/sandbox/finances/ledger?owner=${MEMBER}`, identity);
  const saleLine = ledger.lines.find((line) => line.description === 'Sale proceeds');
  assert.equal(saleLine.debit, 21);
  const ventures = await sandboxFetch('/api/sandbox/ventures', identity);
  assert.equal(ventures.ventures[0].price, 10.5);
  const pulse = await sandboxFetch('/api/sandbox/economy/pulse', identity);
  assert.equal(pulse.supply.opening, 1000);

  await sandboxFetch('/api/sandbox/research/notes', identity, {
    method: 'POST',
    body: {
      template: 'company-analysis', body: 'Fractional evidence check',
      references: [
        { type: 'venture', id: created.ventureId },
        { type: 'transaction', id: sold.entryId }
      ]
    }
  });
  const notes = await sandboxFetch('/api/sandbox/research/notes', identity);
  const ventureNote = notes.notes[0].references.find((reference) => reference.type === 'venture');
  assert.equal(ventureNote.snapshot.venture.price, 10.5);
  assert.equal(ventureNote.snapshot.venture.unitCost, 2.25);
  const transactionNote = notes.notes[0].references.find((reference) => reference.type === 'transaction');
  assert.equal(transactionNote.snapshot.lines.find((line) => line.description === 'Sale proceeds').debit, 21);

  const memberCashAccount = db.get("SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ? AND code = 'member-cash'", ['season-1', MEMBER]);
  const savings = await ensureAccount(db, {
    seasonId: 'season-1', ownerType: 'member', ownerId: MEMBER, code: 'savings',
    name: 'Savings', category: 'asset', statementGroup: 'investment'
  });
  const transferBody = {
    fromAccountId: memberCashAccount.id, toAccountId: savings.id,
    amount: 10.25, memo: 'Savings transfer', idempotencyKey: 'transfer-fractional'
  };
  const transfer = await sandboxFetch('/api/sandbox/finances/transfers', identity, { method: 'POST', body: transferBody });
  assert.equal(transfer.amount, 10.25);
  assert.equal(transfer.moneyScale, 100);
  const transferLine = db.get('SELECT debit, credit FROM journal_lines WHERE account_id = ? AND description = ?', [savings.id, 'Savings transfer']);
  assert.equal(transferLine.debit, 1025);
  const entryCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const transferReplay = await sandboxFetch('/api/sandbox/finances/transfers', identity, { method: 'POST', body: transferBody });
  assert.equal(transferReplay.status, 'duplicate');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, entryCount);
  const afterTransfer = await sandboxFetch(`/api/sandbox/finances?owner=${MEMBER}`, identity);
  assert.equal(afterTransfer.availableCash, 468.75);
  assert.equal(afterTransfer.netWorth, 479);

  await db.batch([
    { sql: 'INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)', params: [OTHER_MEMBER, 'Grace Other', T0] },
    { sql: 'INSERT INTO memberships (id, member_id, season_id, role, status) VALUES (?, ?, ?, ?, ?)', params: ['membership-other', OTHER_MEMBER, 'season-1', 'member', 'active'] }
  ]);
  const beforeDenied = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const denied = await handleSandboxApi(new Request('https://sandbox.local/api/sandbox/finances/transfers', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sandbox-test-user': OTHER_MEMBER },
    body: JSON.stringify({ ...transferBody, idempotencyKey: 'cross-member-transfer' })
  }), env, {});
  assert.equal(denied.status, 403);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, beforeDenied);
  await assert.rejects(
    sandboxFetch('/api/sandbox/finances/transfers', identity, {
      method: 'POST', body: { ...transferBody, amount: 999999, idempotencyKey: 'too-large-transfer' }
    }),
    (error) => error.code === 'insufficient_cash'
  );
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, beforeDenied);
});

test('partial fractional paths use hundredths for explicit and defaulted values', async (t) => {
  const db = fractionalDb(t);
  await initializeEconomy({
    db, seasonId: 'season-1', openingSupply: 0, nowUtc: T0,
    paths: { earner: { wage: 12.5 } }
  });
  const policy = db.get('SELECT config_json FROM policy_versions WHERE season_id = ?', ['season-1']);
  const config = JSON.parse(policy.config_json);
  assert.deepEqual(config.paths.earner, {
    startingCash: 50000, wage: 1250, livingCost: 0, rent: 0, tax: 0
  });
  assert.deepEqual(config.paths.operator, {
    startingCash: 30000, wage: 0, livingCost: 0, rent: 0, tax: 0
  });
  assert.deepEqual(config.paths.investor, {
    startingCash: 70000, wage: 0, livingCost: 0, rent: 0, tax: 0
  });
});

test('scheduled fractional processing is idempotent on replay', async (t) => {
  const db = fractionalDb(t);
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 1000, nowUtc: T0 });
  await seedMember(db);
  const oneSimulatedDayMs = (24 / 3.5) * 60 * 60 * 1000;
  const now = new Date(Date.parse(T0) + oneSimulatedDayMs + 1000).toISOString();
  const first = await runScheduledTick({ db, nowUtc: now });
  assert.equal(first.daysProcessed, 1);
  const eventCount = db.get('SELECT COUNT(*) AS n FROM engine_events').n;
  const journalCount = db.get('SELECT COUNT(*) AS n FROM journal_entries').n;
  const second = await runScheduledTick({ db, nowUtc: now });
  assert.equal(second.daysProcessed, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM engine_events').n, eventCount);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM journal_entries').n, journalCount);
  const clock = db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', ['season-1']);
  assert.equal(clock.last_completed_day, 1);
});

test('direct service input is explicitly Orb-denominated or storage-denominated', async (t) => {
  const db = fractionalDb(t);
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 1000, nowUtc: T0 });
  await seedMember(db);
  const actor = { id: MEMBER, seasonId: 'season-1', role: 'member' };
  const input = {
    seasonId: 'season-1', name: 'Direct', sector: 'retail', borough: 'bronx', offer: 'Goods',
    price: 10.5, unitCost: 2.25, operatingCosts: 0, status: 'active'
  };
  const created = await createVenture({ db, actor, input });
  assert.equal(db.get('SELECT price FROM ventures WHERE id = ?', [created.ventureId]).price, 1050);
  const storageCreated = await createVenture({
    db, actor, input: { ...input, name: 'Storage', price: 1050, unitCost: 225 }, inputMoneyScale: 'storage'
  });
  assert.equal(db.get('SELECT price FROM ventures WHERE id = ?', [storageCreated.ventureId]).price, 1050);
  await assert.rejects(
    createVenture({ db, actor, input: { ...input, price: 1.234 } }),
    /two decimal/
  );
});

test('legacy whole-Orb idempotency evidence replays after fractional migration', async (t) => {
  const legacyMigrations = migrations.filter((file) => file < '0016_sandbox_fractional_orbs.sql');
  const db = createNodeSqliteDb({ migrations: legacyMigrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
    VALUES ('season-1', 'Legacy', 'active', 1000, '${T0}');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group)
    VALUES
      ('cash', 'season-1', 'member', 'member-1', 'member-cash', 'Cash', 'asset', 'cash'),
      ('control', 'season-1', 'city', 'city', 'orb-control', 'Control', 'equity', 'currency_control');
  `);
  const original = {
    id: 'entry:legacy', seasonId: 'season-1', idempotencyKey: 'legacy-key',
    memo: 'Legacy entry', occurredAt: T0,
    metadata: { actorId: 'system', operation: 'test', entityType: 'season', entityId: 'season-1' },
    requestPayload: { amount: 25, price: 10, quantity: 2 },
    lines: [
      { accountId: 'cash', description: 'debit', debit: 25, credit: 0 },
      { accountId: 'control', description: 'credit', debit: 0, credit: 25 }
    ]
  };
  await postJournalEntry(db, original);
  const storedBefore = db.get('SELECT canonical_payload_json FROM journal_request_payloads WHERE entry_id = ?', [original.id]);
  assert.equal(JSON.parse(storedBefore.canonical_payload_json).lines[0].debit, 25);

  db.sqlite.exec(loadMigration('0016_sandbox_fractional_orbs.sql'));
  assert.equal(db.get('SELECT debit FROM journal_lines WHERE account_id = ?', ['cash']).debit, 2500);
  const requested = {
    ...original,
    requestPayload: { amount: 2500, price: 1000, quantity: 2 },
    lines: original.lines.map((line) => ({ ...line, debit: line.debit * 100, credit: line.credit * 100 }))
  };
  const canonical = buildCanonicalPayload(requested, { moneyScale: 100 });
  assert.equal(JSON.parse(canonical).lines[0].debit, '25.00');
  assert.equal(compareCanonicalPayloads(storedBefore.canonical_payload_json, canonical), 'match');
  const replay = await verifyIdempotencyMatch(db, 'legacy-key', requested);
  assert.equal(replay.status, 'duplicate');
  const changed = await verifyIdempotencyMatch(db, 'legacy-key', {
    ...requested,
    requestPayload: { ...requested.requestPayload, amount: 2600 }
  });
  assert.equal(changed.status, 'idempotency_conflict');
});
