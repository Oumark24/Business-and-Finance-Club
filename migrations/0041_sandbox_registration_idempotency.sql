-- Durable canonical registration replay evidence. The canonical JSON contains
-- identity fields and a PBKDF2 password hash, never plaintext passwords.
-- Existing rows remain NULL and use the legacy member/hash comparison path.

PRAGMA foreign_keys = ON;

ALTER TABLE registration_keys ADD COLUMN canonical_payload_json TEXT;
ALTER TABLE registration_keys ADD COLUMN payload_hash TEXT;
