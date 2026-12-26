-- Add explicit resident bindings without rewriting legacy financial rows.
-- NULL resident_id means a legacy member-scoped row. New resident-bound rows
-- store the resident ID explicitly and use the existing resident account
-- namespace. Authenticated member IDs remain in fields that require a members
-- foreign key; resident_id identifies the economic subject without creating a
-- login identity or school membership for a simulated resident.

PRAGMA foreign_keys = ON;

ALTER TABLE member_cash_requests ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE member_savings ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE savings_goals ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE savings_goal_contributions ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE portfolio_positions ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE portfolio_trades ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE loans ADD COLUMN resident_id TEXT REFERENCES residents(id);
ALTER TABLE venture_owners ADD COLUMN resident_id TEXT REFERENCES residents(id);

CREATE INDEX idx_member_cash_requests_resident ON member_cash_requests (season_id, resident_id);
CREATE INDEX idx_member_savings_resident ON member_savings (season_id, resident_id);
CREATE INDEX idx_savings_goals_resident ON savings_goals (season_id, resident_id);
CREATE INDEX idx_savings_contributions_resident ON savings_goal_contributions (season_id, resident_id);
CREATE INDEX idx_portfolio_positions_resident ON portfolio_positions (season_id, resident_id);
CREATE INDEX idx_portfolio_trades_resident ON portfolio_trades (season_id, resident_id);
CREATE INDEX idx_loans_resident ON loans (season_id, resident_id);
CREATE INDEX idx_venture_owners_resident ON venture_owners (resident_id);
