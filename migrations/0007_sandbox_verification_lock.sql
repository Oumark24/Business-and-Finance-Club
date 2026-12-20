-- Cross-isolate serialization for verification-email resend issuance.
-- A short lease prevents two Worker isolates from invalidating each other's
-- newly delivered tokens. The lease expires automatically after a crash; the
-- owner check ensures only the lock holder can release it.

CREATE TABLE email_verification_locks (
  member_id TEXT PRIMARY KEY REFERENCES members(id),
  locked_at INTEGER NOT NULL,
  owner_id TEXT NOT NULL
);
