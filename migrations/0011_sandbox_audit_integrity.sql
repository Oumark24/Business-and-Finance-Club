-- Audit records are evidence, not editable status fields.

PRAGMA foreign_keys = ON;

CREATE TRIGGER steward_actions_immutable_update
BEFORE UPDATE ON steward_actions
BEGIN
  SELECT RAISE(ABORT, 'steward audit records are immutable');
END;

CREATE TRIGGER steward_actions_immutable_delete
BEFORE DELETE ON steward_actions
BEGIN
  SELECT RAISE(ABORT, 'steward audit records are immutable');
END;

CREATE TRIGGER admin_audit_events_immutable_update
BEFORE UPDATE ON admin_audit_events
BEGIN
  SELECT RAISE(ABORT, 'admin audit records are immutable');
END;

CREATE TRIGGER admin_audit_events_immutable_delete
BEFORE DELETE ON admin_audit_events
BEGIN
  SELECT RAISE(ABORT, 'admin audit records are immutable');
END;
