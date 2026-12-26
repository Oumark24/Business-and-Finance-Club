-- Notifications are projections of real server records, never fabricated events.
-- Synchronization is idempotent by event_key; only read_at is member-editable.

PRAGMA foreign_keys = ON;

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  event_key TEXT NOT NULL UNIQUE,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  related_entry_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE INDEX idx_notifications_member ON notifications (season_id, member_id, read_at, created_at);
CREATE INDEX idx_notifications_severity ON notifications (season_id, severity, read_at);

CREATE TRIGGER notifications_financial_fields_immutable
BEFORE UPDATE OF season_id, member_id, event_key, notification_type, title, body, severity, related_entry_id, created_at
ON notifications
BEGIN
  SELECT RAISE(ABORT, 'notification event fields are immutable');
END;

CREATE TRIGGER notifications_immutable_delete
BEFORE DELETE ON notifications
BEGIN
  SELECT RAISE(ABORT, 'notifications are immutable');
END;
