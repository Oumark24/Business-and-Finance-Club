import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';
import { ensureBackgroundPopulation } from '../src/sandbox/server/resident-service.js';

test('all sandbox migrations apply in order on a fresh SQLite database', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
  for (const table of ['journal_entries', 'journal_lines', 'ventures', 'onboarding_progress', 'steward_actions', 'admin_audit_events']) {
    assert.ok(tables.has(table), `missing table ${table}`);
  }
  const triggers = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'trigger'").map((row) => row.name));
  assert.ok(triggers.has('journal_entries_immutable_update'));
  assert.ok(triggers.has('onboarding_progress_review_immutable_update'));
  assert.ok(triggers.has('steward_actions_immutable_update'));
});

test('loan affordability migration preserves existing loan rows', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0042_sandbox_loan_affordability.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO loans
      (id, season_id, borrower_type, borrower_id, principal, rate_apr_bps, rate_type,
       term_days, payment_interval_days, next_payment_day, last_payment_day, status,
       idempotency_key, created_at)
      VALUES ('loan-old', 'season-old', 'resident', 'member-old', 100, 500, 'fixed',
              90, 30, 30, 0, 'pending', 'loan-old-key', '2026-01-01T00:00:00.000Z');
  `);
  db.sqlite.exec(loadMigration('0042_sandbox_loan_affordability.sql'));
  const loan = db.get('SELECT * FROM loans WHERE id = ?', ['loan-old']);
  assert.equal(loan.principal, 100);
  assert.equal(loan.status, 'pending');
  assert.equal(loan.repayment_eligible, null);
  assert.equal(loan.repayment_assessment_json, null);
  assert.equal(loan.repayment_assessed_at, null);
});

test('background household migration preserves an existing population and activates once', async (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0043_sandbox_background_households.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO residents
      (id, season_id, alias, background, population_tier, path, spending_weight, status, created_at)
      VALUES ('background:season-old:1', 'season-old', 'Existing Background', '', 'background',
              'earner', 2, 'active', '2026-01-01T00:00:00.000Z');
  `);
  const before = db.get("SELECT * FROM residents WHERE id = 'background:season-old:1'");
  db.sqlite.exec(loadMigration('0043_sandbox_background_households.sql'));
  assert.deepEqual(db.get("SELECT * FROM residents WHERE id = 'background:season-old:1'"), before);
  assert.equal(await ensureBackgroundPopulation({ db, seasonId: 'season-old', occurredAt: '2026-01-02T00:00:00.000Z' }), 1);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM background_households WHERE season_id = 'season-old'")).n, 1);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM residents WHERE season_id = 'season-old' AND population_tier = 'background'")).n, 1);
});

test('calendar academic-period migration preserves upgraded rows and nullable provenance', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0044_sandbox_calendar_academic_periods.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO schools (id, name, status, active_economy_id, created_at)
      VALUES ('school:season-old', 'Existing School', 'active', 'season-old', '2026-01-01T00:00:00.000Z');
    UPDATE seasons SET school_id = 'school:season-old' WHERE id = 'season-old';
    INSERT INTO members (id, alias, created_at) VALUES ('member-old', 'Old Member', '2026-01-01T00:00:00.000Z');
    INSERT INTO school_calendar_imports
      (id, season_id, actor_id, source, start_date, end_date, row_count, idempotency_key, payload_json, created_at, academic_year, time_zone)
      VALUES ('import-old', 'season-old', 'member-old', 'Official source', '2026-09-10', '2026-09-11', 2,
              'import-old-key', '{"days":[]}', '2026-01-01T00:00:00.000Z', '2026-27', 'America/New_York');
    INSERT INTO school_calendar_days (season_id, date, is_session, label, is_exam)
      VALUES ('season-old', '2026-09-10', 1, 'Existing session', 0);
  `);
  const beforeImport = db.get("SELECT * FROM school_calendar_imports WHERE id = 'import-old'");
  const beforeDay = db.get("SELECT * FROM school_calendar_days WHERE season_id = 'season-old' AND date = '2026-09-10'");
  db.sqlite.exec(loadMigration('0044_sandbox_calendar_academic_periods.sql'));
  const afterImport = db.get("SELECT * FROM school_calendar_imports WHERE id = 'import-old'");
  const afterDay = db.get("SELECT * FROM school_calendar_days WHERE season_id = 'season-old' AND date = '2026-09-10'");
  assert.equal(afterImport.source, beforeImport.source);
  assert.equal(afterImport.payload_json, beforeImport.payload_json);
  assert.equal(afterImport.academic_period_id, null);
  assert.equal(afterDay.label, beforeDay.label);
  assert.equal(afterDay.is_session, beforeDay.is_session);
  assert.equal(afterDay.academic_period_id, null);
});

test('background labor allocation migration preserves immutable wage history', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0045_sandbox_background_labor_allocation.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
      VALUES ('venture-old', 'season-old', 'Old Cafe', 'food', 'queens', 'Coffee', 100, 20, 10, 'active', '2026-01-01T00:00:00.000Z');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category)
      VALUES ('account-old', 'season-old', 'venture', 'venture-old', 'cash', 'Old Cash', 'asset');
    INSERT INTO journal_entries (id, season_id, idempotency_key, memo, occurred_at, created_at)
      VALUES ('entry-old', 'season-old', 'wage-old', 'Old wage', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO journal_lines (id, entry_id, account_id, description, debit, credit)
      VALUES ('line-old', 'entry-old', 'account-old', 'Old wage line', 100, 0);
    INSERT INTO background_households (id, season_id, name, status, created_at)
      VALUES ('household-old', 'season-old', 'Old Household', 'active', '2026-01-01T00:00:00.000Z');
    INSERT INTO background_wages
      (id, venture_id, season_id, household_id, industry, day, amount, idempotency_key, journal_entry_id, created_at)
      VALUES ('wage-old', 'venture-old', 'season-old', 'household-old', 'food', 1, 100,
              'wage-old-key', 'entry-old', '2026-01-01T00:00:00.000Z');
  `);
  const before = db.get("SELECT * FROM background_wages WHERE id = 'wage-old'");
  db.sqlite.exec(loadMigration('0045_sandbox_background_labor_allocation.sql'));
  const after = db.get("SELECT * FROM background_wages WHERE id = 'wage-old'");
  assert.equal(after.amount, before.amount);
  assert.equal(after.journal_entry_id, before.journal_entry_id);
  assert.equal(after.labor_weight, null);
  assert.throws(() => db.sqlite.exec("UPDATE background_wages SET amount = 101 WHERE id = 'wage-old'"), /immutable/);
});

