-- Fractional Orbs: authoritative money is stored as integer hundredths.
-- 1 Orb = 100 minor units. Existing whole-Orb values are converted exactly
-- once; no REAL money columns or floating-point money arithmetic are used.
--
-- Typed money columns converted by this migration:
--   seasons.opening_supply
--   engine_events.amount, arrears.amount
--   engine_snapshots.outstanding_orbs, total_cash, issued_orbs, destroyed_orbs
--   ventures.price, unit_cost, operating_costs
--   venture_sales.total_amount, equity_contributions.amount,
--   distributions.amount, venture_restocks.amount, venture_expenses.amount
--   ownership_grants.amount, journal_lines.debit, journal_lines.credit
-- balance_cache is rebuilt from the scaled journal_lines, rather than scaled
-- independently, so it remains a derived and reconcilable projection.
--
-- seasons.money_scale is the application-layer scale marker. Existing rows
-- are backfilled to 100 and new rows default to 100. A schema without this
-- column is a legacy scale-1 schema; application readers must retain that
-- fallback (COALESCE/absent-column => 1), rather than infer scale from a
-- column name or from an individual value.
--
-- Only the five known money keys directly beneath each policy paths object
-- are converted: startingCash, wage, livingCost, rent, and tax. Clock rates,
-- baseline flags, ownership shares, quantities, days, and unrelated JSON are
-- not money and are left unchanged. Other JSON columns are opaque historical
-- evidence and are deliberately not recursively guessed at by key name:
--   journal_request_payloads.canonical_payload_json (its payload_hash is derived)
--   venture_creation_requests.canonical_payload_json
--   note_references.snapshot_json, onboarding_progress.day_review_snapshot_json
--   journal_entry_metadata.metadata_json, steward_actions.detail_json,
--   admin_audit_events.detail_json, balance_reconciliation_results.mismatches_json,
--   balance_repair_audit.details_json
-- Opaque JSON evidence remains in the explicit Orb-denominated (scale 1)
-- presentation format. Legacy rows already use that format; new writers must
-- convert known money paths from storage units before serializing evidence.
-- Canonical idempotency payloads use the same Orb-denominated representation,
-- so legacy whole-Orb payloads and new fractional requests compare exactly
-- without updating immutable rows or trusting a generic JSON key heuristic.
-- Do not deploy this migration with writers that still assume whole-Orb typed
-- columns.

PRAGMA foreign_keys = ON;

-- Keep every statement in this file in one migration batch. D1 migration
-- batches provide the atomic boundary; explicit transaction-control statements
-- are intentionally avoided for D1 compatibility.

ALTER TABLE seasons
  ADD COLUMN money_scale INTEGER NOT NULL DEFAULT 100
  CHECK (money_scale = 100 AND typeof(money_scale) = 'integer');

UPDATE seasons
SET opening_supply = opening_supply * 100;

-- policy_versions is an FK parent and has immutable history. Do not drop it;
-- temporarily bypass only its UPDATE trigger while converting the unit of
-- the known JSON money values, then restore the original trigger verbatim.
DROP TRIGGER policy_versions_immutable_update;

-- Fail closed instead of silently retaining a non-integer legacy money value
-- (or overflowing one into REAL). NULL is retained as an explicit unknown;
-- missing keys are not created by the conversion below.
CREATE TRIGGER policy_versions_fractional_migration_guard
BEFORE UPDATE ON policy_versions
WHEN EXISTS (
  SELECT 1
  FROM json_tree(NEW.config_json) AS node
  JOIN json_tree(NEW.config_json) AS path_node ON path_node.id = node.parent
  WHERE node.key IN ('startingCash', 'wage', 'livingCost', 'rent', 'tax')
    AND path_node.path = '$.paths'
    AND path_node.type = 'object'
    AND node.type NOT IN ('integer', 'null')
)
BEGIN
  SELECT RAISE(ABORT, 'policy money values must be integer whole Orbs');
END;

