import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Miniflare } from 'miniflare';
import { checkRateLimit } from '../src/sandbox/server/rate-limit.js';
import { createD1Db } from '../src/sandbox/server/d1.js';
import { resetPassword } from '../src/sandbox/server/auth-service.js';
import { hashToken } from '../src/sandbox/server/tokens.js';
import { verifyPassword } from '../src/sandbox/server/passwords.js';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { runScheduledTick } from '../src/sandbox/server/scheduled.js';
import { getSupplyProjection } from '../src/sandbox/server/supply.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = path.join(projectRoot, 'src');
const sandboxRoot = path.join(sourceRoot, 'sandbox');

// Miniflare's current config API accepts an explicit module manifest. Load
// the actual Worker dependency graph rather than testing a copied handler.
function loadWorkerModules() {
  const modules = {};
  function add(file) {
    const name = path.relative(sourceRoot, file).split(path.sep).join('/');
    if (modules[name]) return;
    const contents = readFileSync(file, 'utf8');
    modules[name] = { type: 'esm', contents };
    for (const match of contents.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      let target = path.resolve(path.dirname(file), match[1]);
      if (!path.extname(target)) target += '.js';
      if (target.startsWith(`${sourceRoot}${path.sep}`) && existsSync(target)) add(target);
    }
  }
  add(path.join(sandboxRoot, 'worker.js'));
  return modules;
}

// D1's exec method accepts one statement, while migration files contain many
// statements and trigger bodies. Split only at real statement terminators.
function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (char === quote && next === quote) index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '-' && next === '-') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char !== ';') continue;
    const candidate = sql.slice(start, index + 1);
    const beforeSemicolon = candidate.slice(0, -1).trim();
    const isTrigger = /\bCREATE\s+TRIGGER\b/i.test(beforeSemicolon);
    const endsTrigger = /\bEND\s*$/i.test(beforeSemicolon);
    if (!isTrigger || endsTrigger) {
      const withoutComments = candidate
        .replace(/--[^\n]*/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .trim();
      if (withoutComments) statements.push(candidate);
      start = index + 1;
    }
  }
  const tail = sql.slice(start)
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (tail) statements.push(sql.slice(start));
  return statements;
}

async function createLocalWorker(t) {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: 'sandbox-integration-test',
          compatibilityDate: '2026-01-01',
          manifest: {
            mainModule: 'sandbox/worker.js',
            modulesRoot: sourceRoot,
            modules: loadWorkerModules()
          },
          env: {
            DB: { type: 'd1', name: 'DB' },
            SANDBOX_RUNTIME: { type: 'json', value: 'test' },
            SANDBOX_SEASON_ID: { type: 'json', value: 'season-1' }
          }
        }
      }
    ]
  });
  t.after(async () => {
    await mf.dispose();
  });
  return mf;
}

