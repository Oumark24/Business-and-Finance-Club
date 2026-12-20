-- Phase 5 ledger corrections: canonical idempotency, journal metadata
-- coverage, balance-cache reconciliation results, and repair audit.
-- Forward-only: existing journal history, balance caches, and all prior
-- records are preserved untouched. Legacy rows remain readable with
-- unknown/NULL metadata; nothing is fabricated or backfilled.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- journal_entry_metadata: actor/operation/entity/request identity for new
-- entries. Legacy entries have no row here and are treated as unknown.
-- ---------------------------------------------------------------------------
CREATE TABLE journal_entry_metadata (
  entry_id TEXT PRIMARY KEY REFERENCES journal_entries(id),
  actor_id TEXT,
  operation TEXT,
  entity_type TEXT,
  entity_id TEXT,
  request_identity TEXT,
  policy_version_id TEXT REFERENCES policy_versions(id),
  occurred_at TEXT NOT NULL,
  reverses_entry_id TEXT REFERENCES journal_entries(id),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (length(metadata_json) <= 8000),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_journal_entry_metadata_actor ON journal_entry_metadata (actor_id);
CREATE INDEX idx_journal_entry_metadata_operation ON journal_entry_metadata (operation, entity_type, entity_id);
CREATE INDEX idx_journal_entry_metadata_request ON journal_entry_metadata (request_identity);

-- ---------------------------------------------------------------------------
-- journal_request_payloads: canonical server-built request payloads used for
-- idempotency comparison. The payload hash is computed by the server from
-- financially meaningful fields only; client-supplied hashes are never
-- trusted. occurredAt/id/createdAt are excluded so concurrent identical
-- retries are not distinguished merely by generated timestamps.
-- ---------------------------------------------------------------------------
CREATE TABLE journal_request_payloads (
  entry_id TEXT PRIMARY KEY REFERENCES journal_entries(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  canonical_payload_json TEXT NOT NULL CHECK (length(canonical_payload_json) <= 16000),
  payload_hash TEXT NOT NULL,
  operation TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_journal_request_payloads_key ON journal_request_payloads (idempotency_key);

-- ---------------------------------------------------------------------------
-- balance_reconciliation_results: timestamped, append-only reconciliation
-- results per season. Exposed only through authorized operator/service
-- surfaces, never ordinary member responses.
-- ---------------------------------------------------------------------------
CREATE TABLE balance_reconciliation_results (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  ran_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reconciled', 'mismatch', 'error')),
  mismatch_count INTEGER NOT NULL DEFAULT 0
    CHECK (mismatch_count >= 0 AND typeof(mismatch_count) = 'integer'),
  mismatches_json TEXT NOT NULL DEFAULT '[]' CHECK (length(mismatches_json) <= 16000),
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_balance_reconciliation_season ON balance_reconciliation_results (season_id, ran_at);

-- ---------------------------------------------------------------------------
-- balance_repair_audit: explicit, authorized repair actions on the derived
-- balance cache. Every rebuild/repair is audited atomically.
-- ---------------------------------------------------------------------------
CREATE TABLE balance_repair_audit (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('rebuild', 'repair')),
  reconciliation_result_id TEXT REFERENCES balance_reconciliation_results(id),
  details_json TEXT NOT NULL DEFAULT '{}' CHECK (length(details_json) <= 8000),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_balance_repair_audit_season ON balance_repair_audit (season_id, created_at);

-- ---------------------------------------------------------------------------
-- Immutability triggers: these records are evidence, not editable state.
-- ---------------------------------------------------------------------------
CREATE TRIGGER journal_entry_metadata_immutable_update
BEFORE UPDATE ON journal_entry_metadata
BEGIN
  SELECT RAISE(ABORT, 'journal entry metadata is immutable');
END;

CREATE TRIGGER journal_entry_metadata_immutable_delete
BEFORE DELETE ON journal_entry_metadata
BEGIN
  SELECT RAISE(ABORT, 'journal entry metadata is immutable');
END;

CREATE TRIGGER journal_request_payloads_immutable_update
BEFORE UPDATE ON journal_request_payloads
BEGIN
  SELECT RAISE(ABORT, 'journal request payloads are immutable');
END;

CREATE TRIGGER journal_request_payloads_immutable_delete
BEFORE DELETE ON journal_request_payloads
BEGIN
  SELECT RAISE(ABORT, 'journal request payloads are immutable');
END;

CREATE TRIGGER balance_reconciliation_results_immutable_update
BEFORE UPDATE ON balance_reconciliation_results
BEGIN
  SELECT RAISE(ABORT, 'reconciliation results are immutable');
END;

CREATE TRIGGER balance_reconciliation_results_immutable_delete
BEFORE DELETE ON balance_reconciliation_results
BEGIN
  SELECT RAISE(ABORT, 'reconciliation results are immutable');
END;

CREATE TRIGGER balance_repair_audit_immutable_update
BEFORE UPDATE ON balance_repair_audit
BEGIN
  SELECT RAISE(ABORT, 'repair audit records are immutable');
END;

CREATE TRIGGER balance_repair_audit_immutable_delete
BEFORE DELETE ON balance_repair_audit
BEGIN
  SELECT RAISE(ABORT, 'repair audit records are immutable');
END;
