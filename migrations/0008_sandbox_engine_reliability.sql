-- Reliability hardening for the shared economy engine.
-- Existing journal entries and balances are preserved. New run claims can be
-- retried after failures, events carry their locked policy, and arrears have
-- an explicit debtor/creditor direction and settlement record.

PRAGMA foreign_keys = ON;

CREATE TABLE engine_runs_new (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  policy_version_id TEXT NOT NULL REFERENCES policy_versions(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  period_started_at TEXT NOT NULL,
  period_ended_at TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  claim_token TEXT,
  error_message TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (season_id, day)
);

INSERT INTO engine_runs_new
  (id, season_id, day, policy_version_id, idempotency_key,
   period_started_at, period_ended_at, started_at, completed_at, status,
   claim_token, error_message, updated_at)
SELECT id, season_id, day, policy_version_id, idempotency_key,
       started_at, completed_at, started_at, completed_at, status,
       NULL, NULL, completed_at
  FROM engine_runs;

DROP TABLE engine_runs;
ALTER TABLE engine_runs_new RENAME TO engine_runs;
CREATE INDEX idx_engine_runs_season_day ON engine_runs (season_id, day);
CREATE INDEX idx_engine_runs_status ON engine_runs (season_id, status, updated_at);

CREATE TABLE engine_events_new (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  -- Day zero is reserved for the one-time opening issuance event.
  day INTEGER NOT NULL CHECK (day >= 0 AND typeof(day) = 'integer'),
  rule TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL CHECK (event_type IN ('issuance', 'destruction', 'transfer')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL CHECK (status IN ('posted', 'arrears')),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  policy_version_id TEXT REFERENCES policy_versions(id),
  debit_account_id TEXT REFERENCES accounts(id),
  credit_account_id TEXT REFERENCES accounts(id),
  created_at TEXT NOT NULL
);

INSERT INTO engine_events_new
  (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
   status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
SELECT id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
       status, journal_entry_id, NULL, NULL, NULL, created_at
  FROM engine_events;

DROP TABLE engine_events;
ALTER TABLE engine_events_new RENAME TO engine_events;
CREATE INDEX idx_engine_events_season_day ON engine_events (season_id, day);
CREATE INDEX idx_engine_events_type ON engine_events (season_id, event_type, rule);

CREATE TABLE arrears_new (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  -- member_id is retained for compatibility with existing aggregate queries;
  -- treasury shortfalls have a NULL member_id and a city debtor instead.
  member_id TEXT REFERENCES members(id),
  debtor_type TEXT NOT NULL CHECK (debtor_type IN ('member', 'city', 'market', 'venture')),
  debtor_id TEXT NOT NULL,
  creditor_type TEXT NOT NULL CHECK (creditor_type IN ('member', 'city', 'market', 'venture')),
  creditor_id TEXT NOT NULL,
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  rule TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  created_at TEXT NOT NULL,
  settled_at TEXT,
  settlement_entry_id TEXT REFERENCES journal_entries(id)
);

INSERT INTO arrears_new
  (id, season_id, member_id, debtor_type, debtor_id, creditor_type, creditor_id,
   day, rule, amount, status, created_at, settled_at, settlement_entry_id)
SELECT id, season_id, member_id, 'member', member_id, 'city', 'city-treasury',
       day, rule, amount, status, created_at, NULL, NULL
  FROM arrears;

DROP TABLE arrears;
ALTER TABLE arrears_new RENAME TO arrears;
CREATE INDEX idx_arrears_member ON arrears (season_id, member_id, status);
CREATE INDEX idx_arrears_debtor ON arrears (season_id, debtor_type, debtor_id, status);

CREATE TABLE engine_snapshots_new (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  outstanding_orbs INTEGER NOT NULL
    CHECK (outstanding_orbs >= 0 AND typeof(outstanding_orbs) = 'integer'),
  total_cash INTEGER NOT NULL
    CHECK (total_cash >= 0 AND typeof(total_cash) = 'integer'),
  issued_orbs INTEGER NOT NULL DEFAULT 0
    CHECK (issued_orbs >= 0 AND typeof(issued_orbs) = 'integer'),
  destroyed_orbs INTEGER NOT NULL DEFAULT 0
    CHECK (destroyed_orbs >= 0 AND typeof(destroyed_orbs) = 'integer'),
  policy_version_id TEXT REFERENCES policy_versions(id),
  created_at TEXT NOT NULL,
  UNIQUE (season_id, day)
);

INSERT INTO engine_snapshots_new
  (id, season_id, day, outstanding_orbs, total_cash, issued_orbs, destroyed_orbs,
   policy_version_id, created_at)
SELECT id, season_id, day, outstanding_orbs, total_cash, 0, 0, NULL, created_at
  FROM engine_snapshots;

DROP TABLE engine_snapshots;
ALTER TABLE engine_snapshots_new RENAME TO engine_snapshots;
CREATE INDEX idx_engine_snapshots_season_day ON engine_snapshots (season_id, day);

-- Policy configuration is historical evidence. New versions are inserted as
-- new rows; activated rows cannot be edited or deleted.
CREATE TRIGGER policy_versions_immutable_update
BEFORE UPDATE ON policy_versions
BEGIN
  SELECT RAISE(ABORT, 'policy versions are immutable');
END;

CREATE TRIGGER policy_versions_immutable_delete
BEFORE DELETE ON policy_versions
BEGIN
  SELECT RAISE(ABORT, 'policy versions are immutable');
END;

-- The ledger remains the source of truth, while these triggers make the
-- derived cache fail closed if a concurrent posting attempts to overdraw an
-- asset account. Scheduled shortfalls are converted to arrears before posting.
CREATE TRIGGER balance_cache_asset_nonnegative_insert
BEFORE INSERT ON balance_cache
WHEN NOT EXISTS (SELECT 1 FROM balance_cache WHERE account_id = NEW.account_id)
 AND (SELECT category FROM accounts WHERE id = NEW.account_id) = 'asset'
 AND (NEW.debit_total - NEW.credit_total) < 0
BEGIN
  SELECT RAISE(ABORT, 'insufficient_funds');
END;

CREATE TRIGGER balance_cache_asset_nonnegative_update
BEFORE UPDATE ON balance_cache
WHEN (SELECT category FROM accounts WHERE id = NEW.account_id) = 'asset'
 AND (NEW.debit_total - NEW.credit_total) < 0
BEGIN
  SELECT RAISE(ABORT, 'insufficient_funds');
END;
