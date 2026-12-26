// Versioned economic policy service. Policy rows are immutable after insert;
// authorized callers create a new version rather than editing history.

import { requireActiveMembership } from './authorization.js';
import { normalizeEconomyConfig } from './initialization.js';
import { getMoneyScale } from './money-scale.js';
import { orbInputToStorage } from '../domain/money-conversion.js';

function requiredString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

async function requirePolicyManager(db, actor, seasonId, internal = false) {
  const membership = internal
    ? { member_id: actor?.id ?? 'system', role: 'steward' }
    : await requireActiveMembership(db, actor, seasonId);
  if (!internal && (!membership || !['steward', 'teacher', 'admin'].includes(membership.role))) {
    const error = new Error('forbidden');
    error.status = 403;
    throw error;
  }
  return membership;
}

export async function listEconomyPolicies(db, seasonId) {
  return db.all(
    `SELECT id, version, effective_from_day AS effectiveFromDay, config_json AS configJson, created_at AS createdAt
       FROM policy_versions WHERE season_id = ? ORDER BY version`,
    [seasonId]
  );
}

// This is intentionally a server service, not an enabled public mutation
// route. The owner’s approval matrix for sensitive steward operations remains
// undecided; the service still enforces the database-backed role on every call.
export async function createEconomyPolicy({
  db,
  seasonId,
  actor,
  config: inputConfig,
  effectiveFromDay,
  occurredAt,
  idempotencyKey,
  inputMoneyScale = 'orbs',
  internal = false
}) {
  requiredString(seasonId, 'seasonId');
  requiredString(occurredAt, 'occurredAt');
  requiredString(idempotencyKey, 'idempotencyKey');
  if (!Number.isSafeInteger(effectiveFromDay) || effectiveFromDay < 0) {
    throw new RangeError('effectiveFromDay must be a nonnegative integer');
  }
  const membership = await requirePolicyManager(db, actor, seasonId, internal);
  const priorAudit = await db.get('SELECT detail_json FROM steward_actions WHERE id = ?', [
    `steward:policy:${idempotencyKey}`
  ]);
  if (priorAudit) {
    const detail = JSON.parse(priorAudit.detail_json);
    const existing = await db.get('SELECT * FROM policy_versions WHERE id = ?', [detail.policyVersionId]);
    if (existing) return { status: 'duplicate', policy: existing };
  }
  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  if (!clock) throw new Error('simulation_clock_not_initialized');
  if (effectiveFromDay <= clock.last_completed_day) {
    throw new RangeError('effectiveFromDay must be after the last completed day');
  }
  const moneyScale = await getMoneyScale(db, seasonId);
  // Policy input is an external Orbs configuration. Convert it once here;
  // normalizeEconomyConfig then handles storage-unit explicit paths and
  // storage-unit conversion of any defaulted path values.
  if (!['orbs', 'storage'].includes(inputMoneyScale)) throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  const storageConfig = inputMoneyScale === 'storage' ? inputConfig : orbInputToStorage(inputConfig, moneyScale);
  const config = normalizeEconomyConfig(storageConfig, { defaultScale: moneyScale, inputMoneyScale: 'storage' });
  const latest = await db.get(
    'SELECT version FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1',
    [seasonId]
  );
  const version = (latest?.version ?? 0) + 1;
  const id = `policy:${seasonId}:${version}`;
  const configJson = JSON.stringify(config);
  const auditId = `steward:policy:${idempotencyKey}`;
  try {
    await db.batch([
      {
        sql: `INSERT INTO policy_versions
                (id, season_id, version, effective_from_day, config_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [id, seasonId, version, effectiveFromDay, configJson, occurredAt]
      },
      {
        sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
              VALUES (?, ?, ?, 'economic_policy_created', ?, ?)`,
        params: [
          auditId,
          seasonId,
          membership.member_id,
          JSON.stringify({ policyVersionId: id, version, effectiveFromDay, idempotencyKey }),
          occurredAt
        ]
      }
    ]);
  } catch (error) {
    if (/UNIQUE constraint failed: policy_versions\./.test(error?.message ?? '')) {
      const existing = await db.get('SELECT * FROM policy_versions WHERE id = ?', [id]);
      if (existing?.config_json === configJson && existing?.effective_from_day === effectiveFromDay) {
        return { status: 'duplicate', policy: existing };
      }
      throw new Error('policy_version_conflict');
    }
    throw error;
  }
  const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [id]);
  return { status: 'posted', policy };
}
