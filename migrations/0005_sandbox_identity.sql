-- NYC Economy Sandbox identity & account management schema (D1 / SQLite).
-- Adds real account credentials to members (nullable so existing synthetic
--/test member rows are preserved untouched), expands membership roles to
-- support the leadership structure (member / steward / teacher / admin)
-- while preserving every existing membership row, and adds tables for
-- sessions, email verification, password recovery, rate limiting, admin
-- audit events, and registration idempotency.
--
-- Password hashes are PBKDF2-SHA256 strings produced by Web Crypto; this
-- schema never stores plaintext or reversibly encrypted passwords.
-- Email and recovery tokens are stored only as SHA-256 hashes.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- members: add account credentials (nullable for pre-existing rows).
-- ---------------------------------------------------------------------------
ALTER TABLE members ADD COLUMN username TEXT;
ALTER TABLE members ADD COLUMN email TEXT;
ALTER TABLE members ADD COLUMN password_hash TEXT;
ALTER TABLE members ADD COLUMN email_verified_at TEXT;

-- Case-insensitive uniqueness for registered usernames and emails.
-- Partial indexes keep pre-existing rows (NULL username/email) valid.
CREATE UNIQUE INDEX idx_members_username_unique ON members (lower(username)) WHERE username IS NOT NULL;
CREATE UNIQUE INDEX idx_members_email_unique ON members (lower(email)) WHERE email IS NOT NULL;

-- ---------------------------------------------------------------------------
-- memberships: expand roles to support member / steward / teacher / admin
-- while preserving every existing row. SQLite cannot alter a CHECK, so the
-- table is rebuilt. Nothing references memberships by foreign key, so the
-- rebuild is safe; the season/role index is recreated.
-- ---------------------------------------------------------------------------
CREATE TABLE memberships_new (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  role TEXT NOT NULL CHECK (role IN ('member', 'steward', 'teacher', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  UNIQUE (member_id, season_id)
);

INSERT INTO memberships_new (id, member_id, season_id, role, status)
  SELECT id, member_id, season_id, role, status FROM memberships;

DROP TABLE memberships;
ALTER TABLE memberships_new RENAME TO memberships;

CREATE INDEX idx_memberships_season ON memberships (season_id, role);

-- ---------------------------------------------------------------------------
-- sessions: server-side sessions. Only the SHA-256 hash of the session token
-- is stored; the raw token exists solely in the HttpOnly browser cookie.
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  user_agent TEXT
);

CREATE INDEX idx_sessions_member ON sessions (member_id, revoked_at);

-- ---------------------------------------------------------------------------
-- email_verifications: single-use, expiring email ownership tokens.
-- ---------------------------------------------------------------------------
CREATE TABLE email_verifications (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX idx_email_verifications_member ON email_verifications (member_id, used_at);

-- ---------------------------------------------------------------------------
-- password_resets: single-use, expiring recovery credentials. Either the
-- member requests recovery or an administrator initiates it; in both cases
-- the member chooses the new password. requestd_by_admin_id is set only for
-- administrator-initiated recovery. The raw token is only ever sent to the
-- member's registered email address.
-- ---------------------------------------------------------------------------
CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  token_hash TEXT NOT NULL UNIQUE,
  requested_by TEXT NOT NULL CHECK (requested_by IN ('member', 'admin')),
  requested_by_admin_id TEXT REFERENCES members(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX idx_password_resets_member ON password_resets (member_id, used_at);

-- ---------------------------------------------------------------------------
-- auth_rate_limits: fixed-window counters for brute-force protection on
-- login, registration resend, and password recovery endpoints.
-- ---------------------------------------------------------------------------
CREATE TABLE auth_rate_limits (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0 AND typeof(count) = 'integer'),
  PRIMARY KEY (bucket, window_start)
);

-- ---------------------------------------------------------------------------
-- admin_audit_events: append-only record of sensitive account-management
-- actions. Password hashes are never written here or anywhere else.
-- ---------------------------------------------------------------------------
CREATE TABLE admin_audit_events (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL,
  target_member_id TEXT REFERENCES members(id),
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_admin_audit_created ON admin_audit_events (created_at);

-- ---------------------------------------------------------------------------
-- registration_keys: idempotency for repeated registration requests. A
-- repeated request with the same Idempotency-Key returns the original
-- result instead of creating a duplicate member.
-- ---------------------------------------------------------------------------
CREATE TABLE registration_keys (
  idempotency_key TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  created_at TEXT NOT NULL
);
