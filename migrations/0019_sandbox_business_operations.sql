-- Business operations: owner terms, employees/payroll, automatic reputation,
-- predefined capacity investments, and visible shortfalls. All monetary
-- columns use the season's integer storage scale (hundredths after 0016).
-- Existing ventures, owners, sales, expenses, and journal history are copied
-- unchanged; the two small table rebuilds only relax internal-system metadata
-- and allow a market buyer without inventing a member identity.

PRAGMA foreign_keys = ON;

-- A sale can be made by a registered member or by the shared market/background
-- customer pool. Legacy member sales remain member rows; new market sales use
-- a nullable buyer_id plus the actual buyer cash account.
CREATE TABLE venture_sales_new (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  buyer_id TEXT REFERENCES members(id),
  buyer_type TEXT NOT NULL DEFAULT 'member' CHECK (buyer_type IN ('member', 'market')),
  buyer_account_id TEXT REFERENCES accounts(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND typeof(quantity) = 'integer'),
  total_amount INTEGER NOT NULL CHECK (total_amount > 0 AND typeof(total_amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

INSERT INTO venture_sales_new
  (id, venture_id, season_id, buyer_id, buyer_type, buyer_account_id,
   quantity, total_amount, idempotency_key, journal_entry_id, created_at)
SELECT id, venture_id, season_id, buyer_id, 'member', NULL,
       quantity, total_amount, idempotency_key, journal_entry_id, created_at
  FROM venture_sales;

DROP TABLE venture_sales;
ALTER TABLE venture_sales_new RENAME TO venture_sales;
CREATE INDEX idx_venture_sales_venture ON venture_sales (venture_id, created_at);
CREATE INDEX idx_venture_sales_buyer ON venture_sales (season_id, buyer_type, buyer_id);

-- Automatic expenses are system requests, not falsely attributed to an owner.
-- Owner-initiated expenses continue to store the authenticated requester.
CREATE TABLE venture_expenses_new (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  category TEXT NOT NULL CHECK (category IN ('operating', 'rent', 'tax', 'wages')),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  requested_by TEXT REFERENCES members(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

INSERT INTO venture_expenses_new
  (id, venture_id, season_id, category, amount, memo, requested_by,
   idempotency_key, journal_entry_id, created_at)
SELECT id, venture_id, season_id, category, amount, memo, requested_by,
       idempotency_key, journal_entry_id, created_at
  FROM venture_expenses;

DROP TABLE venture_expenses;
ALTER TABLE venture_expenses_new RENAME TO venture_expenses;
CREATE INDEX idx_venture_expenses_venture ON venture_expenses (venture_id, created_at);

-- Current employee assignments. Payroll history is separate and immutable, so
-- changing a wage or re-hiring a member never rewrites prior wages.
CREATE TABLE venture_employees (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  wage INTEGER NOT NULL CHECK (wage > 0 AND typeof(wage) = 'integer'),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1) AND typeof(active) = 'integer'),
  hired_at TEXT NOT NULL,
  terminated_at TEXT,
  UNIQUE (venture_id, member_id)
);

CREATE INDEX idx_venture_employees_venture ON venture_employees (venture_id, active);
CREATE INDEX idx_venture_employees_member ON venture_employees (season_id, member_id);

CREATE TABLE venture_employee_changes (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  actor_id TEXT NOT NULL REFERENCES members(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL CHECK (action IN ('hired', 'rehired', 'wage_changed')),
  wage INTEGER NOT NULL CHECK (wage > 0 AND typeof(wage) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_employee_changes_venture ON venture_employee_changes (venture_id, created_at);

CREATE TABLE venture_payrolls (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  employee_id TEXT NOT NULL REFERENCES venture_employees(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_payrolls_venture ON venture_payrolls (venture_id, day);

-- Reputation is derived from append-only behavioral events, never an
-- owner-editable score. A fulfilled sale is reliability evidence; a recorded
-- shortfall is a complaint/reliability event.
CREATE TABLE venture_reputation_events (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day >= 0 AND typeof(day) = 'integer'),
  delta INTEGER NOT NULL CHECK (typeof(delta) = 'integer'),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 80),
  source_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_reputation_venture ON venture_reputation_events (venture_id, created_at);

-- Predefined investments are selected by a server-side catalog key. The
-- purchase stores the actual cost and benefit; clients cannot invent upgrades.
CREATE TABLE venture_investment_purchases (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  investment_key TEXT NOT NULL,
  name TEXT NOT NULL,
  cost INTEGER NOT NULL CHECK (cost > 0 AND typeof(cost) = 'integer'),
  capacity_delta INTEGER NOT NULL DEFAULT 0
    CHECK (capacity_delta >= 0 AND typeof(capacity_delta) = 'integer'),
  reputation_delta INTEGER NOT NULL DEFAULT 0
    CHECK (typeof(reputation_delta) = 'integer'),
  idempotency_key TEXT NOT NULL UNIQUE,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_investments_venture ON venture_investment_purchases (venture_id, created_at);

-- Owner terms are current state on ventures; this append-only table preserves
-- the previous and new terms for audit without putting money in opaque JSON.
CREATE TABLE venture_term_changes (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  actor_id TEXT NOT NULL REFERENCES members(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  old_offer TEXT NOT NULL,
  new_offer TEXT NOT NULL,
  old_price INTEGER NOT NULL CHECK (typeof(old_price) = 'integer'),
  new_price INTEGER NOT NULL CHECK (typeof(new_price) = 'integer'),
  old_unit_cost INTEGER NOT NULL CHECK (typeof(old_unit_cost) = 'integer'),
  new_unit_cost INTEGER NOT NULL CHECK (typeof(new_unit_cost) = 'integer'),
  old_operating_costs INTEGER NOT NULL CHECK (typeof(old_operating_costs) = 'integer'),
  new_operating_costs INTEGER NOT NULL CHECK (typeof(new_operating_costs) = 'integer'),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_terms_venture ON venture_term_changes (venture_id, created_at);

-- Shortfalls are visible, retryable operations. They never create negative
-- asset balances or silently borrow money. The operation key is the original
-- deterministic scheduler key, so retrying cannot duplicate a posted entry.
CREATE TABLE venture_distress (
  id TEXT PRIMARY KEY,
  venture_id TEXT NOT NULL REFERENCES ventures(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  day INTEGER NOT NULL CHECK (day > 0 AND typeof(day) = 'integer'),
  operation TEXT NOT NULL CHECK (operation IN ('operating_expense', 'payroll', 'sale')),
  operation_key TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL CHECK (amount > 0 AND typeof(amount) = 'integer'),
  quantity INTEGER CHECK (quantity IS NULL OR (quantity > 0 AND typeof(quantity) = 'integer')),
  employee_id TEXT REFERENCES venture_employees(id),
  category TEXT,
  memo TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  policy_version_id TEXT REFERENCES policy_versions(id),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX idx_venture_distress_venture ON venture_distress (venture_id, status, day);
CREATE INDEX idx_venture_distress_season ON venture_distress (season_id, status, day);

-- Evidence tables are append-only. Current employee and distress state tables
-- intentionally remain updatable so assignments and retry outcomes can change.
CREATE TRIGGER venture_employee_changes_immutable_update
BEFORE UPDATE ON venture_employee_changes
BEGIN
  SELECT RAISE(ABORT, 'venture employee changes are immutable');
END;

CREATE TRIGGER venture_employee_changes_immutable_delete
BEFORE DELETE ON venture_employee_changes
BEGIN
  SELECT RAISE(ABORT, 'venture employee changes are immutable');
END;

CREATE TRIGGER venture_payrolls_immutable_update
BEFORE UPDATE ON venture_payrolls
BEGIN
  SELECT RAISE(ABORT, 'venture payroll records are immutable');
END;

CREATE TRIGGER venture_payrolls_immutable_delete
BEFORE DELETE ON venture_payrolls
BEGIN
  SELECT RAISE(ABORT, 'venture payroll records are immutable');
END;

CREATE TRIGGER venture_reputation_events_immutable_update
BEFORE UPDATE ON venture_reputation_events
BEGIN
  SELECT RAISE(ABORT, 'venture reputation events are immutable');
END;

CREATE TRIGGER venture_reputation_events_immutable_delete
BEFORE DELETE ON venture_reputation_events
BEGIN
  SELECT RAISE(ABORT, 'venture reputation events are immutable');
END;

CREATE TRIGGER venture_investment_purchases_immutable_update
BEFORE UPDATE ON venture_investment_purchases
BEGIN
  SELECT RAISE(ABORT, 'venture investment purchases are immutable');
END;

CREATE TRIGGER venture_investment_purchases_immutable_delete
BEFORE DELETE ON venture_investment_purchases
BEGIN
  SELECT RAISE(ABORT, 'venture investment purchases are immutable');
END;

CREATE TRIGGER venture_term_changes_immutable_update
BEFORE UPDATE ON venture_term_changes
BEGIN
  SELECT RAISE(ABORT, 'venture term changes are immutable');
END;

CREATE TRIGGER venture_term_changes_immutable_delete
BEFORE DELETE ON venture_term_changes
BEGIN
  SELECT RAISE(ABORT, 'venture term changes are immutable');
END;
