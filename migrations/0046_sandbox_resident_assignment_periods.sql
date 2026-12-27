-- Preserve academic rotation history and enforce one active controller per
-- resident. The unique index is created first so duplicate legacy data fails
-- the migration before any period backfill is attempted.

PRAGMA foreign_keys = ON;

CREATE UNIQUE INDEX idx_resident_assignments_one_active_resident
  ON resident_assignments (season_id, resident_id) WHERE status = 'active';

CREATE INDEX idx_resident_assignments_member_period
  ON resident_assignments (season_id, member_id, academic_period_id);

-- Backfill only unambiguous legacy assignments. Ambiguous or unbounded history
-- remains NULL and the service fails safely instead of using Gregorian years.
UPDATE resident_assignments
SET academic_period_id = (
  SELECT ap.id
  FROM academic_periods ap
  WHERE ap.season_id = resident_assignments.season_id
    AND ap.starts_on IS NOT NULL
    AND ap.starts_on <= substr(resident_assignments.assigned_at, 1, 10)
    AND (ap.ends_on IS NULL OR ap.ends_on >= substr(resident_assignments.assigned_at, 1, 10))
  ORDER BY ap.starts_on DESC, ap.id
  LIMIT 1
)
WHERE academic_period_id IS NULL
  AND (
    SELECT COUNT(*)
    FROM academic_periods ap
    WHERE ap.season_id = resident_assignments.season_id
      AND ap.starts_on IS NOT NULL
      AND ap.starts_on <= substr(resident_assignments.assigned_at, 1, 10)
      AND (ap.ends_on IS NULL OR ap.ends_on >= substr(resident_assignments.assigned_at, 1, 10))
  ) = 1;
