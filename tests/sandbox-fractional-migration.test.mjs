import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const T0 = '2026-12-19T00:00:00.000Z';
const FRACTIONAL_MIGRATION = '0016_sandbox_fractional_orbs.sql';
const migrationsDirectory = new URL('../migrations/', import.meta.url);
const legacyMigrations = readdirSync(migrationsDirectory)
  .filter((file) => file.endsWith('.sql') && file < FRACTIONAL_MIGRATION)
  .sort();

function applyMigration(db, file) {
  db.exec(readFileSync(new URL(file, migrationsDirectory), 'utf8'));
}

function createLegacyDb(t) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const file of legacyMigrations) applyMigration(db, file);
  t.after(() => db.close());
  return db;
}

function one(db, sql, ...params) {
  return db.prepare(sql).get(...params);
}

function all(db, sql, ...params) {
  return db.prepare(sql).all(...params);
}

function seedLegacyRows(db) {
  db.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
    VALUES ('season-1', 'Legacy season', 'active', 1000, '${T0}');

    INSERT INTO members (id, alias, created_at) VALUES
      ('member-1', 'Ada', '${T0}'),
      ('member-2', 'Grace', '${T0}');

    INSERT INTO memberships (id, member_id, season_id, role)
    VALUES
      ('membership-1', 'member-1', 'season-1', 'member'),
      ('membership-2', 'member-2', 'season-1', 'member');

    INSERT INTO accounts
      (id, season_id, owner_type, owner_id, code, name, category, statement_group)
    VALUES
      ('acc-cash', 'season-1', 'member', 'member-1', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('acc-control', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Control', 'equity', 'currency_control'),
      ('acc-treasury', 'season-1', 'city', 'city-treasury', 'treasury-cash', 'Treasury Cash', 'asset', 'cash'),
      ('acc-venture-cash', 'season-1', 'venture', 'venture-1', 'venture-cash', 'Venture Cash', 'asset', 'cash'),
      ('acc-zero', 'season-1', 'member', 'member-2', 'zero-cash', 'Zero Cash', 'asset', 'cash');

    INSERT INTO simulation_clock
      (season_id, last_completed_day, last_completed_at, updated_at)
    VALUES ('season-1', 4, '${T0}', '${T0}');
  `);

  const policyConfig = {
    dayLengthHours: 3.5,
    daysPerRealDay: 3.5,
    baselineDemandEnabled: false,
    rootWage: 999,
    paths: {
      earner: {
        startingCash: 500,
        wage: 100,
        livingCost: 40,
        rent: 20,
        tax: 10,
        note: 'keep this non-money field'
      },
      operator: { wage: 50 },
      investor: { startingCash: 700, tax: 0 },
      custom: { rent: 7, quantity: 2 }
    }
  };
  db.prepare(`INSERT INTO policy_versions
    (id, season_id, version, effective_from_day, config_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run('policy-1', 'season-1', 1, 0, JSON.stringify(policyConfig), T0);

  db.exec(`
    INSERT INTO journal_entries
      (id, season_id, policy_version_id, idempotency_key, memo, occurred_at, reverses_entry_id, created_at)
    VALUES
      ('entry-1', 'season-1', 'policy-1', 'entry-key-1', 'Legacy balanced entry', '${T0}', NULL, '${T0}');

    INSERT INTO journal_lines (id, entry_id, account_id, description, debit, credit) VALUES
      ('line-1', 'entry-1', 'acc-cash', 'Cash debit', 25, 0),
      ('line-2', 'entry-1', 'acc-control', 'Control credit', 0, 25),
      ('line-3', 'entry-1', 'acc-treasury', 'Treasury debit', 10, 0),
      ('line-4', 'entry-1', 'acc-control', 'Control credit 2', 0, 10);

    -- Deliberately drift the cache. 0016 must rebuild it from journal_lines,
    -- not merely multiply the stale cache values.
    INSERT INTO balance_cache (account_id, debit_total, credit_total) VALUES
      ('acc-cash', 999, 0),
      ('acc-control', 0, 999),
      ('acc-zero', 0, 0);

    INSERT INTO engine_runs
      (id, season_id, day, policy_version_id, idempotency_key,
       period_started_at, period_ended_at, started_at, completed_at, status,
       claim_token, error_message, updated_at)
    VALUES
      ('run-1', 'season-1', 2, 'policy-1', 'run-key-1',
       '${T0}', '${T0}', '${T0}', '${T0}', 'completed', NULL, NULL, '${T0}');

    INSERT INTO engine_events
      (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
       status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
    VALUES
      ('event-1', 'season-1', 0, 'opening-issuance', 'city:season-1', 'event-key-1',
       'issuance', 1000, 'posted', 'entry-1', 'policy-1', 'acc-treasury', 'acc-control', '${T0}');

    INSERT INTO arrears
      (id, season_id, member_id, debtor_type, debtor_id, creditor_type, creditor_id,
       day, rule, amount, status, created_at, settled_at, settlement_entry_id)
    VALUES
      ('arrears-1', 'season-1', 'member-1', 'member', 'member-1', 'city', 'city-treasury',
       2, 'rent', 7, 'open', '${T0}', NULL, NULL);

    INSERT INTO engine_snapshots
      (id, season_id, day, outstanding_orbs, total_cash, issued_orbs, destroyed_orbs,
       policy_version_id, created_at)
    VALUES
      ('snapshot-1', 'season-1', 2, 500, 300, 100, 20, 'policy-1', '${T0}');

    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
    VALUES
      ('venture-1', 'season-1', 'Venture', 'retail', 'manhattan', 'Practice offer',
       12, 5, 3, 'active', '${T0}');

    INSERT INTO venture_owners (venture_id, member_id, share) VALUES
      ('venture-1', 'member-1', 60),
      ('venture-1', 'member-2', 40);

    INSERT INTO venture_sales
      (id, venture_id, season_id, buyer_id, quantity, total_amount, idempotency_key, journal_entry_id, created_at)
    VALUES
      ('sale-1', 'venture-1', 'season-1', 'member-2', 3, 36, 'sale-key-1', 'entry-1', '${T0}');

    INSERT INTO equity_contributions
      (id, venture_id, season_id, investor_id, amount, ownership_share, idempotency_key, journal_entry_id, created_at)
    VALUES
      ('equity-1', 'venture-1', 'season-1', 'member-2', 8, 25, 'equity-key-1', 'entry-1', '${T0}');

    INSERT INTO distributions
      (id, venture_id, season_id, amount, idempotency_key, journal_entry_id, created_at, requested_by)
    VALUES
      ('distribution-1', 'venture-1', 'season-1', 4, 'distribution-key-1', 'entry-1', '${T0}', 'member-1');

    INSERT INTO venture_restocks
      (id, venture_id, season_id, amount, requested_by, idempotency_key, journal_entry_id, created_at)
    VALUES
      ('restock-1', 'venture-1', 'season-1', 6, 'member-1', 'restock-key-1', 'entry-1', '${T0}');

    INSERT INTO venture_expenses
      (id, venture_id, season_id, category, amount, memo, requested_by, idempotency_key, journal_entry_id, created_at)
    VALUES
      ('expense-1', 'venture-1', 'season-1', 'rent', 2, 'Rent', 'member-1', 'expense-key-1', 'entry-1', '${T0}');

    INSERT INTO ownership_grants
      (id, venture_id, season_id, grantee_id, amount, requested_share, idempotency_key, created_at)
    VALUES
      ('grant-1', 'venture-1', 'season-1', 'member-2', 9, 10, 'grant-key-1', '${T0}');

    INSERT INTO ownership_grant_consents (grant_id, owner_id, decision, created_at)
    VALUES ('grant-1', 'member-1', 'accepted', '${T0}');

    INSERT INTO ownership_grant_outcomes
      (grant_id, decision, journal_entry_id, resolved_at, resolved_by)
    VALUES ('grant-1', 'accepted', 'entry-1', '${T0}', 'member-1');
  `);
}

function schemaObjects(db, type) {
  return all(db, "SELECT name, sql FROM sqlite_master WHERE type = ? ORDER BY name", type);
}

test('0016 converts whole-Orb rows, preserves constraints, and reconciles balances', (t) => {
  const db = createLegacyDb(t);
  seedLegacyRows(db);
  const triggersBefore = schemaObjects(db, 'trigger');
  const indexesBefore = schemaObjects(db, 'index');
  const legacyMarker = all(db, "PRAGMA table_info('seasons')").find((column) => column.name === 'money_scale');
  assert.equal(legacyMarker, undefined, 'the pre-0016 fixture is a legacy scale-1 schema');

  applyMigration(db, FRACTIONAL_MIGRATION);

  // The marker is explicit for existing rows and for newly inserted rows.
  const marker = all(db, "PRAGMA table_info('seasons')").find((column) => column.name === 'money_scale');
  assert.ok(marker, 'seasons.money_scale must exist');
  assert.equal(marker.type, 'INTEGER');
  assert.equal(marker.notnull, 1);
  assert.equal(marker.dflt_value, '100');
  assert.equal(one(db, "SELECT money_scale FROM seasons WHERE id = 'season-1'").money_scale, 100);
  db.prepare(`INSERT INTO seasons (id, name, status, opening_supply, created_at)
              VALUES (?, ?, ?, ?, ?)`)
    .run('season-new', 'New season', 'draft', 0, T0);
  assert.equal(one(db, "SELECT money_scale FROM seasons WHERE id = 'season-new'").money_scale, 100);

  // Exact integer-hundredths conversion for every typed money column.
  assert.equal(one(db, "SELECT opening_supply FROM seasons WHERE id = 'season-1'").opening_supply, 100000);
  assert.equal(one(db, "SELECT amount FROM engine_events WHERE id = 'event-1'").amount, 100000);
  assert.equal(one(db, "SELECT amount FROM arrears WHERE id = 'arrears-1'").amount, 700);
  assert.deepEqual(
    { ...one(db, "SELECT outstanding_orbs, total_cash, issued_orbs, destroyed_orbs FROM engine_snapshots WHERE id = 'snapshot-1'") },
    { outstanding_orbs: 50000, total_cash: 30000, issued_orbs: 10000, destroyed_orbs: 2000 }
  );
  assert.deepEqual(
    { ...one(db, "SELECT price, unit_cost, operating_costs FROM ventures WHERE id = 'venture-1'") },
    { price: 1200, unit_cost: 500, operating_costs: 300 }
  );
  assert.equal(one(db, "SELECT total_amount FROM venture_sales WHERE id = 'sale-1'").total_amount, 3600);
  assert.equal(one(db, "SELECT amount FROM equity_contributions WHERE id = 'equity-1'").amount, 800);
  assert.equal(one(db, "SELECT amount FROM distributions WHERE id = 'distribution-1'").amount, 400);
  assert.equal(one(db, "SELECT amount FROM venture_restocks WHERE id = 'restock-1'").amount, 600);
  assert.equal(one(db, "SELECT amount FROM venture_expenses WHERE id = 'expense-1'").amount, 200);
  assert.equal(one(db, "SELECT amount FROM ownership_grants WHERE id = 'grant-1'").amount, 900);
  assert.deepEqual(
    all(db, "SELECT id, debit, credit FROM journal_lines ORDER BY id").map((row) => ({ ...row })),
    [
      { id: 'line-1', debit: 2500, credit: 0 },
      { id: 'line-2', debit: 0, credit: 2500 },
      { id: 'line-3', debit: 1000, credit: 0 },
      { id: 'line-4', debit: 0, credit: 1000 }
    ]
  );

  // Non-money fields retain their original values and types.
  assert.equal(one(db, "SELECT quantity FROM venture_sales WHERE id = 'sale-1'").quantity, 3);
  assert.equal(one(db, "SELECT ownership_share FROM equity_contributions WHERE id = 'equity-1'").ownership_share, 25);
  assert.equal(one(db, "SELECT requested_share FROM ownership_grants WHERE id = 'grant-1'").requested_share, 10);
  assert.deepEqual(all(db, "SELECT member_id, share FROM venture_owners ORDER BY member_id").map((row) => ({ ...row })), [
    { member_id: 'member-1', share: 60 },
    { member_id: 'member-2', share: 40 }
  ]);
  assert.equal(one(db, "SELECT day FROM engine_events WHERE id = 'event-1'").day, 0);
  assert.equal(one(db, "SELECT day FROM arrears WHERE id = 'arrears-1'").day, 2);
  assert.equal(one(db, "SELECT day FROM engine_snapshots WHERE id = 'snapshot-1'").day, 2);
  assert.equal(one(db, "SELECT last_completed_day FROM simulation_clock WHERE season_id = 'season-1'").last_completed_day, 4);
  assert.equal(one(db, "SELECT day FROM engine_runs WHERE id = 'run-1'").day, 2);
  assert.equal(one(db, "SELECT version FROM policy_versions WHERE id = 'policy-1'").version, 1);
  assert.equal(one(db, "SELECT effective_from_day FROM policy_versions WHERE id = 'policy-1'").effective_from_day, 0);

  // Only policy money keys are scaled; clock/config evidence and unrelated
  // JSON fields retain their values and structure.
  const config = JSON.parse(one(db, "SELECT config_json FROM policy_versions WHERE id = 'policy-1'").config_json);
  assert.equal(config.dayLengthHours, 3.5);
  assert.equal(config.daysPerRealDay, 3.5);
  assert.equal(config.baselineDemandEnabled, false);
  assert.equal(config.rootWage, 999);
  assert.deepEqual(config.paths.earner, {
    startingCash: 50000,
    wage: 10000,
    livingCost: 4000,
    rent: 2000,
    tax: 1000,
    note: 'keep this non-money field'
  });
  assert.deepEqual(config.paths.operator, { wage: 5000 });
  assert.deepEqual(config.paths.investor, { startingCash: 70000, tax: 0 });
  assert.deepEqual(config.paths.custom, { rent: 700, quantity: 2 });

  // The cache is rebuilt from scaled journal lines, including zero rows, and
  // the original entry remains balanced at exactly 100x its legacy total.
  assert.deepEqual(
    all(db, "SELECT account_id, debit_total, credit_total FROM balance_cache ORDER BY account_id").map((row) => ({ ...row })),
    [
      { account_id: 'acc-cash', debit_total: 2500, credit_total: 0 },
      { account_id: 'acc-control', debit_total: 0, credit_total: 3500 },
      { account_id: 'acc-treasury', debit_total: 1000, credit_total: 0 },
      { account_id: 'acc-venture-cash', debit_total: 0, credit_total: 0 },
      { account_id: 'acc-zero', debit_total: 0, credit_total: 0 }
    ]
  );
  const entryTotals = one(db, "SELECT SUM(debit) AS debit, SUM(credit) AS credit FROM journal_lines WHERE entry_id = 'entry-1'");
  assert.equal(entryTotals.debit, 3500);
  assert.equal(entryTotals.credit, 3500);
  const cacheMismatches = all(db, `
    SELECT a.id
    FROM accounts AS a
    LEFT JOIN balance_cache AS bc ON bc.account_id = a.id
    LEFT JOIN (
      SELECT account_id, SUM(debit) AS debit, SUM(credit) AS credit
      FROM journal_lines GROUP BY account_id
    ) AS jl ON jl.account_id = a.id
    WHERE COALESCE(bc.debit_total, 0) != COALESCE(jl.debit, 0)
       OR COALESCE(bc.credit_total, 0) != COALESCE(jl.credit, 0)
  `);
  assert.deepEqual(cacheMismatches, []);
  assert.deepEqual(all(db, 'PRAGMA foreign_key_check'), []);

  // All pre-existing indexes and triggers remain present; the restored
  // immutable triggers still reject writes after the migration.
  assert.deepEqual(schemaObjects(db, 'index'), indexesBefore);
  assert.deepEqual(schemaObjects(db, 'trigger'), triggersBefore);
  assert.throws(() => db.exec("UPDATE journal_entries SET memo = 'changed' WHERE id = 'entry-1'"), /immutable/);
  assert.throws(() => db.exec("UPDATE journal_lines SET debit = 1 WHERE id = 'line-1'"), /immutable/);
  assert.throws(() => db.exec("DELETE FROM journal_lines WHERE id = 'line-1'"), /immutable/);
  assert.throws(() => db.exec("UPDATE policy_versions SET version = 9 WHERE id = 'policy-1'"), /immutable/);
  assert.throws(() => db.exec("UPDATE ownership_grants SET amount = 1 WHERE id = 'grant-1'"), /immutable/);
  assert.throws(() => db.exec("DELETE FROM ownership_grant_consents WHERE grant_id = 'grant-1'"), /immutable/);
  assert.throws(
    () => db.prepare(`INSERT INTO journal_lines (id, entry_id, account_id, debit, credit)
                      VALUES ('bad-line', 'missing-entry', 'acc-cash', 1, 0)`).run(),
    /FOREIGN KEY constraint failed/
  );
  assert.throws(() => db.exec("DELETE FROM accounts WHERE id = 'acc-cash'"), /FOREIGN KEY constraint failed/);
});

test('0016 leaves a fresh schema ready for integer hundredths', (t) => {
  const db = createLegacyDb(t);
  applyMigration(db, FRACTIONAL_MIGRATION);

  assert.equal(one(db, 'SELECT COUNT(*) AS count FROM seasons').count, 0);
  assert.equal(one(db, 'SELECT COUNT(*) AS count FROM journal_lines').count, 0);
  assert.equal(one(db, 'SELECT COUNT(*) AS count FROM balance_cache').count, 0);
  const marker = all(db, "PRAGMA table_info('seasons')").find((column) => column.name === 'money_scale');
  assert.ok(marker, 'fresh schemas must also contain seasons.money_scale');
  assert.equal(marker.dflt_value, '100');
  assert.equal(one(db, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seasons'").sql.includes('money_scale'), true);
});

test('0019 and 0021 preserve scaled business history and inventory basis', (t) => {
  const db = createLegacyDb(t);
  seedLegacyRows(db);
  applyMigration(db, FRACTIONAL_MIGRATION);
  applyMigration(db, '0017_sandbox_school_tenants.sql');
  applyMigration(db, '0018_sandbox_venture_applications.sql');
  applyMigration(db, '0019_sandbox_business_operations.sql');
  applyMigration(db, '0021_sandbox_inventory_cost_basis.sql');

  assert.equal(one(db, "SELECT inventory_unit_cost FROM ventures WHERE id = 'venture-1'").inventory_unit_cost, 500);
  assert.equal(one(db, "SELECT total_amount FROM venture_sales WHERE id = 'sale-1'").total_amount, 3600);
  assert.equal(one(db, "SELECT buyer_type FROM venture_sales WHERE id = 'sale-1'").buyer_type, 'member');
  assert.equal(one(db, "SELECT amount FROM venture_expenses WHERE id = 'expense-1'").amount, 200);
  assert.equal(one(db, "SELECT requested_by FROM venture_expenses WHERE id = 'expense-1'").requested_by, 'member-1');

  db.prepare(`INSERT INTO venture_sales
    (id, venture_id, season_id, buyer_id, buyer_type, buyer_account_id, quantity, total_amount, idempotency_key, journal_entry_id, created_at)
    VALUES ('market-sale', 'venture-1', 'season-1', NULL, 'market', 'acc-treasury', 1, 125, 'market-sale-key', 'entry-1', ?)`)
    .run(T0);
  db.prepare(`INSERT INTO venture_expenses
    (id, venture_id, season_id, category, amount, memo, requested_by, idempotency_key, journal_entry_id, created_at)
    VALUES ('system-expense', 'venture-1', 'season-1', 'operating', 50, 'Automatic', NULL, 'system-expense-key', 'entry-1', ?)`)
    .run(T0);
  assert.equal(one(db, "SELECT buyer_id FROM venture_sales WHERE id = 'market-sale'").buyer_id, null);
  assert.equal(one(db, "SELECT requested_by FROM venture_expenses WHERE id = 'system-expense'").requested_by, null);
  assert.deepEqual(all(db, 'PRAGMA foreign_key_check'), []);
});
