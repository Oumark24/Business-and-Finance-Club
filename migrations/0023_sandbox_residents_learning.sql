-- Persistent residents, school-session assignments, and learning evidence.
-- Residents are economic identities, not club login accounts. Their financial
-- accounts remain in the season ledger under the existing member-owner
-- namespace with resident IDs; no credentials or memberships are created.
-- Ending an assignment never closes or transfers the resident's accounts.

PRAGMA foreign_keys = ON;

CREATE TABLE residents (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  alias TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 80),
  background TEXT NOT NULL DEFAULT '',
  population_tier TEXT NOT NULL DEFAULT 'detailed' CHECK (population_tier IN ('detailed', 'background')),
  path TEXT NOT NULL DEFAULT 'earner' CHECK (path IN ('earner', 'operator', 'investor')),
  spending_weight INTEGER NOT NULL DEFAULT 1 CHECK (spending_weight >= 0 AND typeof(spending_weight) = 'integer'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_residents_season ON residents (season_id, population_tier, status);

CREATE TABLE resident_assignments (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  resident_id TEXT NOT NULL REFERENCES residents(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  academic_period_id TEXT REFERENCES academic_periods(id),
  assignment_index INTEGER NOT NULL CHECK (assignment_index > 0 AND typeof(assignment_index) = 'integer'),
  school_session_days INTEGER NOT NULL DEFAULT 60 CHECK (school_session_days >= 0 AND typeof(school_session_days) = 'integer'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  assigned_at TEXT NOT NULL,
  ended_at TEXT,
  UNIQUE (season_id, member_id, assignment_index)
);

CREATE INDEX idx_resident_assignments_member ON resident_assignments (season_id, member_id, status);
CREATE INDEX idx_resident_assignments_resident ON resident_assignments (resident_id, assigned_at);
CREATE UNIQUE INDEX idx_resident_assignments_one_active
ON resident_assignments (season_id, member_id) WHERE status = 'active';

CREATE TABLE school_calendar_days (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  date TEXT NOT NULL,
  is_session INTEGER NOT NULL CHECK (is_session IN (0, 1) AND typeof(is_session) = 'integer'),
  label TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (season_id, date)
);

CREATE INDEX idx_school_calendar_session ON school_calendar_days (season_id, is_session, date);

CREATE TABLE learning_records (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  resident_id TEXT NOT NULL REFERENCES residents(id),
  assignment_id TEXT NOT NULL REFERENCES resident_assignments(id),
  member_explanation TEXT NOT NULL CHECK (length(member_explanation) BETWEEN 1 AND 2000),
  facts_json TEXT NOT NULL,
  ai_feedback TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_learning_records_member ON learning_records (season_id, member_id, created_at);

CREATE TABLE learning_assessments (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  academic_period_id TEXT REFERENCES academic_periods(id),
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100 AND typeof(score) = 'integer'),
  reflection_count INTEGER NOT NULL CHECK (reflection_count >= 0 AND typeof(reflection_count) = 'integer'),
  assignment_count INTEGER NOT NULL CHECK (assignment_count >= 0 AND typeof(assignment_count) = 'integer'),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_learning_assessments_member ON learning_assessments (season_id, member_id, created_at);

CREATE TRIGGER learning_records_immutable_update
BEFORE UPDATE ON learning_records
BEGIN
  SELECT RAISE(ABORT, 'learning records are immutable');
END;

CREATE TRIGGER learning_records_immutable_delete
BEFORE DELETE ON learning_records
BEGIN
  SELECT RAISE(ABORT, 'learning records are immutable');
END;
