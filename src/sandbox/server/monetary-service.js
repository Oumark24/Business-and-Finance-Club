// Transparent monetary-authority projections and safeguarded automatic policy.
// Public reads expose rates and recorded supply events. Mutations are limited
// to leadership routes or the trusted scheduler's internal calls.

import { createEconomyPolicy } from './policy.js';
import { getSupplyProjection, postOrbSupplyAdjustment } from './supply.js';

function parsePolicy(row) {
  try {
    return { ...row, config: JSON.parse(row?.config_json ?? '{}') };
  } catch {
    throw new Error('invalid_policy_configuration');
  }
}

async function currentPolicy(db, seasonId) {
  const row = await db.get(
    'SELECT * FROM policy_versions WHERE season_id = ? ORDER BY effective_from_day DESC, version DESC LIMIT 1',
    [seasonId]
  );
  if (!row) throw new Error('no_active_policy');
  return parsePolicy(row);
}

export async function getMonetaryPolicyStatus({ db, seasonId }) {
  const policy = await currentPolicy(db, seasonId);
  const supply = await getSupplyProjection(db, seasonId);
  const events = await db.all(
    `SELECT id, day, rule, event_type, amount, status, journal_entry_id, policy_version_id, created_at
       FROM engine_events WHERE season_id = ? AND event_type IN ('issuance', 'destruction')
      ORDER BY created_at DESC, id DESC LIMIT 20`,
    [seasonId]
  );
  return {
    seasonId,
    policy: {
      id: policy.id,
      version: policy.version,
      effectiveFromDay: policy.effective_from_day,
      loanAprBps: policy.config.loanAprBps ?? 500,
      minLoanAprBps: policy.config.minLoanAprBps ?? 0,
      maxLoanAprBps: policy.config.maxLoanAprBps ?? 2500,
      monetaryPolicyIntervalDays: policy.config.monetaryPolicyIntervalDays ?? 30,
      inflationThresholdBps: policy.config.inflationThresholdBps ?? 500,
      slowdownThresholdBps: policy.config.slowdownThresholdBps ?? -500,
      rateStepBps: policy.config.rateStepBps ?? 100,
      supplyStepBps: policy.config.supplyStepBps ?? 100
    },
    supply,
    events
  };
}

function growthBps(current, previous) {
  if (previous <= 0) return null;
  return Number((BigInt(current) - BigInt(previous)) * 10000n / BigInt(previous));
}

export async function runMonetaryPolicyDay({ db, seasonId, day, occurredAt, policy: suppliedPolicy = null }) {
  const policy = suppliedPolicy ? parsePolicy(suppliedPolicy) : await currentPolicy(db, seasonId);
  const config = policy.config;
  const interval = config.monetaryPolicyIntervalDays ?? 30;
  if (!Number.isSafeInteger(day) || day <= 0 || day % interval !== 0) return { status: 'skipped', reason: 'interval' };
  const key = `monetary-policy:${seasonId}:${day}`;
  const existingSupply = await db.get('SELECT id FROM engine_events WHERE idempotency_key = ?', [`${key}:supply`]);
  if (existingSupply) return { status: 'duplicate', key };
  const previous = await db.get(
    'SELECT outstanding_orbs FROM engine_snapshots WHERE season_id = ? AND day = ?',
    [seasonId, day - interval]
  );
  if (!previous || previous.outstanding_orbs <= 0) return { status: 'skipped', reason: 'baseline_unavailable' };
  const supply = await getSupplyProjection(db, seasonId);
  if (!supply.reconciled) return { status: 'skipped', reason: 'supply_not_reconciled' };
  const growth = growthBps(supply.outstandingOrbs, previous.outstanding_orbs);
  if (growth === null) return { status: 'skipped', reason: 'baseline_unavailable' };
  const inflationThreshold = config.inflationThresholdBps ?? 500;
  const slowdownThreshold = config.slowdownThresholdBps ?? -500;
  const high = growth > inflationThreshold;
  const slowing = growth < slowdownThreshold;
  if (!high && !slowing) return { status: 'skipped', reason: 'within_thresholds', growthBps: growth };

  const currentRate = config.loanAprBps ?? 500;
  const minimum = config.minLoanAprBps ?? 0;
  const maximum = config.maxLoanAprBps ?? 2500;
  const step = config.rateStepBps ?? 100;
  const nextRate = high
    ? Math.min(maximum, currentRate + step)
    : Math.max(minimum, currentRate - step);
  const supplyStep = config.supplyStepBps ?? 100;
  const amount = Number((BigInt(previous.outstanding_orbs) * BigInt(supplyStep)) / 10000n);
  if (amount <= 0 || nextRate === currentRate) return { status: 'skipped', reason: 'no_safeguarded_action', growthBps: growth };
  const type = high ? 'destruction' : 'issuance';
  try {
    await postOrbSupplyAdjustment({
      db,
      seasonId,
      actor: { id: 'system' },
      type,
      amount,
      memo: `Automatic monetary policy: ${high ? 'high supply growth' : 'slowing economy'}`,
      idempotencyKey: `${key}:supply`,
      occurredAt,
      day,
      policyVersionId: policy.id,
      inputMoneyScale: 'storage',
      internal: true
    });
    if (nextRate !== currentRate) {
      await createEconomyPolicy({
        db,
        seasonId,
        actor: { id: 'system' },
        config: { ...config, loanAprBps: nextRate },
        effectiveFromDay: day + 1,
        occurredAt,
        idempotencyKey: `${key}:rate`,
        inputMoneyScale: 'storage',
        internal: true
      });
    }
    return { status: 'posted', type, amount, growthBps: growth, fromRate: currentRate, toRate: nextRate };
  } catch (error) {
    // A policy action must never prevent the rest of the daily economy from
    // completing. The deterministic keys make a later retry safe.
    return { status: 'skipped', reason: 'action_failed', error: error?.message ?? 'monetary_policy_failed', growthBps: growth };
  }
}
