-- Simulated member cash requests are inert until leadership approval. Approval
-- posts a balanced Central Bank issuance/destruction entry through the shared
-- journal; requests and their review history are never deleted.

PRAGMA foreign_keys = ON;

CREATE TABLE member_cash_requests (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  request_type TEXT NOT NULL CHECK (request_type IN ('deposit', 'withdrawal')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  idempotency_key TEXT NOT NULL UNIQUE,
  requested_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);

CREATE INDEX idx_member_cash_requests_member ON member_cash_requests (season_id, member_id, status);
CREATE INDEX idx_member_cash_requests_season ON member_cash_requests (season_id, status, requested_at);

CREATE TRIGGER member_cash_request_financial_fields_immutable
BEFORE UPDATE OF season_id, member_id, request_type, amount, idempotency_key, requested_at
ON member_cash_requests
BEGIN
  SELECT RAISE(ABORT, 'member cash request financial fields are immutable');
END;

CREATE TRIGGER member_cash_requests_immutable_delete
BEFORE DELETE ON member_cash_requests
BEGIN
  SELECT RAISE(ABORT, 'member cash requests are immutable');
END;
