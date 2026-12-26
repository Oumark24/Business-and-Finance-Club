-- School access codes for the existing season-scoped economy model.
-- A season remains the tenant boundary for memberships, accounts, journal
-- entries, businesses, and economic records. Existing seasons may have a NULL
-- code until a school code is assigned; new codes are unique and numeric.

PRAGMA foreign_keys = ON;

ALTER TABLE seasons ADD COLUMN access_code TEXT
  CHECK (
    access_code IS NULL OR (
      length(access_code) BETWEEN 6 AND 7
      AND access_code NOT GLOB '*[^0-9]*'
    )
  );

CREATE UNIQUE INDEX idx_seasons_access_code_unique
  ON seasons (access_code)
  WHERE access_code IS NOT NULL;