test('real workerd fetch executes the API through a local D1 binding', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  const statements = [
    `CREATE TABLE seasons (id TEXT PRIMARY KEY, name TEXT, status TEXT, opening_supply INTEGER, created_at TEXT)`,
    `CREATE TABLE members (id TEXT PRIMARY KEY, alias TEXT, created_at TEXT)`,
    `CREATE TABLE memberships (id TEXT PRIMARY KEY, member_id TEXT, season_id TEXT, role TEXT, status TEXT DEFAULT 'active')`,
    `CREATE TABLE accounts (id TEXT PRIMARY KEY, season_id TEXT, owner_type TEXT, owner_id TEXT, code TEXT, name TEXT, category TEXT, statement_group TEXT)`,
    `CREATE TABLE balance_cache (account_id TEXT PRIMARY KEY, debit_total INTEGER, credit_total INTEGER)`
  ];
  for (const sql of statements) await d1.prepare(sql).run();
  await d1.prepare("INSERT INTO seasons (id, name, status, opening_supply, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind('season-1', 'Local D1', 'active', 1000, '2026-01-01T00:00:00.000Z').run();
  await d1.prepare('INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)')
    .bind('test-member-ada', 'Ada (D1)', '2026-01-01T00:00:00.000Z').run();
  await d1.prepare('INSERT INTO memberships (id, member_id, season_id, role) VALUES (?, ?, ?, ?)')
    .bind('mship-ada', 'test-member-ada', 'season-1', 'member').run();
  await d1.prepare('INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('acc-ada-cash', 'season-1', 'member', 'test-member-ada', 'member-cash', 'Member Cash', 'asset').run();

  const response = await mf.dispatchFetch('https://sandbox.local/api/sandbox/finances?owner=test-member-ada', {
    headers: { 'x-sandbox-test-user': 'test-member-ada' }
  });
  const responseText = await response.text();
  assert.equal(response.status, 200, responseText);
  const body = JSON.parse(responseText);
  assert.equal(body.ownerId, 'test-member-ada');
  assert.equal(body.availableCash, 0);
});

test('actual D1 executes the atomic rate-limit check and increment', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  await d1.prepare(`CREATE TABLE auth_rate_limits (
    bucket TEXT NOT NULL,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (bucket, window_start)
  )`).run();
  const db = createD1Db(d1);
  const results = await Promise.all(
    Array.from({ length: 4 }, () => checkRateLimit(db, 'real-d1:bucket', { limit: 2, now: 1000 }))
  );
  assert.equal(results.filter((result) => result.allowed).length, 2);
  assert.equal(results.filter((result) => !result.allowed).length, 2);
  const row = await db.get('SELECT count FROM auth_rate_limits WHERE bucket = ?', ['real-d1:bucket']);
  assert.equal(row.count, 2);
});

test('actual D1 allows only one concurrent password-reset redemption', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  const statements = [
    'CREATE TABLE members (id TEXT PRIMARY KEY, password_hash TEXT)',
    `CREATE TABLE password_resets (
      id TEXT PRIMARY KEY, member_id TEXT, token_hash TEXT UNIQUE,
      requested_by TEXT, requested_by_admin_id TEXT, expires_at TEXT,
      created_at TEXT, used_at TEXT, redemption_id TEXT
    )`,
    `CREATE TABLE sessions (
      id TEXT PRIMARY KEY, member_id TEXT, token_hash TEXT, created_at TEXT,
      expires_at TEXT, revoked_at TEXT, user_agent TEXT
    )`
  ];
  for (const sql of statements) await d1.prepare(sql).run();
  await d1.prepare('INSERT INTO members (id, password_hash) VALUES (?, ?)').bind('member-alice', 'old-hash').run();
  const rawToken = 'real-d1-reset-token';
  const tokenHash = await hashToken(rawToken);
  await d1.prepare(`INSERT INTO password_resets
    (id, member_id, token_hash, requested_by, expires_at, created_at)
    VALUES (?, ?, ?, 'member', ?, ?)`)
    .bind('reset-1', 'member-alice', tokenHash, '2099-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z').run();
  await d1.prepare(`INSERT INTO sessions
    (id, member_id, token_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?)`)
    .bind('session-1', 'member-alice', 'session-hash', '2026-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z').run();

  const db = createD1Db(d1);
  const originalGet = db.get.bind(db);
  let reads = 0;
  let release;
  const bothRead = new Promise((resolve) => { release = resolve; });
  db.get = async (sql, params) => {
    const row = await originalGet(sql, params);
    if (sql.includes('FROM password_resets WHERE token_hash')) {
      reads += 1;
      if (reads === 2) release();
      await bothRead;
    }
    return row;
  };
  const env = { PASSWORD_ITERATIONS: '10000' };
  const request = new Request('https://sandbox.local/api/sandbox/auth/reset-password', { method: 'POST' });
  const makeBody = (newPassword) => ({ token: rawToken, newPassword, passwordConfirmation: newPassword });
  const firstPassword = 'RealD1FirstPassword123!';
  const secondPassword = 'RealD1SecondPassword456!';
  const results = await Promise.all([
    resetPassword({ db, env, request, body: makeBody(firstPassword) }),
    resetPassword({ db, env, request, body: makeBody(secondPassword) })
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 400]);
  const member = await db.get('SELECT password_hash FROM members WHERE id = ?', ['member-alice']);
  const firstWorks = await verifyPassword(firstPassword, member.password_hash, env);
  const secondWorks = await verifyPassword(secondPassword, member.password_hash, env);
  assert.notEqual(firstWorks, secondWorks);
  const session = await db.get('SELECT revoked_at FROM sessions WHERE id = ?', ['session-1']);
  assert.ok(session.revoked_at);
});

