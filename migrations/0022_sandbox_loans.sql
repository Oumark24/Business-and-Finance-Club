-- Resident and business lending. Original principal, rate terms, payment
-- attempts, and events are persistent evidence. Outstanding principal is
-- derived from posted payment rows; no browser or cached loan balance is
-- authoritative. Monetary columns use integer storage units.

PRAGMA foreign_keys = ON;

CREATE TABLE loans (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  borrower_type TEXT NOT NULL CHECK (borrower_type IN ('resident', 'business')),
  borrower_id TEXT NOT NULL,
  principal INTEGER NOT NULL CHECK (principal > 0 AND typeof(principal) = 'integer'),
  rate_apr_bps INTEGER NOT NULL CHECK (rate_apr_bps >= 0 AND typeof(rate_apr_bps) = 'integer'),
  rate_type TEXT NOT NULL CHECK (rate_type IN ('fixed', 'variable')),
  term_days INTEGER NOT NULL CHECK (term_days > 0 AND typeof(term_days) = 'integer'),
  payment_interval_days INTEGER NOT NULL CHECK (payment_interval_days > 0 AND typeof(payment_interval_days) = 'integer'),
  next_payment_day INTEGER NOT NULL CHECK (next_payment_day >= 0 AND typeof(next_payment_day) = 'integer'),
  last_payment_day INTEGER NOT NULL CHECK (last_payment_day >= 0 AND typeof(last_payment_day) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'overdue', 'defaulted', 'repaid', 'refinanced', 'rejected')),
  missed_payments INTEGER NOT NULL DEFAULT 0 CHECK (missed_payments >= 0 AND typeof(missed_payments) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  approved_by TEXT,
  rejection_note TEXT,
  refinance_of_id TEXT REFERENCES loans(id),
  created_at TEXT NOT NULL,
  approved_at TEXT,
  rejected_at TEXT
);

CREATE INDEX idx_loans_season_borrower ON loans (season_id, borrower_type, borrower_id, status);
CREATE INDEX idx_loans_schedule ON loans (season_id, status, next_payment_day);

CREATE TABLE loan_payments (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL REFERENCES loans(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  kind TEXT NOT NULL CHECK (kind IN ('scheduled', 'additional', 'early', 'refinance')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted', 'overdue')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  principal_amount INTEGER NOT NULL CHECK (principal_amount >= 0 AND typeof(principal_amount) = 'integer'),
  interest_amount INTEGER NOT NULL CHECK (interest_amount >= 0 AND typeof(interest_amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL,
  posted_at TEXT,
  CHECK (amount = principal_amount + interest_amount)
);

CREATE INDEX idx_loan_payments_loan ON loan_payments (loan_id, day, status);

CREATE TABLE loan_events (
  id TEXT PRIMARY KEY,
  loan_id TEXT NOT NULL REFERENCES loans(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  amount INTEGER CHECK (amount IS NULL OR (amount >= 0 AND typeof(amount) = 'integer')),
  note TEXT NOT NULL DEFAULT '',
  actor_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_loan_events_loan ON loan_events (loan_id, created_at);

CREATE TRIGGER loan_events_immutable_update
BEFORE UPDATE ON loan_events
BEGIN
  SELECT RAISE(ABORT, 'loan events are immutable');
END;

CREATE TRIGGER loan_events_immutable_delete
BEFORE DELETE ON loan_events
BEGIN
  SELECT RAISE(ABORT, 'loan events are immutable');
END;

CREATE TRIGGER loan_payment_financial_fields_immutable
BEFORE UPDATE OF loan_id, season_id, day, kind, amount, principal_amount, interest_amount, idempotency_key, created_at ON loan_payments
BEGIN
  SELECT RAISE(ABORT, 'posted loan payment financial fields are immutable');
END;

CREATE TRIGGER loan_original_terms_immutable
BEFORE UPDATE OF borrower_type, borrower_id, principal, rate_apr_bps, rate_type, term_days, payment_interval_days, idempotency_key, refinance_of_id ON loans
WHEN OLD.status <> 'pending'
BEGIN
  SELECT RAISE(ABORT, 'original loan terms are immutable');
END;
