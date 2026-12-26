// Versioned economic policy service. Policy rows are immutable after insert;
// authorized callers create a new version rather than editing history.
//
// Idempotency keys are scoped by season and actor. The audit row stores the
// complete normalized request payload so a replay cannot silently accept a
// different policy, effective day, actor, or season.

import { requireActiveMembership } from './authorization.js';
import { normalizeEconomyConfig } from './initialization.js';
import { getMoneyScale } from './money-scale.js';
import { orbInputToStorage } from '../domain/money-conversion.js';

// normalizeEconomyConfig intentionally returns the established economic
// configuration shape. These unitless monetary observations are retained as
// well so a policy can carry the transparent price/activity/demand inputs used
// by the monetary service. They are not money amounts and therefore must not
// be passed through Orb conversion.
export const MONETARY_OBSERVATION_KEYS = [
  'priceIndex',
  'baselinePriceIndex',
  'priceIndexBps',
  'currentPriceIndexBps',
  'priceIndexCurrentBps',
  'baselinePriceIndexBps',
  'previousPriceIndexBps',
  'basePriceIndexBps',
  'priceIndexBaselineBps',
  'dayZeroPriceIndexBps',
  'priceIndexDay',
  'baselinePriceIndexDay',
  'priceIndexBaselineDay',
  'priceIndexSource',
  'activity',
  'demand',
  'activityGrowthBps',
  'demandGrowthBps',
  'activityIndex',
  'demandIndex',
  'baselineActivity',
  'baselineDemand',
  'activityIndexBps',
  'baselineActivityIndexBps',
  'demandIndexBps',
  'baselineDemandIndexBps',
  'monetaryObservations'
];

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

function canonicalize(value) {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value).sort()) result[key] = canonicalize(value[key]);
    return result;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function idempotencyConflict() {
  const error = new Error('idempotency_conflict');
  error.status = 409;
  error.code = 'idempotency_conflict';
  return error;
}

function scopedKey(seasonId, actorId, key) {
  return ['economy-policy', seasonId, actorId, key]
    .map((part) => encodeURIComponent(String(part)))
    .join(':');
}

function observationConfig(input) {
  const result = {};
  if (!input || typeof input !== 'object') return result;
  for (const key of MONETARY_OBSERVATION_KEYS) {
    if (input[key] !== undefined) result[key] = input[key];
  }
  return result;
}

function requestPayload({ seasonId, actorId, config, effectiveFromDay }) {
  return {
    operation: 'economic_policy_created',
    seasonId,
    actorId,
    config,
    effectiveFromDay
  };
}

function parseAuditDetail(audit) {
  try {
    const detail = JSON.parse(audit?.detail_json ?? '{}');
    if (!detail || typeof detail !== 'object' || Array.isArray(detail)) throw new Error('invalid');
    return detail;
  } catch {
    throw idempotencyConflict();
  }
}

function parseStoredConfig(row) {
  try {
    return JSON.parse(row?.config_json ?? '{}');
  } catch {
    throw idempotencyConflict();
  }
}

async function policyForAudit(db, audit, expected) {
  if (!audit || audit.action !== 'economic_policy_created' ||
      audit.season_id !== expected.seasonId || audit.actor_id !== expected.actorId) {
    throw idempotencyConflict();
  }
  const detail = parseAuditDetail(audit);
  if (!detail.policyVersionId) throw idempotencyConflict();
  const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [detail.policyVersionId]);
  if (!policy || policy.season_id !== expected.seasonId) throw idempotencyConflict();

  // New rows carry the complete canonical payload. For a legacy audit row,
  // reconstruct the same payload from the immutable policy and audit identity;
  // if any part is absent or different, fail closed rather than calling a
  // changed request a duplicate.
  const storedPayload = detail.payload ?? requestPayload({
    seasonId: audit.season_id,
    actorId: audit.actor_id,
    config: parseStoredConfig(policy),
    effectiveFromDay: policy.effective_from_day
  });
  if (canonicalJson(storedPayload) !== canonicalJson(expected.payload)) {
    throw idempotencyConflict();
  }
  if (detail.scopedIdempotencyKey && detail.scopedIdempotencyKey !== expected.scopedKey) {
    throw idempotencyConflict();
  }
  if (detail.idempotencyKey !== undefined && detail.idempotencyKey !== expected.rawKey) {
    throw idempotencyConflict();
  }
  return policy;
}

