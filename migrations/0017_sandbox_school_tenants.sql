-- Persistent school tenants, economy roots, and academic periods.
--
-- Existing seasons contain the economy clock, ledger, businesses, and other
-- persistent world state. They are therefore retained as economy roots; they
-- are not academic-year identities. A school owns one active economy root at
-- a time, and academic_periods can represent many school years within that
-- same economy without resetting its financial history.
--
-- Backfill is one-to-one for existing rows, preserving their previous
-- isolation. NULL access codes remain NULL until an administrator assigns a
-- school code; they do not become joinable schools.

PRAGMA foreign_keys = ON;

CREATE TABLE schools (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) > 0 AND length(name) <= 120),
  access_code TEXT CHECK (
    access_code IS NULL OR (
      length(access_code) BETWEEN 6 AND 7
      AND access_code NOT GLOB '*[^0-9]*'
    )
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'closed')),
  active_economy_id TEXT REFERENCES seasons(id),
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_schools_access_code_unique
  ON schools (access_code) WHERE access_code IS NOT NULL;
CREATE UNIQUE INDEX idx_schools_active_economy_unique
  ON schools (active_economy_id) WHERE active_economy_id IS NOT NULL;

ALTER TABLE seasons ADD COLUMN school_id TEXT REFERENCES schools(id);

INSERT INTO schools (id, name, access_code, status, active_economy_id, created_at)
SELECT 'school:' || id, name, access_code, status, id, created_at
FROM seasons;

UPDATE seasons SET school_id = 'school:' || id WHERE school_id IS NULL;

ALTER TABLE memberships ADD COLUMN school_id TEXT REFERENCES schools(id);
UPDATE memberships
SET school_id = (SELECT school_id FROM seasons WHERE seasons.id = memberships.season_id);

CREATE INDEX idx_seasons_school ON seasons (school_id);
CREATE INDEX idx_memberships_school ON memberships (school_id);

CREATE TABLE academic_periods (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  name TEXT NOT NULL CHECK (length(name) > 0 AND length(name) <= 120),
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_academic_periods_school ON academic_periods (school_id, starts_on);
CREATE INDEX idx_academic_periods_economy ON academic_periods (season_id, starts_on);
