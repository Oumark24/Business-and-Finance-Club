-- Separate authenticated actors from resident economic subjects in personal
-- savings and portfolio records. The old member_id foreign key cannot accept
-- resident IDs without creating fake login members. Rebuild these tables with
-- member_id as the economic key and an explicit actor_member_id audit field.
-- Existing rows are copied, not rewritten or rounded.

PRAGMA foreign_keys = OFF;
PRAGMA legacy_alter_table = ON;

ALTER TABLE member_savings RENAME TO member_savings_legacy;
CREATE TABLE member_savings (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL,
  actor_member_id TEXT REFERENCES members(id),
  resident_id TEXT REFERENCES residents(id),
  apr_bps INTEGER NOT NULL DEFAULT 200 CHECK (apr_bps >= 0 AND typeof(apr_bps) = 'integer'),
  last_interest_day INTEGER NOT NULL DEFAULT 0 CHECK (last_interest_day >= 0 AND typeof(last_interest_day) = 'integer'),
  PRIMARY KEY (season_id, member_id)
);
INSERT INTO member_savings
  (season_id, member_id, actor_member_id, resident_id, apr_bps, last_interest_day)
SELECT season_id, member_id,
  CASE WHEN EXISTS (SELECT 1 FROM members m WHERE m.id = member_savings_legacy.member_id)
       THEN member_savings_legacy.member_id ELSE NULL END,
  resident_id, apr_bps, last_interest_day
FROM member_savings_legacy;
DROP TABLE member_savings_legacy;

