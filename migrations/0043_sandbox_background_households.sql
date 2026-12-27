-- Aggregate background-household economic entity and wage audit records.
-- The 30 lightweight background residents remain non-login identities. One
-- aggregate household per economy receives wages and spends only its recorded
-- cash; no per-person accounts or unbacked Orbs are created.

PRAGMA foreign_keys = ON;

CREATE TABLE background_households (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL UNIQUE REFERENCES seasons(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL
);

CREATE TABLE background_wages (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  household_id TEXT NOT NULL REFERENCES background_households(id),
  industry TEXT NOT NULL CHECK (industry IN ('food', 'retail', 'professional-services', 'media', 'logistics')),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_background_wages_season_day ON background_wages (season_id, day, venture_id);
CREATE INDEX idx_background_wages_household ON background_wages (household_id, day);

CREATE TRIGGER background_wages_immutable_update
BEFORE UPDATE ON background_wages
BEGIN
  SELECT RAISE(ABORT, 'background wage records are immutable');
END;

CREATE TRIGGER background_wages_immutable_delete
BEFORE DELETE ON background_wages
BEGIN
  SELECT RAISE(ABORT, 'background wage records are immutable');
END;
