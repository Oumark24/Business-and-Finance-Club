-- Persist the repayment-capacity evidence used for each loan application.
-- The assessment is recalculated at approval; these columns are an audit
-- snapshot, not a client-supplied eligibility decision.

PRAGMA foreign_keys = ON;

ALTER TABLE loans ADD COLUMN repayment_eligible INTEGER
  CHECK (repayment_eligible IS NULL OR repayment_eligible IN (0, 1));
ALTER TABLE loans ADD COLUMN repayment_assessment_json TEXT;
ALTER TABLE loans ADD COLUMN repayment_assessed_at TEXT;
