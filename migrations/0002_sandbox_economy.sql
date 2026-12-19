-- NYC Economy Sandbox economy engine schema (D1 / SQLite semantics).
-- Versioned policies, simulation clock, deterministic engine runs/events,
-- visible arrears, and daily snapshots. All amounts are whole Orbs.

PRAGMA foreign_keys = ON;

-- Member starting path assignment (Earner / Operator / Investor). Paths are
-- adjustable season settings, not permanent permission classes.
CREATE TABLE member_paths (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  path TEXT NOT NULL CHECK (path IN ('earner', 'operator', 'investor')),
  PRIMARY KEY (season_id, member_id)
);

CREATE TABLE simulation_clock (
  season_id TEXT PRIMARY KEY REFERENCES seasons(id),
  last_completed_day INTEGER NOT NULL DEFAULT 0
    CHECK (last_completed_day >= 0 AND typeof(last_completed_day) = 'integer'),
  last_completed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE engine_runs (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  policy_version_id TEXT NOT NULL REFERENCES policy_versions(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'failed'))
);

CREATE TABLE engine_events (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  rule TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL CHECK (event_type IN ('issuance', 'destruction', 'transfer')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL CHECK (status IN ('posted', 'arrears')),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

-- Shortfalls become visible arrears; balances are never driven negative.
CREATE TABLE arrears (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  rule TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  created_at TEXT NOT NULL
);

CREATE TABLE engine_snapshots (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  outstanding_orbs INTEGER NOT NULL
    CHECK (outstanding_orbs >= 0 AND typeof(outstanding_orbs) = 'integer'),
  total_cash INTEGER NOT NULL
    CHECK (total_cash >= 0 AND typeof(total_cash) = 'integer'),
  created_at TEXT NOT NULL,
  UNIQUE (season_id, day)
);

CREATE INDEX idx_engine_events_season_day ON engine_events (season_id, day);
CREATE INDEX idx_engine_runs_season_day ON engine_runs (season_id, day);
CREATE INDEX idx_arrears_member ON arrears (season_id, member_id, status);