test('resident assignment migration backfills only unambiguous periods and enforces exclusive control', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0046_sandbox_resident_assignment_periods.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO schools (id, name, status, active_economy_id, created_at)
      VALUES ('school:season-old', 'Existing School', 'active', 'season-old', '2026-01-01T00:00:00.000Z');
    UPDATE seasons SET school_id = 'school:season-old' WHERE id = 'season-old';
    INSERT INTO members (id, alias, created_at) VALUES
      ('member-one', 'One', '2026-01-01T00:00:00.000Z'),
      ('member-two', 'Two', '2026-01-01T00:00:00.000Z');
    INSERT INTO residents (id, season_id, alias, population_tier, path, status, created_at) VALUES
      ('resident-one', 'season-old', 'Resident One', 'detailed', 'earner', 'active', '2026-01-01T00:00:00.000Z'),
      ('resident-two', 'season-old', 'Resident Two', 'detailed', 'earner', 'active', '2026-01-01T00:00:00.000Z');
    INSERT INTO academic_periods (id, school_id, season_id, name, starts_on, ends_on, created_at) VALUES
      ('period-old-one', 'school:season-old', 'season-old', '2026-27', '2026-09-01', '2026-12-31', '2026-01-01T00:00:00.000Z'),
      ('period-old-two', 'school:season-old', 'season-old', '2027-28', '2027-01-01', '2027-06-30', '2026-01-01T00:00:00.000Z');
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, assignment_index, school_session_days, status, assigned_at, ended_at)
      VALUES
      ('assignment-old-one', 'season-old', 'resident-one', 'member-one', 1, 60, 'completed', '2026-10-01T00:00:00.000Z', '2026-10-02T00:00:00.000Z'),
      ('assignment-old-two', 'season-old', 'resident-two', 'member-two', 1, 60, 'completed', '2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z'),
      ('assignment-outside', 'season-old', 'resident-one', 'member-one', 2, 60, 'completed', '2025-01-01T00:00:00.000Z', '2025-01-02T00:00:00.000Z');
  `);
  db.sqlite.exec(loadMigration('0046_sandbox_resident_assignment_periods.sql'));
  assert.equal(db.get("SELECT academic_period_id FROM resident_assignments WHERE id = 'assignment-old-one'").academic_period_id, 'period-old-one');
  assert.equal(db.get("SELECT academic_period_id FROM resident_assignments WHERE id = 'assignment-old-two'").academic_period_id, 'period-old-two');
  assert.equal(db.get("SELECT academic_period_id FROM resident_assignments WHERE id = 'assignment-outside'").academic_period_id, null);

  db.sqlite.prepare(`
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, academic_period_id, assignment_index, school_session_days, status, assigned_at)
    VALUES ('active-one', 'season-old', 'resident-one', 'member-one', 'period-old-two', 3, 1, 'active', '2027-01-03T00:00:00.000Z')
  `).run();
  assert.throws(() => db.sqlite.prepare(`
    INSERT INTO resident_assignments
      (id, season_id, resident_id, member_id, academic_period_id, assignment_index, school_session_days, status, assigned_at)
    VALUES ('active-duplicate', 'season-old', 'resident-one', 'member-two', 'period-old-two', 2, 1, 'active', '2027-01-03T00:00:00.000Z')
  `).run(), /UNIQUE constraint failed/);
});

test('closure customer metric migration preserves legacy closure rows', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql') && file < '0047_sandbox_closure_customer_metrics.sql')
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-old', 'Existing Economy', 'active', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO members (id, alias, created_at) VALUES ('member-old', 'Old Member', '2026-01-01T00:00:00.000Z');
    INSERT INTO ventures
      (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
      VALUES ('venture-old', 'season-old', 'Old Cafe', 'food', 'queens', 'Coffee', 100, 20, 10, 'closed', '2026-01-01T00:00:00.000Z');
    INSERT INTO venture_closures
      (id, venture_id, season_id, requested_by, revenue, employee_count, customer_count,
       market_share_bps, impact_level, approval_required, status, idempotency_key, created_at, closed_at)
      VALUES ('closure-old', 'venture-old', 'season-old', 'member-old', 0, 0, 100,
              10000, 'low', 0, 'closed', 'closure-old-key', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  `);
  const before = db.get("SELECT * FROM venture_closures WHERE id = 'closure-old'");
  db.sqlite.exec(loadMigration('0047_sandbox_closure_customer_metrics.sql'));
  const after = db.get("SELECT * FROM venture_closures WHERE id = 'closure-old'");
  assert.equal(after.customer_count, before.customer_count);
  assert.equal(after.revenue, before.revenue);
  assert.equal(after.units_sold, null);
  assert.equal(after.sales_transactions, null);
  assert.equal(after.verified_customer_count, null);
  assert.equal(after.customer_measurement, null);
});