ALTER TABLE savings_goal_contributions RENAME TO savings_goal_contributions_legacy;
ALTER TABLE savings_goals RENAME TO savings_goals_legacy;
CREATE TABLE savings_goals (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL,
  actor_member_id TEXT REFERENCES members(id),
  resident_id TEXT REFERENCES residents(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  target_amount INTEGER NOT NULL CHECK (target_amount > 0 AND typeof(target_amount) = 'integer'),
  monthly_contribution INTEGER NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0 AND typeof(monthly_contribution) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO savings_goals
  (id, season_id, member_id, actor_member_id, resident_id, name, target_amount,
   monthly_contribution, idempotency_key, created_at, updated_at)
SELECT id, season_id, member_id,
  CASE WHEN EXISTS (SELECT 1 FROM members m WHERE m.id = savings_goals_legacy.member_id)
       THEN savings_goals_legacy.member_id ELSE NULL END,
  resident_id, name, target_amount, monthly_contribution, idempotency_key, created_at, updated_at
FROM savings_goals_legacy;
CREATE TABLE savings_goal_contributions (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES savings_goals(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL,
  actor_member_id TEXT REFERENCES members(id),
  resident_id TEXT REFERENCES residents(id),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
INSERT INTO savings_goal_contributions
  (id, goal_id, season_id, member_id, actor_member_id, resident_id, amount,
   journal_entry_id, idempotency_key, created_at)
SELECT id, goal_id, season_id, member_id,
  CASE WHEN EXISTS (SELECT 1 FROM members m WHERE m.id = savings_goal_contributions_legacy.member_id)
       THEN savings_goal_contributions_legacy.member_id ELSE NULL END,
  resident_id, amount, journal_entry_id, idempotency_key, created_at
FROM savings_goal_contributions_legacy;
DROP TABLE savings_goal_contributions_legacy;
DROP TABLE savings_goals_legacy;

ALTER TABLE portfolio_positions RENAME TO portfolio_positions_legacy;
CREATE TABLE portfolio_positions (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL,
  actor_member_id TEXT REFERENCES members(id),
  resident_id TEXT REFERENCES residents(id),
  symbol TEXT NOT NULL,
  shares INTEGER NOT NULL CHECK (shares >= 0 AND typeof(shares) = 'integer'),
  cost_basis INTEGER NOT NULL CHECK (cost_basis >= 0 AND typeof(cost_basis) = 'integer'),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (season_id, member_id, symbol)
);
INSERT INTO portfolio_positions
  (id, season_id, member_id, actor_member_id, resident_id, symbol, shares,
   cost_basis, created_at, updated_at)
SELECT id, season_id, member_id,
  CASE WHEN EXISTS (SELECT 1 FROM members m WHERE m.id = portfolio_positions_legacy.member_id)
       THEN portfolio_positions_legacy.member_id ELSE NULL END,
  resident_id, symbol, shares, cost_basis, created_at, updated_at
FROM portfolio_positions_legacy;
DROP TABLE portfolio_positions_legacy;

ALTER TABLE portfolio_trades RENAME TO portfolio_trades_legacy;
CREATE TABLE portfolio_trades (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL,
  actor_member_id TEXT REFERENCES members(id),
  resident_id TEXT REFERENCES residents(id),
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  shares INTEGER NOT NULL CHECK (shares > 0 AND typeof(shares) = 'integer'),
  price INTEGER NOT NULL CHECK (price > 0 AND typeof(price) = 'integer'),
  gross INTEGER NOT NULL CHECK (gross > 0 AND typeof(gross) = 'integer'),
  fee INTEGER NOT NULL CHECK (fee >= 0 AND typeof(fee) = 'integer'),
  released_cost_basis INTEGER,
  realized_pl INTEGER,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  CHECK (side = 'buy' OR (released_cost_basis IS NOT NULL AND realized_pl IS NOT NULL))
);
INSERT INTO portfolio_trades
  (id, season_id, member_id, actor_member_id, resident_id, symbol, side, shares,
   price, gross, fee, released_cost_basis, realized_pl, journal_entry_id,
   idempotency_key, created_at)
SELECT id, season_id, member_id,
  CASE WHEN EXISTS (SELECT 1 FROM members m WHERE m.id = portfolio_trades_legacy.member_id)
       THEN portfolio_trades_legacy.member_id ELSE NULL END,
  resident_id, symbol, side, shares, price, gross, fee, released_cost_basis,
  realized_pl, journal_entry_id, idempotency_key, created_at
FROM portfolio_trades_legacy;
DROP TABLE portfolio_trades_legacy;

CREATE INDEX idx_member_savings_resident ON member_savings (season_id, resident_id);
CREATE INDEX idx_member_savings_actor ON member_savings (season_id, actor_member_id);
CREATE INDEX idx_savings_goals_member ON savings_goals (season_id, member_id, created_at);
CREATE INDEX idx_savings_goals_resident ON savings_goals (season_id, resident_id);
CREATE INDEX idx_savings_goals_actor ON savings_goals (season_id, actor_member_id);
CREATE INDEX idx_savings_goal_contributions_goal ON savings_goal_contributions (goal_id, created_at);
CREATE INDEX idx_savings_contributions_resident ON savings_goal_contributions (season_id, resident_id);
CREATE INDEX idx_savings_contributions_actor ON savings_goal_contributions (season_id, actor_member_id);
CREATE INDEX idx_portfolio_positions_member ON portfolio_positions (season_id, member_id, symbol);
CREATE INDEX idx_portfolio_positions_resident ON portfolio_positions (season_id, resident_id);
CREATE INDEX idx_portfolio_positions_actor ON portfolio_positions (season_id, actor_member_id);
CREATE INDEX idx_portfolio_trades_member ON portfolio_trades (season_id, member_id, created_at);
CREATE INDEX idx_portfolio_trades_resident ON portfolio_trades (season_id, resident_id);
CREATE INDEX idx_portfolio_trades_actor ON portfolio_trades (season_id, actor_member_id);

CREATE TRIGGER member_savings_identity_immutable
BEFORE UPDATE OF season_id, member_id, actor_member_id, resident_id ON member_savings
BEGIN
  SELECT RAISE(ABORT, 'savings settings identity is immutable');
END;

CREATE TRIGGER savings_goal_identity_immutable
BEFORE UPDATE OF season_id, member_id, actor_member_id, resident_id, idempotency_key, created_at ON savings_goals
BEGIN
  SELECT RAISE(ABORT, 'savings goal identity is immutable');
END;

CREATE TRIGGER savings_goal_contribution_immutable
BEFORE UPDATE OF goal_id, season_id, member_id, actor_member_id, resident_id, amount,
                 journal_entry_id, idempotency_key, created_at ON savings_goal_contributions
BEGIN
  SELECT RAISE(ABORT, 'savings goal contributions are immutable');
END;

CREATE TRIGGER portfolio_position_identity_immutable
BEFORE UPDATE OF season_id, member_id, actor_member_id, resident_id, symbol, created_at ON portfolio_positions
BEGIN
  SELECT RAISE(ABORT, 'portfolio position identity is immutable');
END;

CREATE TRIGGER portfolio_trade_financial_fields_immutable
BEFORE UPDATE OF season_id, member_id, actor_member_id, resident_id, symbol, side, shares, price, gross, fee,
                 released_cost_basis, realized_pl, journal_entry_id, idempotency_key, created_at
ON portfolio_trades
BEGIN
  SELECT RAISE(ABORT, 'portfolio trade financial fields are immutable');
END;

CREATE TRIGGER portfolio_trades_immutable_delete
BEFORE DELETE ON portfolio_trades
BEGIN
  SELECT RAISE(ABORT, 'portfolio trades are immutable');
END;

PRAGMA legacy_alter_table = OFF;
PRAGMA foreign_keys = ON;