WITH RECURSIVE
  policy_money_targets(id, ord, fullkey) AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY id ORDER BY fullkey), fullkey
    FROM (
      SELECT DISTINCT p.id, node.fullkey AS fullkey
      FROM policy_versions AS p
      JOIN json_tree(p.config_json) AS node
      JOIN json_tree(p.config_json) AS path_node ON path_node.id = node.parent
      WHERE node.key IN ('startingCash', 'wage', 'livingCost', 'rent', 'tax')
        AND path_node.path = '$.paths'
        AND path_node.type = 'object'
    )
  ),
  scaled_policy(id, ord, config_json) AS (
    SELECT id, 0, config_json FROM policy_versions
    UNION ALL
    SELECT scaled.id, scaled.ord + 1,
      CASE
        WHEN json_type(scaled.config_json, targets.fullkey) = 'integer'
        THEN json_set(
          scaled.config_json,
          targets.fullkey,
          json_extract(scaled.config_json, targets.fullkey) * 100
        )
        ELSE scaled.config_json
      END
    FROM scaled_policy AS scaled
    JOIN policy_money_targets AS targets
      ON targets.id = scaled.id AND targets.ord = scaled.ord + 1
    WHERE scaled.ord < (
      SELECT COUNT(*) FROM policy_money_targets AS targets WHERE targets.id = scaled.id
    )
  )
UPDATE policy_versions
SET config_json = (
  SELECT scaled.config_json
  FROM scaled_policy AS scaled
  WHERE scaled.id = policy_versions.id
    AND scaled.ord = (
      SELECT COUNT(*) FROM policy_money_targets AS targets WHERE targets.id = policy_versions.id
    )
);

DROP TRIGGER policy_versions_fractional_migration_guard;

CREATE TRIGGER policy_versions_immutable_update
BEFORE UPDATE ON policy_versions
BEGIN
  SELECT RAISE(ABORT, 'policy versions are immutable');
END;

-- journal_lines and ownership_grants are converted without rebuilding their
-- FK parent tables. Their other constraints and DELETE triggers stay in place.
DROP TRIGGER journal_lines_immutable_update;
UPDATE journal_lines
SET debit = debit * 100,
    credit = credit * 100;
CREATE TRIGGER journal_lines_immutable_update
BEFORE UPDATE ON journal_lines
BEGIN
  SELECT RAISE(ABORT, 'posted journal lines are immutable');
END;

DROP TRIGGER ownership_grants_immutable_update;
UPDATE ownership_grants
SET amount = amount * 100;
CREATE TRIGGER ownership_grants_immutable_update
BEFORE UPDATE ON ownership_grants
BEGIN
  SELECT RAISE(ABORT, 'ownership grants are immutable');
END;

UPDATE engine_events
SET amount = amount * 100;

UPDATE arrears
SET amount = amount * 100;

UPDATE engine_snapshots
SET outstanding_orbs = outstanding_orbs * 100,
    total_cash = total_cash * 100,
    issued_orbs = issued_orbs * 100,
    destroyed_orbs = destroyed_orbs * 100;

UPDATE ventures
SET price = price * 100,
    unit_cost = unit_cost * 100,
    operating_costs = operating_costs * 100;

UPDATE venture_sales
SET total_amount = total_amount * 100;

UPDATE equity_contributions
SET amount = amount * 100;

UPDATE distributions
SET amount = amount * 100;

UPDATE venture_restocks
SET amount = amount * 100;

UPDATE venture_expenses
SET amount = amount * 100;

-- Rebuild the derived cache from the source of truth. LEFT JOIN retains an
-- explicit zero row for accounts that have no journal lines. The existing
-- asset-nonnegative triggers remain active and reject an invalid rebuild.
DELETE FROM balance_cache;
INSERT INTO balance_cache (account_id, debit_total, credit_total)
SELECT a.id,
       COALESCE(SUM(jl.debit), 0),
       COALESCE(SUM(jl.credit), 0)
FROM accounts AS a
LEFT JOIN journal_lines AS jl ON jl.account_id = a.id
GROUP BY a.id;

