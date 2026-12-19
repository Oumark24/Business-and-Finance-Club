-- NYC Economy Sandbox core schema (D1 / SQLite semantics).
-- All money is stored as whole Orbs: INTEGER columns with nonnegative checks.
-- Posted journal entries and lines are immutable; corrections use reversal
-- entries (enforced by triggers below).

PRAGMA foreign_keys = ON;

CREATE TABLE seasons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) > 0 AND length(name) <= 120),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  opening_supply INTEGER NOT NULL DEFAULT 0
    CHECK (opening_supply >= 0 AND typeof(opening_supply) = 'integer'),
  created_at TEXT NOT NULL
);

CREATE TABLE policy_versions (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  version INTEGER NOT NULL CHECK (version > 0 AND typeof(version) = 'integer'),
  effective_from_day INTEGER NOT NULL CHECK (effective_from_day >= 0 AND typeof(effective_from_day) = 'integer'),
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  UNIQUE (season_id, version)
);

-- Synthetic/local identities only. Intentionally no email column: the
-- school-email versus invited-email policy is an open owner decision.
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  alias TEXT NOT NULL CHECK (length(alias) > 0 AND length(alias) <= 40),
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  role TEXT NOT NULL CHECK (role IN ('member', 'steward')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  UNIQUE (member_id, season_id)
);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('member', 'venture', 'city', 'market')),
  owner_id TEXT NOT NULL,
  code TEXT NOT NULL CHECK (length(code) > 0 AND length(code) <= 60),
  name TEXT NOT NULL CHECK (length(name) > 0 AND length(name) <= 120),
  category TEXT NOT NULL CHECK (category IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  -- Statement classification: cash/investment/receivable asset groups,
  -- contribution/retained equity groups, cogs/operating/tax expense groups.
  -- Drives income-statement, cash-flow, and balance-sheet projections.
  statement_group TEXT NOT NULL DEFAULT 'other' CHECK (length(statement_group) > 0 AND length(statement_group) <= 40),
  -- Account codes are unique per owner (each member has their own
  -- 'member-cash' code, for example).
  UNIQUE (season_id, owner_type, owner_id, code)
);

CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  policy_version_id TEXT REFERENCES policy_versions(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  occurred_at TEXT NOT NULL,
  reverses_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE TABLE journal_lines (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  debit INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0 AND typeof(debit) = 'integer'),
  credit INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0 AND typeof(credit) = 'integer'),
  -- Exactly one positive side per line; a multi-row journal is balanced in
  -- the posting service because a row-level CHECK cannot span rows.
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

-- Derived performance cache only; must always reconcile to journal_lines.
-- Signed balances are derived from category + debit/credit totals.
CREATE TABLE balance_cache (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  debit_total INTEGER NOT NULL DEFAULT 0 CHECK (debit_total >= 0 AND typeof(debit_total) = 'integer'),
  credit_total INTEGER NOT NULL DEFAULT 0 CHECK (credit_total >= 0 AND typeof(credit_total) = 'integer')
);

CREATE INDEX idx_journal_entries_season ON journal_entries (season_id, occurred_at);
CREATE INDEX idx_journal_lines_entry ON journal_lines (entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines (account_id);
CREATE INDEX idx_accounts_owner ON accounts (season_id, owner_type, owner_id);
CREATE INDEX idx_memberships_season ON memberships (season_id, role);

CREATE TRIGGER journal_entries_immutable_update
BEFORE UPDATE ON journal_entries
BEGIN
  SELECT RAISE(ABORT, 'posted journal entries are immutable');
END;

CREATE TRIGGER journal_entries_immutable_delete
BEFORE DELETE ON journal_entries
BEGIN
  SELECT RAISE(ABORT, 'posted journal entries are immutable');
END;

CREATE TRIGGER journal_lines_immutable_update
BEFORE UPDATE ON journal_lines
BEGIN
  SELECT RAISE(ABORT, 'posted journal lines are immutable');
END;

CREATE TRIGGER journal_lines_immutable_delete
BEFORE DELETE ON journal_lines
BEGIN
  SELECT RAISE(ABORT, 'posted journal lines are immutable');
END;
