-- Connect leadership-audited calendars to the persistent school academic
-- period without changing the continuing economy or rewriting financial data.
-- Nullable links preserve pre-import and legacy rows during an upgrade.

PRAGMA foreign_keys = ON;

ALTER TABLE school_calendar_imports
  ADD COLUMN academic_period_id TEXT REFERENCES academic_periods(id);

ALTER TABLE school_calendar_days
  ADD COLUMN academic_period_id TEXT REFERENCES academic_periods(id);

CREATE INDEX idx_school_calendar_imports_period
  ON school_calendar_imports (season_id, academic_period_id, created_at);

CREATE INDEX idx_school_calendar_days_period
  ON school_calendar_days (season_id, academic_period_id, date);