async function existingPolicy(db, { auditId, legacyAuditId, expected }) {
  const audit = await db.get('SELECT * FROM steward_actions WHERE id = ?', [auditId]);
  if (audit) return policyForAudit(db, audit, expected);

  // A pre-scoping row is only a duplicate when its identity and complete
  // payload prove the same request. A raw-key collision with another season
  // or actor is never silently accepted.
  if (legacyAuditId !== auditId) {
    const legacy = await db.get('SELECT * FROM steward_actions WHERE id = ?', [legacyAuditId]);
    if (legacy) return policyForAudit(db, legacy, expected);
  }
  return null;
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
  const actorId = membership.member_id ?? actor?.id ?? 'system';
  const moneyScale = await getMoneyScale(db, seasonId);
  if (!['orbs', 'storage'].includes(inputMoneyScale)) {
    throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  }
  // Policy input is an external Orbs configuration. Convert it once here;
  // normalizeEconomyConfig then handles storage-unit explicit paths and
  // storage-unit conversion of any defaulted path values.
  const storageInput = inputMoneyScale === 'storage' ? inputConfig : orbInputToStorage(inputConfig, moneyScale);
  const config = {
    ...normalizeEconomyConfig(storageInput, { defaultScale: moneyScale, inputMoneyScale: 'storage' }),
    ...observationConfig(inputConfig)
  };
  const expected = {
    seasonId,
    actorId,
    rawKey: idempotencyKey,
    scopedKey: scopedKey(seasonId, actorId, idempotencyKey),
    payload: requestPayload({ seasonId, actorId, config, effectiveFromDay })
  };
  const auditId = `steward:policy:${expected.scopedKey}`;
  const legacyAuditId = `steward:policy:${idempotencyKey}`;
  const existing = await existingPolicy(db, { auditId, legacyAuditId, expected });
  if (existing) return { status: 'duplicate', policy: existing };

  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  if (!clock) throw new Error('simulation_clock_not_initialized');
  if (effectiveFromDay <= clock.last_completed_day) {
    throw new RangeError('effectiveFromDay must be after the last completed day');
  }
  const latest = await db.get(
    'SELECT version FROM policy_versions WHERE season_id = ? ORDER BY version DESC LIMIT 1',
    [seasonId]
  );
  const version = (latest?.version ?? 0) + 1;
  const id = `policy:${seasonId}:${version}`;
  const configJson = JSON.stringify(config);
  const detail = {
    policyVersionId: id,
    version,
    effectiveFromDay,
    idempotencyKey,
    scopedIdempotencyKey: expected.scopedKey,
    payload: expected.payload
  };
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
        params: [auditId, seasonId, actorId, JSON.stringify(detail), occurredAt]
      }
    ]);
  } catch (error) {
    // A concurrent request may have won the version or audit insert. Only the
    // complete payload comparison above can turn that collision into a
    // duplicate; otherwise it is a conflict, never a false replay.
    const concurrent = await db.get('SELECT * FROM steward_actions WHERE id = ?', [auditId]);
    if (concurrent) return { status: 'duplicate', policy: await policyForAudit(db, concurrent, expected) };
    if (/UNIQUE constraint failed: (policy_versions|steward_actions)\./.test(error?.message ?? '')) {
      throw new Error('policy_version_conflict');
    }
    throw error;
  }
  const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [id]);
  if (!policy) throw new Error('policy_creation_incomplete');
  return { status: 'posted', policy };
}
