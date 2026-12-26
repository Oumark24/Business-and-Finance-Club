-- Server-backed personal practice portfolio. Quotes and positions are persistent
-- server state; trades are immutable ledger-backed financial records.

PRAGMA foreign_keys = ON;

CREATE TABLE personal_market_state (
  season_id TEXT PRIMARY KEY REFERENCES seasons(id),
  current_month_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE personal_market_quotes (
  season_id TEXT NOT NULL REFERENCES seasons(id),
  symbol TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0 AND typeof(price) = 'integer'),
  change_cents INTEGER NOT NULL DEFAULT 0 CHECK (typeof(change_cents) = 'integer'),
  change_bps INTEGER NOT NULL DEFAULT 0 CHECK (typeof(change_bps) = 'integer'),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (season_id, symbol)
);

CREATE TABLE portfolio_positions (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  symbol TEXT NOT NULL,
  shares INTEGER NOT NULL CHECK (shares >= 0 AND typeof(shares) = 'integer'),
  cost_basis INTEGER NOT NULL CHECK (cost_basis >= 0 AND typeof(cost_basis) = 'integer'),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (season_id, member_id, symbol)
);

CREATE INDEX idx_portfolio_positions_member ON portfolio_positions (season_id, member_id, symbol);

CREATE TABLE portfolio_trades (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  shares INTEGER NOT NULL CHECK (shares > 0 AND typeof(shares) = 'integer'),
  price INTEGER NOT NULL CHECK (price > 0 AND typeof(price) = 'integer'),
  gross INTEGER NOT NULL CHECK (gross > 0 AND typeof(gross) = 'integer'),
  fee INTEGER NOT NULL CHECK (fee >= 0 AND typeof(fee) = 'integer'),
  released_cost_basis INTEGER,
  realized_pl INTEGER,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  CHECK (side = 'buy' OR (released_cost_basis IS NOT NULL AND realized_pl IS NOT NULL))
);

CREATE INDEX idx_portfolio_trades_member ON portfolio_trades (season_id, member_id, created_at);

CREATE TRIGGER portfolio_position_identity_immutable
BEFORE UPDATE OF season_id, member_id, symbol, created_at ON portfolio_positions
BEGIN
  SELECT RAISE(ABORT, 'portfolio position identity is immutable');
END;

CREATE TRIGGER portfolio_trade_financial_fields_immutable
BEFORE UPDATE OF season_id, member_id, symbol, side, shares, price, gross, fee,
                 released_cost_basis, realized_pl, journal_entry_id, idempotency_key, created_at
ON portfolio_trades
BEGIN
  SELECT RAISE(ABORT, 'portfolio trade financial fields are immutable');
END;

CREATE TRIGGER portfolio_trades_immutable_delete
BEFORE DELETE ON portfolio_trades
BEGIN
  SELECT RAISE(ABORT, 'portfolio trades are immutable');
END;
