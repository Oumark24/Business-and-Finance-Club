-- Borrower hardship requests and leadership decisions are persistent evidence.
-- Approved rows change future scheduling only; original loan terms, principal,
-- payments, and loan events remain immutable.

PRAGMA foreign_keys = ON;

CREATE TABLE loan_adjustments (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL REFERENCES loans(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  requested_by TEXT NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('reduce_payment', 'extend_term', 'pause')),
  amount INTEGER CHECK (amount IS NULL OR (amount > 0 AND typeof(amount) = 'integer')),
  term_days INTEGER CHECK (term_days IS NULL OR (term_days > 0 AND typeof(term_days) = 'integer')),
  pause_days INTEGER CHECK (pause_days IS NULL OR (pause_days > 0 AND typeof(pause_days) = 'integer')),
  pause_until_day INTEGER CHECK (pause_until_day IS NULL OR (pause_until_day >= 0 AND typeof(pause_until_day) = 'integer')),
  effective_day INTEGER NOT NULL CHECK (effective_day >= 0 AND typeof(effective_day) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  automatic INTEGER NOT NULL DEFAULT 0 CHECK (automatic IN (0, 1) AND typeof(automatic) = 'integer'),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 2000),
  review_note TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE INDEX idx_loan_adjustments_loan ON loan_adjustments (loan_id, status, effective_day);
CREATE INDEX idx_loan_adjustments_season ON loan_adjustments (season_id, created_at);

CREATE TRIGGER loan_adjustment_financial_fields_immutable
BEFORE UPDATE OF loan_id, season_id, requested_by, adjustment_type, amount, term_days,
                 pause_days, pause_until_day, effective_day, idempotency_key, created_at
ON loan_adjustments
BEGIN
  SELECT RAISE(ABORT, 'loan adjustment financial fields are immutable');
END;

CREATE TRIGGER loan_adjustments_immutable_delete
BEFORE DELETE ON loan_adjustments
BEGIN
  SELECT RAISE(ABORT, 'loan adjustments are immutable');
END;
