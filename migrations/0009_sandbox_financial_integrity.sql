-- Forward-only financial integrity hardening. Existing journal history is
-- preserved; new constraints protect future writes.

PRAGMA foreign_keys = ON;

-- A posted entry can have at most one reversal. NULLs remain allowed for
-- ordinary entries; concurrent reversals therefore cannot both commit.
CREATE UNIQUE INDEX idx_journal_entries_one_reversal
ON journal_entries (reverses_entry_id)
WHERE reverses_entry_id IS NOT NULL;

-- Simple, auditable venture restocking and operating costs. These are not
-- complex inventory or supplier-chain features; they provide the missing
-- source for COGS and make venture operating costs visible.
CREATE TABLE venture_restocks (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  requested_by TEXT NOT NULL REFERENCES members(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE TABLE venture_expenses (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  category TEXT NOT NULL CHECK (category IN ('operating', 'rent', 'tax', 'wages')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  requested_by TEXT NOT NULL REFERENCES members(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_restocks_venture ON venture_restocks (venture_id, created_at);
CREATE INDEX idx_venture_expenses_venture ON venture_expenses (venture_id, created_at);

-- Preserve the requester for safe distribution retries on databases that
-- already have the original distributions table.
ALTER TABLE distributions ADD COLUMN requested_by TEXT REFERENCES members(id);

-- Enforce the ownership cap in the write path as well as in the service.
-- Subtract the existing row's share so UPSERT updates do not double-count it.
CREATE TRIGGER venture_owners_total_insert
BEFORE INSERT ON venture_owners
WHEN (SELECT COALESCE(SUM(share), 0) FROM venture_owners
       WHERE venture_id = NEW.venture_id)
     + NEW.share
     - COALESCE((SELECT share FROM venture_owners
                 WHERE venture_id = NEW.venture_id AND member_id = NEW.member_id), 0) > 100
BEGIN
  SELECT RAISE(ABORT, 'ownership shares cannot exceed 100');
END;

CREATE TRIGGER venture_owners_total_update
BEFORE UPDATE ON venture_owners
WHEN (SELECT COALESCE(SUM(share), 0) FROM venture_owners
       WHERE venture_id = NEW.venture_id)
     + NEW.share
     - COALESCE((SELECT share FROM venture_owners
                 WHERE venture_id = NEW.venture_id AND member_id = NEW.member_id), 0) > 100
BEGIN
  SELECT RAISE(ABORT, 'ownership shares cannot exceed 100');
END;
