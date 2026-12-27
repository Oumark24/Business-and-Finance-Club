-- Upgrade the legacy disabled-demand default without rewriting policy history.
-- Only an unversioned/version-1 default with no later policy or audited demand
-- override is eligible. The new policy starts on the next unprocessed day.

PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO policy_versions
  (id, season_id, version, effective_from_day, config_json, created_at)
SELECT
  'policy:' || pv.season_id || ':2',
  pv.season_id,
  2,
  sc.last_completed_day + 1,
  json_set(pv.config_json, '$.baselineDemandEnabled', json('true')),
  COALESCE(sc.last_completed_at, sc.updated_at, '1970-01-01T00:00:00.000Z')
FROM policy_versions pv
JOIN simulation_clock sc ON sc.season_id = pv.season_id
WHERE pv.version = 1
  AND (json_extract(pv.config_json, '$.baselineDemandEnabled') = 0
       OR json_extract(pv.config_json, '$.baselineDemandEnabled') IS NULL)
  AND NOT EXISTS (
    SELECT 1 FROM policy_versions newer
    WHERE newer.season_id = pv.season_id AND newer.version > pv.version
  )
  AND NOT EXISTS (
    SELECT 1 FROM steward_actions sa
    WHERE sa.season_id = pv.season_id
      AND sa.action = 'economic_policy_created'
      AND (
        json_extract(sa.detail_json, '$.payload.config.baselineDemandEnabled') IS NOT NULL
        OR json_extract(sa.detail_json, '$.config.baselineDemandEnabled') IS NOT NULL
      )
  );

INSERT OR IGNORE INTO steward_actions
  (id, season_id, actor_id, action, detail_json, created_at)
SELECT
  'steward:demand-upgrade:' || pv.season_id,
  pv.season_id,
  'system',
  'economic_policy_created',
  json_object(
    'policyVersionId', pv.id,
    'version', pv.version,
    'effectiveFromDay', pv.effective_from_day,
    'idempotencyKey', 'demand-upgrade:' || pv.season_id,
    'upgrade', json_object(
      'previousPolicyVersionId', 'policy:' || pv.season_id || ':1',
      'reason', 'legacy_default_funded_demand'
    )
  ),
  pv.created_at
FROM policy_versions pv
WHERE pv.version = 2
  AND pv.id = 'policy:' || pv.season_id || ':2'
  AND json_extract(pv.config_json, '$.baselineDemandEnabled') = 1
  AND EXISTS (
    SELECT 1 FROM policy_versions old
    WHERE old.season_id = pv.season_id AND old.version = 1
      AND (json_extract(old.config_json, '$.baselineDemandEnabled') = 0
           OR json_extract(old.config_json, '$.baselineDemandEnabled') IS NULL)
  )
  AND NOT EXISTS (
    SELECT 1 FROM steward_actions existing
    WHERE existing.season_id = pv.season_id
      AND existing.action = 'economic_policy_created'
  );
