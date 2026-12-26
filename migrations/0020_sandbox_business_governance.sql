-- Business governance: leadership-approved ownership transfers and
-- impact-assessed voluntary closure. Monetary columns use integer storage
-- units. Current status changes are allowed; request/review history is never
-- deleted, and venture financial history remains in the immutable ledger.

PRAGMA foreign_keys = ON;

CREATE TABLE ownership_transfers (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  seller_id TEXT NOT NULL REFERENCES members(id),
  buyer_id TEXT NOT NULL REFERENCES members(id),
  transferred_share INTEGER NOT NULL CHECK (transferred_share > 0 AND transferred_share <= 100 AND typeof(transferred_share) = 'integer'),
  amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
  idempotency_key TEXT NOT NULL UNIQUE,
  requested_by TEXT NOT NULL REFERENCES members(id),
  reviewed_by TEXT REFERENCES members(id),
  review_note TEXT,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  completed_at TEXT
);

CREATE INDEX idx_ownership_transfers_venture ON ownership_transfers (venture_id, created_at);
CREATE INDEX idx_ownership_transfers_buyer ON ownership_transfers (season_id, buyer_id, status);
CREATE UNIQUE INDEX idx_ownership_transfers_one_pending_seller
ON ownership_transfers (venture_id, seller_id) WHERE status = 'pending';
CREATE UNIQUE INDEX idx_ownership_transfers_one_pending_buyer
ON ownership_transfers (buyer_id) WHERE status = 'pending';

CREATE TABLE venture_closures (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL UNIQUE REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  requested_by TEXT NOT NULL REFERENCES members(id),
  revenue INTEGER NOT NULL CHECK (revenue >= 0 AND typeof(revenue) = 'integer'),
  employee_count INTEGER NOT NULL CHECK (employee_count >= 0 AND typeof(employee_count) = 'integer'),
  customer_count INTEGER NOT NULL CHECK (customer_count >= 0 AND typeof(customer_count) = 'integer'),
  market_share_bps INTEGER NOT NULL CHECK (market_share_bps >= 0 AND market_share_bps <= 10000 AND typeof(market_share_bps) = 'integer'),
  impact_level TEXT NOT NULL CHECK (impact_level IN ('low', 'high')),
  approval_required INTEGER NOT NULL CHECK (approval_required IN (0, 1) AND typeof(approval_required) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'closed', 'rejected')),
  idempotency_key TEXT NOT NULL UNIQUE,
  review_note TEXT,
  reviewed_by TEXT REFERENCES members(id),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  closed_at TEXT
);

CREATE INDEX idx_venture_closures_season ON venture_closures (season_id, status);

CREATE TRIGGER ownership_transfers_immutable_delete
BEFORE DELETE ON ownership_transfers
BEGIN
  SELECT RAISE(ABORT, 'ownership transfer history cannot be deleted');
END;

CREATE TRIGGER venture_closures_immutable_delete
BEFORE DELETE ON venture_closures
BEGIN
  SELECT RAISE(ABORT, 'venture closure history cannot be deleted');
END;
