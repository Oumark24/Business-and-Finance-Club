-- Calendar provenance and exam-day metadata. Academic-year imports remain
-- attached to the continuing school economy; they do not reset financial data.

PRAGMA foreign_keys = ON;

ALTER TABLE school_calendar_imports ADD COLUMN academic_year TEXT;
ALTER TABLE school_calendar_imports ADD COLUMN time_zone TEXT NOT NULL DEFAULT 'America/New_York';
ALTER TABLE school_calendar_days ADD COLUMN is_exam INTEGER NOT NULL DEFAULT 0
  CHECK (is_exam IN (0, 1) AND typeof(is_exam) = 'integer');

CREATE INDEX idx_school_calendar_exam
ON school_calendar_days (season_id, is_exam, date);
CREATE INDEX idx_school_calendar_import_year
ON school_calendar_imports (season_id, academic_year, created_at);
