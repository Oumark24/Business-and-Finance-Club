-- Business ownership applications are separate from approved ventures.
-- Pending rows never create a venture, owner, account, or financial entry.
-- Money columns use the season's storage scale (whole Orbs before 0016,
-- integer hundredths after 0016), just like the ventures table.

PRAGMA foreign_keys = ON;

CREATE TABLE venture_applications (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  applicant_id TEXT NOT NULL REFERENCES members(id),
  name TEXT NOT NULL CHECK (length(name) > 0 AND length(name) <= 80),
  sector TEXT NOT NULL,
  borough TEXT NOT NULL,
  offer TEXT NOT NULL CHECK (length(offer) > 0 AND length(offer) <= 120),
  price INTEGER NOT NULL CHECK (price > 0 AND typeof(price) = 'integer'),
  unit_cost INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost >= 0 AND typeof(unit_cost) = 'integer'),
  operating_costs INTEGER NOT NULL DEFAULT 0 CHECK (operating_costs >= 0 AND typeof(operating_costs) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  idempotency_key TEXT NOT NULL UNIQUE,
  canonical_payload_json TEXT NOT NULL,
  venture_id TEXT REFERENCES ventures(id),
  review_note TEXT CHECK (review_note IS NULL OR length(review_note) <= 500),
  reviewed_by TEXT REFERENCES members(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_venture_applications_season ON venture_applications (season_id, status, created_at);
CREATE INDEX idx_venture_applications_applicant ON venture_applications (season_id, applicant_id, status);
