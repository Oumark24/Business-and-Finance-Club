-- NYC Economy Sandbox ventures schema (D1 / SQLite semantics).
-- Simple v1 ventures: creation, sales, equity contributions, and pro-rata
-- distributions. No loans, exchange orders, or complex inventory chains.

PRAGMA foreign_keys = ON;

CREATE TABLE ventures (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  sector TEXT NOT NULL CHECK (sector IN ('food', 'retail', 'professional-services', 'media', 'logistics')),
  borough TEXT NOT NULL CHECK (borough IN ('manhattan', 'brooklyn', 'queens', 'bronx', 'staten-island')),
  offer TEXT NOT NULL CHECK (length(offer) BETWEEN 1 AND 120),
  price INTEGER NOT NULL CHECK (price > 0 AND typeof(price) = 'integer'),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0 AND typeof(unit_cost) = 'integer'),
  operating_costs INTEGER NOT NULL DEFAULT 0
    CHECK (operating_costs >= 0 AND typeof(operating_costs) = 'integer'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  created_at TEXT NOT NULL
);

-- Ownership shares are integer percentages; the venture total may not exceed
-- 100. Distributions are pro rata by these recorded shares.
CREATE TABLE venture_owners (
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  share INTEGER NOT NULL CHECK (share > 0 AND share <= 100 AND typeof(share) = 'integer'),
  PRIMARY KEY (venture_id, member_id)
);

CREATE TABLE venture_sales (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  buyer_id TEXT NOT NULL REFERENCES members(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND typeof(quantity) = 'integer'),
  total_amount INTEGER NOT NULL CHECK (total_amount > 0 AND typeof(total_amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE TABLE equity_contributions (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  investor_id TEXT NOT NULL REFERENCES members(id),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  ownership_share INTEGER NOT NULL
    CHECK (ownership_share > 0 AND ownership_share <= 100 AND typeof(ownership_share) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE TABLE distributions (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_ventures_season ON ventures (season_id, status);
CREATE INDEX idx_venture_owners_member ON venture_owners (member_id);
CREATE INDEX idx_venture_sales_venture ON venture_sales (venture_id, created_at);
