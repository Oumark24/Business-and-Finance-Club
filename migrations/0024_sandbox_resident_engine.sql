-- Resident economic identities may have retryable expenses without becoming
-- club members or login accounts. Preserve every existing arrears row and all
-- journal/settlement references while extending only the debtor/creditor domain.

PRAGMA foreign_keys = ON;

CREATE TABLE arrears_new (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT REFERENCES members(id),
  debtor_type TEXT NOT NULL CHECK (debtor_type IN ('member', 'resident', 'city', 'market', 'venture')),
  debtor_id TEXT NOT NULL,
  creditor_type TEXT NOT NULL CHECK (creditor_type IN ('member', 'resident', 'city', 'market', 'venture')),
  creditor_id TEXT NOT NULL,
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  rule TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  created_at TEXT NOT NULL,
  settled_at TEXT,
  settlement_entry_id TEXT REFERENCES journal_entries(id)
);

INSERT INTO arrears_new
  (id, season_id, member_id, debtor_type, debtor_id, creditor_type, creditor_id,
   day, rule, amount, status, created_at, settled_at, settlement_entry_id)
SELECT id, season_id, member_id, debtor_type, debtor_id, creditor_type, creditor_id,
       day, rule, amount, status, created_at, settled_at, settlement_entry_id
  FROM arrears;

DROP TABLE arrears;
ALTER TABLE arrears_new RENAME TO arrears;
CREATE INDEX idx_arrears_member ON arrears (season_id, member_id, status);
CREATE INDEX idx_arrears_debtor ON arrears (season_id, debtor_type, debtor_id, status);
