-- NYC Economy Sandbox research and stewardship schema (D1 / SQLite).
-- Case notes store immutable data snapshots captured at save time so a note
-- remains historically accurate after the economy changes. Stewardship
-- metadata supports aggregate-only steward views and an audit trail;
-- sensitive operations stay disabled until the owner approves a matrix.

PRAGMA foreign_keys = ON;

CREATE TABLE case_notes (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  author_id TEXT NOT NULL REFERENCES members(id),
  template TEXT NOT NULL CHECK (template IN ('company-analysis', 'investment-thesis', 'economic-commentary', 'financial-review')),
  period_from TEXT,
  period_to TEXT,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  created_at TEXT NOT NULL
);

-- Immutable snapshots of cited data, captured when the note is saved.
CREATE TABLE note_references (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES case_notes(id),
  reference_type TEXT NOT NULL CHECK (reference_type IN ('venture', 'statement', 'transaction', 'indicator')),
  reference_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL
);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES case_notes(id),
  author_id TEXT NOT NULL REFERENCES members(id),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TEXT NOT NULL
);

CREATE TABLE steward_actions (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  action TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_case_notes_season ON case_notes (season_id, created_at);
CREATE INDEX idx_case_notes_author ON case_notes (author_id);
CREATE INDEX idx_note_references_note ON note_references (note_id);
CREATE INDEX idx_comments_note ON comments (note_id);
CREATE INDEX idx_steward_actions_season ON steward_actions (season_id, created_at);

-- Saved notes and their snapshots are historical records: no edits or
-- deletes after saving.
CREATE TRIGGER case_notes_immutable_update
BEFORE UPDATE ON case_notes
BEGIN
  SELECT RAISE(ABORT, 'saved case notes are immutable');
END;

CREATE TRIGGER case_notes_immutable_delete
BEFORE DELETE ON case_notes
BEGIN
  SELECT RAISE(ABORT, 'saved case notes are immutable');
END;

CREATE TRIGGER note_references_immutable_update
BEFORE UPDATE ON note_references
BEGIN
  SELECT RAISE(ABORT, 'note snapshots are immutable');
END;

CREATE TRIGGER note_references_immutable_delete
BEFORE DELETE ON note_references
BEGIN
  SELECT RAISE(ABORT, 'note snapshots are immutable');
END;