test('actual D1 applies engine migrations and completes a scheduled tick', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  for (const migration of [
    '0001_sandbox_core.sql',
    '0002_sandbox_economy.sql',
    '0003_sandbox_ventures.sql',
    '0004_sandbox_research_stewardship.sql',
    '0005_sandbox_identity.sql',
    '0008_sandbox_engine_reliability.sql'
  ]) {
    for (const statement of splitSqlStatements(readFileSync(path.join(projectRoot, 'migrations', migration), 'utf8'))) {
      await d1.prepare(statement).run();
    }
  }
  const db = createD1Db(d1);
  const start = '2026-12-19T00:00:00.000Z';
  await initializeEconomy({ db, seasonId: 'season-1', openingSupply: 100, dayLengthHours: 24, nowUtc: start });
  const result = await runScheduledTick({ db, nowUtc: '2026-12-20T00:00:00.000Z' });
  assert.equal(result.daysProcessed, 1);
  const run = await db.get("SELECT status FROM engine_runs WHERE season_id = 'season-1' AND day = 1");
  assert.equal(run.status, 'completed');
  const supply = await getSupplyProjection(db, 'season-1');
  assert.equal(supply.reconciled, true);
  assert.equal(supply.outstandingOrbs, 100);
});

test('real D1 applies the loan affordability migration without rewriting existing rows', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  await d1.prepare('CREATE TABLE loans (id TEXT PRIMARY KEY, principal INTEGER NOT NULL)').run();
  await d1.prepare("INSERT INTO loans (id, principal) VALUES ('loan-old', 100)").run();
  const migration = readFileSync(path.join(projectRoot, 'migrations', '0042_sandbox_loan_affordability.sql'), 'utf8');
  for (const statement of splitSqlStatements(migration)) await d1.prepare(statement).run();
  const row = await d1.prepare('SELECT * FROM loans WHERE id = ?').bind('loan-old').first();
  assert.equal(row.principal, 100);
  assert.equal(row.repayment_eligible, null);
  assert.equal(row.repayment_assessment_json, null);
  assert.equal(row.repayment_assessed_at, null);
});

test('real D1 applies the background household migration', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  for (const table of ['seasons', 'ventures', 'journal_entries']) {
    await d1.prepare(`CREATE TABLE ${table} (id TEXT PRIMARY KEY)`).run();
  }
  await d1.prepare("INSERT INTO seasons (id) VALUES ('season-1')").run();
  const migration = readFileSync(path.join(projectRoot, 'migrations', '0043_sandbox_background_households.sql'), 'utf8');
  for (const statement of splitSqlStatements(migration)) await d1.prepare(statement).run();
  const householdTable = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'background_households'").first();
  const wageTable = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'background_wages'").first();
  assert.equal(householdTable.name, 'background_households');
  assert.equal(wageTable.name, 'background_wages');
});

test('health endpoint verifies required tables without authentication or member data', async (t) => {
  const mf = await createLocalWorker(t);
  const d1 = await mf.getD1Database('DB');
  for (const table of ['journal_entries', 'sessions', 'seasons']) {
    await d1.prepare(`CREATE TABLE ${table} (id TEXT PRIMARY KEY)`).run();
  }
  const healthy = await mf.dispatchFetch('https://sandbox.local/api/sandbox/health');
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await healthy.json(), { status: 'ok', database: 'connected', ledger: 'available' });

  await d1.prepare('DROP TABLE journal_entries').run();
  const degraded = await mf.dispatchFetch('https://sandbox.local/api/sandbox/health');
  assert.equal(degraded.status, 503);
  assert.deepEqual(await degraded.json(), { status: 'degraded', error: 'database_not_ready' });
});
