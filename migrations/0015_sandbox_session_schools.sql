-- Optional selected school/economy for each authenticated session.
-- NULL means that the account has not selected a school yet. Economy API
-- routes still require an active membership in the selected season.

PRAGMA foreign_keys = ON;

ALTER TABLE sessions ADD COLUMN season_id TEXT REFERENCES seasons(id);

CREATE INDEX idx_sessions_season ON sessions (season_id);
