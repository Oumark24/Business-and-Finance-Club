-- Persistent, per-member onboarding state. Financial values remain in the
-- journal; this table stores stage evidence and a point-in-time review JSON.

PRAGMA foreign_keys = ON;

CREATE TABLE onboarding_progress (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  alias TEXT CHECK (alias IS NULL OR (length(alias) > 0 AND length(alias) <= 40)),
  path TEXT CHECK (path IS NULL OR path IN ('earner', 'operator', 'investor')),
  alias_path_completed_at TEXT,
  starting_allocation_completed_at TEXT,
  starting_allocation_entry_id TEXT REFERENCES journal_entries(id),
  day_review_completed_at TEXT,
  day_review_snapshot_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (season_id, member_id)
);

CREATE INDEX idx_onboarding_progress_season ON onboarding_progress (season_id, updated_at);

-- Once the guided review is saved, its evidence and completion state are
-- historical records. Later ledger postings cannot rewrite them.
CREATE TRIGGER onboarding_progress_review_immutable_update
BEFORE UPDATE ON onboarding_progress
WHEN OLD.day_review_completed_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'completed onboarding review is immutable');
END;

CREATE TRIGGER onboarding_progress_immutable_delete
BEFORE DELETE ON onboarding_progress
BEGIN
  SELECT RAISE(ABORT, 'onboarding history is immutable');
END;
