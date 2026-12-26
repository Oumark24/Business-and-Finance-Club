-- Server-backed savings accounts, goal earmarks, and interest schedule.
-- Goal contributions move value between asset accounts; they do not create
-- money or change net worth. Interest is a separate audited issuance event.

PRAGMA foreign_keys = ON;

CREATE TABLE member_savings (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  apr_bps INTEGER NOT NULL DEFAULT 200 CHECK (apr_bps >= 0 AND typeof(apr_bps) = 'integer'),
  last_interest_day INTEGER NOT NULL DEFAULT 0 CHECK (last_interest_day >= 0 AND typeof(last_interest_day) = 'integer'),
  PRIMARY KEY (season_id, member_id)
);

CREATE TABLE savings_goals (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  target_amount INTEGER NOT NULL CHECK (target_amount > 0 AND typeof(target_amount) = 'integer'),
  monthly_contribution INTEGER NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0 AND typeof(monthly_contribution) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_savings_goals_member ON savings_goals (season_id, member_id, created_at);

CREATE TABLE savings_goal_contributions (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES savings_goals(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_savings_goal_contributions_goal ON savings_goal_contributions (goal_id, created_at);

CREATE TRIGGER savings_goal_identity_immutable
BEFORE UPDATE OF season_id, member_id, idempotency_key, created_at ON savings_goals
BEGIN
  SELECT RAISE(ABORT, 'savings goal identity is immutable');
END;

CREATE TRIGGER savings_goal_contribution_immutable
BEFORE UPDATE OF goal_id, season_id, member_id, amount, journal_entry_id, idempotency_key, created_at
ON savings_goal_contributions
BEGIN
  SELECT RAISE(ABORT, 'savings goal contributions are immutable');
END;

CREATE TRIGGER savings_goal_contributions_immutable_delete
BEFORE DELETE ON savings_goal_contributions
BEGIN
  SELECT RAISE(ABORT, 'savings goal contributions are immutable');
END;
