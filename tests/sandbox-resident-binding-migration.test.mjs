import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { createNodeSqliteDb, loadMigration } from './sandbox-test-db.mjs';

const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((file) => file.endsWith('.sql')).sort();
const beforeActorBinding = migrations.filter((file) => file < '0032_sandbox_resident_actor_bindings.sql');
const T0 = '2026-12-19T00:00:00.000Z';

test('resident actor-binding migration preserves upgraded financial rows', (t) => {
  const db = createNodeSqliteDb({ migrations: beforeActorBinding });
  t.after(() => db.sqlite.close());
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at) VALUES
      ('season-old', 'Old economy', 'active', 10000, '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES ('member-old', 'Old member', '${T0}');
    INSERT INTO residents (id, season_id, alias, population_tier, path, status, created_at) VALUES
      ('resident-old', 'season-old', 'Resident old', 'detailed', 'earner', 'active', '${T0}');
    INSERT INTO member_savings (season_id, member_id, resident_id, apr_bps, last_interest_day) VALUES
      ('season-old', 'member-old', NULL, 200, 30);
    INSERT INTO savings_goals
      (id, season_id, member_id, resident_id, name, target_amount, monthly_contribution, idempotency_key, created_at, updated_at) VALUES
      ('goal-old', 'season-old', 'member-old', NULL, 'Old goal', 5000, 100, 'goal-old-key', '${T0}', '${T0}');
    INSERT INTO journal_entries (id, season_id, idempotency_key, memo, occurred_at, created_at) VALUES
      ('entry-old', 'season-old', 'entry-old-key', 'Old entry', '${T0}', '${T0}');
    INSERT INTO savings_goal_contributions
      (id, goal_id, season_id, member_id, resident_id, amount, journal_entry_id, idempotency_key, created_at) VALUES
      ('contribution-old', 'goal-old', 'season-old', 'member-old', NULL, 100, 'entry-old', 'contribution-old-key', '${T0}');
    INSERT INTO portfolio_positions
      (id, season_id, member_id, resident_id, symbol, shares, cost_basis, created_at, updated_at) VALUES
      ('position-old', 'season-old', 'member-old', NULL, 'AAA', 2, 500, '${T0}', '${T0}');
    INSERT INTO portfolio_trades
      (id, season_id, member_id, resident_id, symbol, side, shares, price, gross, fee, journal_entry_id, idempotency_key, created_at) VALUES
      ('trade-old', 'season-old', 'member-old', NULL, 'AAA', 'buy', 2, 250, 500, 5, 'entry-old', 'trade-old-key', '${T0}');
  `);

  db.sqlite.exec(loadMigration('0032_sandbox_resident_actor_bindings.sql'));

  const settings = db.get('SELECT * FROM member_savings WHERE season_id = ? AND member_id = ?', ['season-old', 'member-old']);
  assert.equal(settings.apr_bps, 200);
  assert.equal(settings.last_interest_day, 30);
  assert.equal(settings.actor_member_id, 'member-old');
  assert.equal(settings.resident_id, null);
  const goal = db.get('SELECT * FROM savings_goals WHERE id = ?', ['goal-old']);
  assert.equal(goal.target_amount, 5000);
  assert.equal(goal.actor_member_id, 'member-old');
  const contribution = db.get('SELECT * FROM savings_goal_contributions WHERE id = ?', ['contribution-old']);
  assert.equal(contribution.amount, 100);
  assert.equal(contribution.actor_member_id, 'member-old');
  const position = db.get('SELECT * FROM portfolio_positions WHERE id = ?', ['position-old']);
  assert.equal(position.cost_basis, 500);
  assert.equal(position.actor_member_id, 'member-old');
  const trade = db.get('SELECT * FROM portfolio_trades WHERE id = ?', ['trade-old']);
  assert.equal(trade.gross, 500);
  assert.equal(trade.actor_member_id, 'member-old');
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);

  // Resident IDs are now valid economic keys without fake login members.
  db.sqlite.exec(`
    INSERT INTO member_savings (season_id, member_id, actor_member_id, resident_id, apr_bps, last_interest_day) VALUES
      ('season-old', 'resident-old', 'member-old', 'resident-old', 200, 0);
    INSERT INTO savings_goals
      (id, season_id, member_id, actor_member_id, resident_id, name, target_amount, monthly_contribution, idempotency_key, created_at, updated_at) VALUES
      ('goal-resident', 'season-old', 'resident-old', 'member-old', 'resident-old', 'Resident goal', 1000, 10, 'goal-resident-key', '${T0}', '${T0}');
  `);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM members').n, 1);
});
