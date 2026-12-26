-- Leadership-audited school calendar imports. Calendar rows themselves remain
-- in school_calendar_days; this table records provenance and replay identity.

PRAGMA foreign_keys = ON;

CREATE TABLE school_calendar_imports (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  actor_id TEXT NOT NULL REFERENCES members(id),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 200),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count > 0 AND typeof(row_count) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_school_calendar_imports_season
ON school_calendar_imports (season_id, created_at, id);
