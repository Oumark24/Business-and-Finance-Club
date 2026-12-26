// Transparent monetary-authority projections and safeguarded automatic policy.
// Public reads expose rates and recorded supply events. Mutations are limited
// to leadership routes or the trusted scheduler's internal calls.
//
// Orb supply growth is a money-supply measurement, not an inflation rate.
// Automatic rate changes use a price-index observation (or an explicitly
// supplied inflation measurement); activity and demand have their own inputs.
// A day's supply and rate changes are resumable through an append-only action
// request, so a retry cannot skip the second half of a partially completed
// action or silently accept a different payload.

import { createEconomyPolicy, MONETARY_OBSERVATION_KEYS } from './policy.js';
import { getSupplyProjection, postOrbSupplyAdjustment } from './supply.js';

const SYSTEM_ACTOR_ID = 'system';
const OBSERVATION_ACTIONS = ['monetary_policy_observation', 'price_index_observation'];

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

function parsePolicy(row) {
  try {
    const config = row?.config && typeof row.config === 'object'
      ? row.config
      : JSON.parse(row?.config_json ?? '{}');
    return { ...row, config };
  } catch {
    throw new Error('invalid_policy_configuration');
  }
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null);
}

function compact(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined && entry !== null) result[key] = entry;
  }
  return result;
}

function conflictError(message = 'idempotency_conflict') {
  const error = new Error(message);
  error.status = 409;
  error.code = message;
  return error;
}

function isConflict(error) {
  return /idempotency_conflict|policy_version_conflict|payload_conflict|metadata_conflict/.test(error?.message ?? '');
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function currentPolicy(db, seasonId, day = null) {
  let asOfDay = day;
  if (asOfDay === null || asOfDay === undefined) {
    const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
    asOfDay = clock?.last_completed_day ?? 0;
  }
  if (!Number.isSafeInteger(asOfDay) || asOfDay < 0) throw new RangeError('invalid policy day');
  const row = await db.get(
    `SELECT * FROM policy_versions
      WHERE season_id = ? AND effective_from_day <= ?
      ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
    [seasonId, asOfDay]
  );
  if (!row) throw new Error('no_active_policy');
  return parsePolicy(row);
}

function policyView(policy) {
  return {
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
    supplyStepBps: policy.config.supplyStepBps ?? 100,
    priceIndex: firstDefined(
      policy.config.priceIndex,
      policy.config.priceIndexBps,
      policy.config.currentPriceIndexBps,
      policy.config.priceIndexCurrentBps
    ) ?? null,
    baselinePriceIndex: firstDefined(
      policy.config.baselinePriceIndex,
      policy.config.baselinePriceIndexBps,
      policy.config.previousPriceIndexBps,
      policy.config.basePriceIndexBps,
      policy.config.priceIndexBaselineBps,
      policy.config.dayZeroPriceIndexBps
    ) ?? null
  };
}

function growthBps(current, previous) {
  if (!Number.isSafeInteger(current) || !Number.isSafeInteger(previous) || previous <= 0) return null;
  const result = (BigInt(current) - BigInt(previous)) * 10000n / BigInt(previous);
  const numeric = Number(result);
  return Number.isSafeInteger(numeric) ? numeric : null;
}

function indexGrowthBps(current, previous) {
  if (typeof current !== 'number' || typeof previous !== 'number' ||
      !Number.isFinite(current) || !Number.isFinite(previous) || current < 0 || previous <= 0) {
    return null;
  }
  const result = Math.round((current - previous) * 10000 / previous);
  return Number.isSafeInteger(result) ? result : null;
}

// Index levels are expressed in basis points (10000 = the base level). Both
// levels and their days remain visible in projections; no supply quantity is
// ever substituted for a price level.
function indexObservation(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number' || typeof input === 'bigint') {
    const value = Number(input);
    return Number.isSafeInteger(value) ? { valueBps: value, day: null } : null;
  }
  if (typeof input !== 'object' || Array.isArray(input)) return null;
  const value = firstDefined(
    input.valueBps,
    input.indexBps,
    input.priceIndexBps,
    input.currentBps,
    input.currentIndexBps,
    input.current,
    input.value
  );
  const baselineValue = firstDefined(
    input.baselineValueBps,
    input.baselineBps,
    input.previousBps,
    input.previousIndexBps,
    input.previous,
    input.baselineValue,
    input.baseBps
  );
  const parsedValue = finiteNumber(value) ?? (typeof value === 'bigint' ? Number(value) : null);
  const parsedBaseline = finiteNumber(baselineValue) ?? (typeof baselineValue === 'bigint' ? Number(baselineValue) : null);
  if (parsedValue === null && parsedBaseline === null) return null;
  return {
    valueBps: parsedValue !== null && Number.isFinite(parsedValue) ? parsedValue : null,
    baselineValueBps: parsedBaseline !== null && Number.isFinite(parsedBaseline) ? parsedBaseline : null,
    day: Number.isSafeInteger(input.day) ? input.day : null,
    baselineDay: Number.isSafeInteger(firstDefined(input.baselineDay, input.previousDay, input.baseDay))
      ? firstDefined(input.baselineDay, input.previousDay, input.baseDay)
      : null
  };
}

function growthObservation(input) {
  if (input === null || input === undefined) {
    return { growthBps: null, source: 'unavailable' };
  }
  if (typeof input === 'number' || typeof input === 'bigint') {
    const value = Number(input);
    return Number.isFinite(value)
      ? { growthBps: value, source: 'provided' }
      : { growthBps: null, source: 'invalid' };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { growthBps: null, source: 'invalid' };
  }
  const direct = firstDefined(input.growthBps, input.changeBps, input.growth, input.change);
  if (direct !== undefined && direct !== null) {
    const value = Number(direct);
    return Number.isFinite(value)
      ? { growthBps: value, source: 'provided' }
      : { growthBps: null, source: 'invalid' };
  }
  const current = indexObservation(input);
  const baselineValue = current?.baselineValueBps ?? firstDefined(input.baselineValueBps, input.previousValueBps);
  const currentValue = current?.valueBps;
  const calculated = indexGrowthBps(currentValue, baselineValue);
  return {
    growthBps: calculated,
    value: currentValue,
    baselineValue,
    source: calculated === null ? 'baseline_unavailable' : 'index'
  };
}

function rawInputs(config, args) {
  const metrics = args.metrics && typeof args.metrics === 'object' ? args.metrics : {};
  const nested = config.monetaryObservations && typeof config.monetaryObservations === 'object'
    ? config.monetaryObservations
    : {};
  const result = {
    priceIndex: firstDefined(
      args.priceIndex,
      args.priceIndexBps,
      args.currentPriceIndex,
      args.currentPriceIndexBps,
      args.priceIndexCurrentBps,
      metrics.priceIndex,
      metrics.priceIndexBps,
      metrics.currentPriceIndex,
      metrics.currentPriceIndexBps,
      nested.priceIndex,
      nested.priceIndexBps,
      config.currentPriceIndexBps,
      config.priceIndex,
      config.priceIndexBps
    ),
    baselinePriceIndex: firstDefined(
      args.baselinePriceIndex,
      args.baselinePriceIndexBps,
      args.previousPriceIndex,
      args.previousPriceIndexBps,
      args.priceIndexBaselineBps,
      args.dayZeroPriceIndexBps,
      args.basePriceIndexBps,
      metrics.baselinePriceIndex,
      metrics.baselinePriceIndexBps,
      metrics.previousPriceIndex,
      metrics.previousPriceIndexBps,
      nested.baselinePriceIndex,
      nested.baselinePriceIndexBps,
      config.baselinePriceIndex,
      config.baselinePriceIndexBps,
      config.previousPriceIndexBps,
      config.priceIndexBaselineBps,
      config.dayZeroPriceIndexBps,
      config.basePriceIndexBps
    ),
    inflationBps: firstDefined(
      args.inflationBps,
      metrics.inflationBps,
      metrics.priceInflationBps,
      nested.inflationBps
    ),
    activity: firstDefined(
      args.activity,
      args.activityGrowthBps,
      args.activityIndex,
      args.activityIndexBps,
      metrics.activity,
      metrics.activityGrowthBps,
      nested.activity,
      nested.activityGrowthBps,
      config.activity,
      config.activityGrowthBps,
      config.activityIndexBps
    ),
    activityBaseline: firstDefined(
      args.baselineActivity,
      args.baselineActivityIndexBps,
      metrics.baselineActivity,
      metrics.baselineActivityIndexBps,
      nested.baselineActivity,
      nested.baselineActivityIndexBps,
      config.baselineActivity,
      config.baselineActivityIndexBps
    ),
    demand: firstDefined(
      args.demand,
      args.demandGrowthBps,
      args.demandIndex,
      args.demandIndexBps,
      metrics.demand,
      metrics.demandGrowthBps,
      nested.demand,
      nested.demandGrowthBps,
      config.demand,
      config.demandGrowthBps,
      config.demandIndexBps
    ),
    demandBaseline: firstDefined(
      args.baselineDemand,
      args.baselineDemandIndexBps,
      metrics.baselineDemand,
      metrics.baselineDemandIndexBps,
      nested.baselineDemand,
      nested.baselineDemandIndexBps,
      config.baselineDemand,
      config.baselineDemandIndexBps
    ),
    priceIndexDay: firstDefined(args.priceIndexDay, metrics.priceIndexDay, nested.priceIndexDay, config.priceIndexDay),
    baselinePriceIndexDay: firstDefined(
      args.baselinePriceIndexDay,
      args.priceIndexBaselineDay,
      metrics.baselinePriceIndexDay,
      nested.baselinePriceIndexDay,
      config.baselinePriceIndexDay,
      config.priceIndexBaselineDay
    )
  };
  return compact(result);
}

function mergeInputs(base, extra) {
  const result = { ...base };
  for (const key of [
    'priceIndex', 'baselinePriceIndex', 'inflationBps', 'activity', 'activityBaseline',
    'demand', 'demandBaseline', 'priceIndexDay', 'baselinePriceIndexDay'
  ]) {
    if (result[key] === undefined && extra[key] !== undefined) result[key] = extra[key];
  }
  return compact(result);
}

// Observations can be recorded by a trusted economic-data adapter as
// append-only steward audit rows. This keeps the index source transparent and
// avoids adding a mutable price column to immutable policy or ledger rows.
// The accepted row shape is { day, priceIndexBps, activityGrowthBps?,
// demandGrowthBps? }; a current row may also carry baselinePriceIndexBps.
async function recordedInputs(db, seasonId, day, interval) {
  if (!await hasTable(db, 'steward_actions')) return {};
  const rows = await db.all(
    `SELECT action, detail_json, created_at FROM steward_actions
      WHERE season_id = ? AND action IN (?, ?)
      ORDER BY created_at, id`,
    [seasonId, ...OBSERVATION_ACTIONS]
  );
  let result = {};
  for (const row of rows) {
    let detail;
    try {
      detail = JSON.parse(row.detail_json ?? '{}');
    } catch {
      continue;
    }
    if (!detail || typeof detail !== 'object') continue;
    const observationDay = firstDefined(detail.day, detail.simulationDay);
    const isCurrent = observationDay === day;
    const isBaseline = observationDay === day - interval;
    const currentPrice = firstDefined(detail.priceIndex, detail.priceIndexBps, detail.indexBps, detail.valueBps);
    const baselinePrice = firstDefined(
      detail.baselinePriceIndex,
      detail.baselinePriceIndexBps,
      detail.previousPriceIndexBps,
      detail.dayZeroPriceIndexBps
    );
    if (isCurrent && currentPrice !== undefined && result.priceIndex === undefined) {
      result.priceIndex = currentPrice;
      if (Number.isSafeInteger(observationDay)) result.priceIndexDay = observationDay;
    }
    if (isBaseline && currentPrice !== undefined && result.baselinePriceIndex === undefined) {
      result.baselinePriceIndex = currentPrice;
      if (Number.isSafeInteger(observationDay)) result.baselinePriceIndexDay = observationDay;
    }
    if (baselinePrice !== undefined && result.baselinePriceIndex === undefined) {
      result.baselinePriceIndex = baselinePrice;
      const baselineDay = firstDefined(detail.baselineDay, detail.previousDay);
      if (Number.isSafeInteger(baselineDay)) result.baselinePriceIndexDay = baselineDay;
      if (isCurrent && result.priceIndex === undefined && currentPrice !== undefined) {
        result.priceIndex = currentPrice;
        if (Number.isSafeInteger(observationDay)) result.priceIndexDay = observationDay;
      }
    }
    const activity = firstDefined(detail.activity, detail.activityGrowthBps);
    const demand = firstDefined(detail.demand, detail.demandGrowthBps);
    if (isCurrent && activity !== undefined && result.activity === undefined) result.activity = activity;
    if (isCurrent && demand !== undefined && result.demand === undefined) result.demand = demand;
  }
  return compact(result);
}

async function loadInputs(db, seasonId, day, interval, policy, args) {
  const explicit = rawInputs(policy.config, args);
  const recorded = await recordedInputs(db, seasonId, day, interval);
  return mergeInputs(explicit, recorded);
}

function growthInput(input, baseline) {
  if (baseline === undefined || baseline === null) return input;
  if (typeof input === 'number' || typeof input === 'bigint') {
    return { valueBps: Number(input), baselineValueBps: Number(baseline) };
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return {
      ...input,
      baselineValueBps: firstDefined(input.baselineValueBps, input.previousValueBps, baseline)
    };
  }
  return input;
}

function normalizeMeasurements(inputs) {
  const price = indexObservation(inputs.priceIndex);
  const baseline = indexObservation(inputs.baselinePriceIndex);
  if (price && Number.isSafeInteger(inputs.priceIndexDay)) price.day = inputs.priceIndexDay;
  if (baseline && Number.isSafeInteger(inputs.baselinePriceIndexDay)) baseline.day = inputs.baselinePriceIndexDay;
  const embeddedBaseline = price?.baselineValueBps !== undefined && price?.baselineValueBps !== null
    ? { valueBps: price.baselineValueBps, day: firstDefined(inputs.baselinePriceIndexDay, price.baselineDay) }
    : null;
  const baselineLevel = baseline ?? embeddedBaseline;
  let inflationBps = finiteNumber(inputs.inflationBps);
  if (inflationBps === null && price && baselineLevel) {
    inflationBps = indexGrowthBps(price.valueBps, baselineLevel.valueBps);
  }
  if (inflationBps === null && inputs.priceIndex && typeof inputs.priceIndex === 'object') {
    inflationBps = finiteNumber(firstDefined(inputs.priceIndex.inflationBps, inputs.priceIndex.priceInflationBps));
  }
  return {
    inputs,
    inflationBps,
    priceIndex: {
      valueBps: price?.valueBps ?? null,
      baselineValueBps: baselineLevel?.valueBps ?? null,
      day: price?.day ?? null,
      baselineDay: baselineLevel?.day ?? price?.baselineDay ?? null,
      source: inflationBps === null ? 'unavailable' : (inputs.inflationBps !== undefined ? 'provided_inflation' : 'price_index')
    },
    activity: growthObservation(growthInput(inputs.activity, inputs.activityBaseline)),
    demand: growthObservation(growthInput(inputs.demand, inputs.demandBaseline))
  };
}

async function supplyBaseline(db, seasonId, day) {
  if (day === 0) {
    const season = await db.get('SELECT opening_supply FROM seasons WHERE id = ?', [seasonId]);
    if (!season) return null;
    const openingEvent = await db.get(
      `SELECT event_type, amount, status FROM engine_events
        WHERE season_id = ? AND day = 0 AND rule = 'opening-issuance' LIMIT 1`,
      [seasonId]
    );
    if (openingEvent && (openingEvent.event_type !== 'issuance' || openingEvent.status !== 'posted' ||
        openingEvent.amount !== season.opening_supply)) {
      return { day: 0, error: 'baseline_conflict' };
    }
    return { day: 0, outstandingOrbs: season.opening_supply, source: 'opening_supply' };
  }
  const snapshot = await db.get(
    'SELECT outstanding_orbs FROM engine_snapshots WHERE season_id = ? AND day = ?',
    [seasonId, day]
  );
  return snapshot
    ? { day, outstandingOrbs: snapshot.outstanding_orbs, source: 'snapshot' }
    : null;
}

async function measurementsForRun({ db, seasonId, day, interval, policy, inputs }) {
  const measurements = normalizeMeasurements(inputs);
  const baseline = await supplyBaseline(db, seasonId, day - interval);
  if (!baseline) return { ...measurements, baseline: null, supply: null, supplyGrowthBps: null };
  if (baseline.error) return { ...measurements, baseline, supply: null, supplyGrowthBps: null };
  const supply = await getSupplyProjection(db, seasonId);
  return {
    ...measurements,
    baseline,
    supply,
    supplyGrowthBps: growthBps(supply.outstandingOrbs, baseline.outstandingOrbs)
  };
}

function metricFields(measurements) {
  const supplyGrowthBps = measurements?.supplyGrowthBps ?? null;
  return {
    inflationBps: measurements?.inflationBps ?? null,
    priceInflationBps: measurements?.inflationBps ?? null,
    supplyGrowthBps,
    moneySupplyGrowthBps: supplyGrowthBps,
    priceIndexBps: measurements?.priceIndex?.valueBps ?? null,
    baselinePriceIndexBps: measurements?.priceIndex?.baselineValueBps ?? null,
    // Deprecated alias retained for callers of the original service. Its
    // meaning is explicitly money-supply growth, never price inflation.
    growthBps: supplyGrowthBps,
    growthBasis: 'money_supply',
    priceIndex: measurements?.priceIndex ?? null,
    activity: measurements?.activity ?? { growthBps: null, source: 'unavailable' },
    demand: measurements?.demand ?? { growthBps: null, source: 'unavailable' },
    activityGrowthBps: measurements?.activity?.growthBps ?? null,
    demandGrowthBps: measurements?.demand?.growthBps ?? null
  };
}

function decisionFor(config, measurements) {
  const inflationThreshold = config.inflationThresholdBps ?? 500;
  const slowdownThreshold = config.slowdownThresholdBps ?? -500;
  const highInflation = measurements.inflationBps !== null && measurements.inflationBps > inflationThreshold;
  const priceSlowing = measurements.inflationBps !== null && measurements.inflationBps < slowdownThreshold;
  const demandGrowth = measurements.demand.growthBps;
  const activityGrowth = measurements.activity.growthBps;
  const demandSlowing = demandGrowth !== null && demandGrowth < slowdownThreshold;
  const activitySlowing = activityGrowth !== null && activityGrowth < slowdownThreshold;
  if (highInflation) return { direction: 'inflation', basis: 'price_inflation' };
  if (priceSlowing) return { direction: 'slowdown', basis: 'price_inflation' };
  if (demandSlowing) return { direction: 'slowdown', basis: 'demand' };
  if (activitySlowing) return { direction: 'slowdown', basis: 'activity' };
  return { direction: null, basis: null };
}

function actionKey(seasonId, day) {
  return ['monetary-policy', seasonId, SYSTEM_ACTOR_ID, day]
    .map((part) => encodeURIComponent(String(part)))
    .join(':');
}

function requestAuditId(key) {
  return `steward:monetary-policy:${key}`;
}

function makeAction({ seasonId, day, policy, baseline, measurements, decision }) {
  const config = policy.config;
  const currentRate = config.loanAprBps ?? 500;
  const minimum = config.minLoanAprBps ?? 0;
  const maximum = config.maxLoanAprBps ?? 2500;
  const step = config.rateStepBps ?? 100;
  const supplyStep = config.supplyStepBps ?? 100;
  if (![currentRate, minimum, maximum, step, supplyStep].every(Number.isSafeInteger)) return null;
  if (minimum < 0 || maximum > 10000 || minimum > maximum || currentRate < minimum ||
      currentRate > maximum || step <= 0 || supplyStep < 0) return null;
  const nextRate = decision.direction === 'inflation'
    ? Math.min(maximum, currentRate + step)
    : Math.max(minimum, currentRate - step);
  const supplyBase = baseline.outstandingOrbs > 0 ? baseline.outstandingOrbs : measurements.supply.outstandingOrbs;
  if (!Number.isSafeInteger(supplyBase) || supplyBase < 0 || !Number.isSafeInteger(supplyStep) || supplyStep < 0) return null;
  const amount = Number((BigInt(supplyBase) * BigInt(supplyStep)) / 10000n);
  if (!Number.isSafeInteger(amount) || amount < 0 || nextRate === currentRate) return null;
  const type = decision.direction === 'inflation' ? 'destruction' : 'issuance';
  const key = actionKey(seasonId, day);
  const rateConfig = { ...config, loanAprBps: nextRate };
  // Observations are point-in-time evidence, not permanent policy settings.
  // Carrying them into the next immutable version would replay the same
  // inflation reading on every subsequent interval.
  for (const observationKey of MONETARY_OBSERVATION_KEYS) delete rateConfig[observationKey];
  const payload = {
    operation: 'monetary_policy_action',
    seasonId,
    actorId: SYSTEM_ACTOR_ID,
    day,
    decision: { direction: decision.direction, basis: decision.basis },
    policyVersionId: policy.id,
    policyConfig: config,
    baseline: { day: baseline.day, outstandingOrbs: baseline.outstandingOrbs },
    supply: {
      type,
      amount,
      memo: decision.direction === 'inflation'
        ? 'Automatic monetary policy: high price inflation'
        : `Automatic monetary policy: slowing ${decision.basis}`,
      idempotencyKey: `${key}:supply`
    },
    rate: {
      fromAprBps: currentRate,
      toAprBps: nextRate,
      effectiveFromDay: day + 1,
      config: rateConfig,
      idempotencyKey: `${key}:rate`
    },
    measurements: {
      inflationBps: measurements.inflationBps,
      supplyGrowthBps: measurements.supplyGrowthBps,
      priceIndex: measurements.priceIndex,
      activity: measurements.activity,
      demand: measurements.demand
    },
    inputs: measurements.inputs
  };
  return { key, payload };
}

async function getActionRequest(db, { key, seasonId, policy, inputs }) {
  const row = await db.get('SELECT * FROM steward_actions WHERE id = ?', [requestAuditId(key)]);
  if (!row) return null;
  if (row.season_id !== seasonId || row.actor_id !== SYSTEM_ACTOR_ID || row.action !== 'monetary_policy_action_requested') {
    throw conflictError();
  }
  let detail;
  try {
    detail = JSON.parse(row.detail_json ?? '{}');
  } catch {
    throw conflictError();
  }
  if (!detail.payload || typeof detail.payload !== 'object') throw conflictError();
  const payload = detail.payload;
  if (payload.operation !== 'monetary_policy_action' || payload.seasonId !== seasonId ||
      payload.actorId !== SYSTEM_ACTOR_ID || payload.policyVersionId !== policy.id ||
      canonicalJson(payload.policyConfig) !== canonicalJson(policy.config)) {
    throw conflictError();
  }
  const inputSignature = canonicalJson(compact(inputs));
  if (detail.inputSignature !== undefined && detail.inputSignature !== inputSignature) {
    throw conflictError();
  }
  return { row, detail, payload, key };
}

async function insertActionRequest(db, { key, seasonId, policy, inputs, action, occurredAt }) {
  const existing = await getActionRequest(db, { key, seasonId, policy, inputs });
  if (existing) return { request: existing, created: false };
  const detail = {
    payload: JSON.parse(canonicalJson(action.payload)),
    inputSignature: canonicalJson(compact(inputs)),
    occurredAt
  };
  try {
    await db.batch([{
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, ?, ?, 'monetary_policy_action_requested', ?, ?)`,
      params: [requestAuditId(key), seasonId, SYSTEM_ACTOR_ID, JSON.stringify(detail), occurredAt]
    }]);
  } catch (error) {
    const concurrent = await getActionRequest(db, { key, seasonId, policy, inputs });
    if (concurrent) return { request: concurrent, created: false };
    throw error;
  }
  const request = await getActionRequest(db, { key, seasonId, policy, inputs });
  if (!request) throw new Error('monetary_policy_request_incomplete');
  return { request, created: true };
}

function assertExistingSupply(db, payload) {
  return (async () => {
    const event = await db.get('SELECT * FROM engine_events WHERE idempotency_key = ?', [payload.supply.idempotencyKey]);
    if (!event) return;
    if (event.season_id !== payload.seasonId || event.day !== payload.day ||
        event.event_type !== payload.supply.type || event.amount !== payload.supply.amount ||
        event.policy_version_id !== payload.policyVersionId) {
      throw conflictError();
    }
    if (event.journal_entry_id) {
      const entry = await db.get('SELECT id, season_id, idempotency_key FROM journal_entries WHERE id = ?', [event.journal_entry_id]);
      if (!entry || entry.season_id !== payload.seasonId || entry.idempotency_key !== payload.supply.idempotencyKey) {
        throw conflictError();
      }
    }
    const audit = await db.get('SELECT * FROM steward_actions WHERE id = ?', [`steward:supply:${payload.supply.idempotencyKey}`]);
    if (audit && (audit.season_id !== payload.seasonId || audit.actor_id !== payload.actorId)) {
      throw conflictError();
    }
  })();
}

async function resumeAction(db, { request, policy, resumed = false }) {
  const { payload, key, row } = request;
  const occurredAt = row.created_at;
  const supply = await getSupplyProjection(db, payload.seasonId);
  if (!supply.reconciled) throw conflictError('supply_identity_mismatch');
  const base = {
    key,
    type: payload.supply.type,
    amount: payload.supply.amount,
    fromRate: payload.rate.fromAprBps,
    toRate: payload.rate.toAprBps,
    policyDirection: payload.decision?.direction ?? null,
    policyBasis: payload.decision?.basis ?? null,
    ...metricFields(payload.measurements)
  };
  let supplyResult;
  let rateResult;
  try {
    if (payload.supply.amount > 0) {
      await assertExistingSupply(db, payload);
      supplyResult = await postOrbSupplyAdjustment({
        db,
        seasonId: payload.seasonId,
        actor: { id: payload.actorId },
        type: payload.supply.type,
        amount: payload.supply.amount,
        memo: payload.supply.memo,
        idempotencyKey: payload.supply.idempotencyKey,
        occurredAt,
        day: payload.day,
        policyVersionId: payload.policyVersionId,
        inputMoneyScale: 'storage',
        internal: true
      });
    } else {
      // A zero opening supply is a valid baseline, but it cannot create a
      // zero-quantity journal event. The bounded rate change can still proceed.
      supplyResult = { status: 'not_required' };
    }
  } catch (error) {
    if (isConflict(error)) throw error;
    const message = error?.message ?? 'monetary_policy_failed';
    if (/insufficient_funds/.test(message)) {
      const existing = await db.get('SELECT id FROM engine_events WHERE idempotency_key = ?', [payload.supply.idempotencyKey]);
      if (!existing) {
        return { status: 'skipped', reason: 'action_failed', error: message, failedComponent: 'supply', ...base };
      }
    }
    // Other supply failures may be transient. Propagate them so the claimed
    // day is retried rather than completing with an unfinished policy action.
    if (error && typeof error === 'object') error.failedComponent = 'supply';
    throw error;
  }
  try {
    rateResult = await createEconomyPolicy({
      db,
      seasonId: payload.seasonId,
      actor: { id: payload.actorId },
      config: payload.rate.config,
      effectiveFromDay: payload.rate.effectiveFromDay,
      occurredAt,
      idempotencyKey: payload.rate.idempotencyKey,
      inputMoneyScale: 'storage',
      internal: true
    });
  } catch (error) {
    // Supply is already immutable at this point. Returning a skipped result
    // would let the scheduler advance the day and strand the rate change, so
    // propagate the failure and let the claimed day retry/resume.
    if (error && typeof error === 'object') error.failedComponent = 'rate';
    throw error;
  }
  const wrote = supplyResult.status === 'posted' || rateResult.status === 'posted';
  return {
    status: wrote ? 'posted' : 'duplicate',
    ...base,
    supplyStatus: supplyResult.status,
    rateStatus: rateResult.status,
    resumed
  };
}

export async function getMonetaryPolicyStatus({ db, seasonId, day = null, ...args }) {
  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  const currentDay = clock?.last_completed_day ?? 0;
  const asOfDay = day === null || day === undefined ? currentDay : Math.min(day, currentDay);
  const policy = await currentPolicy(db, seasonId, asOfDay);
  const interval = policy.config.monetaryPolicyIntervalDays ?? 30;
  const inputs = await loadInputs(db, seasonId, asOfDay, interval, policy, args);
  const measurements = normalizeMeasurements(inputs);
  const baseline = await supplyBaseline(db, seasonId, asOfDay - interval);
  const supply = await getSupplyProjection(db, seasonId);
  const supplyGrowthBps = baseline && !baseline.error
    ? growthBps(supply.outstandingOrbs, baseline.outstandingOrbs)
    : null;
  const events = await db.all(
    `SELECT id, day, rule, event_type, amount, status, journal_entry_id, policy_version_id, created_at
       FROM engine_events WHERE season_id = ? AND event_type IN ('issuance', 'destruction')
      ORDER BY created_at DESC, id DESC LIMIT 20`,
    [seasonId]
  );
  const measured = { ...measurements, baseline, supply, supplyGrowthBps };
  return {
    seasonId,
    asOfDay,
    policy: policyView(policy),
    supply,
    events,
    metrics: metricFields(measured),
    ...metricFields(measured)
  };
}

export async function runMonetaryPolicyDay(args) {
  const { db, seasonId, day, occurredAt, policy: suppliedPolicy = null } = args;
  if (!Number.isSafeInteger(day) || day <= 0) return { status: 'skipped', reason: 'interval' };
  let policy;
  if (suppliedPolicy) {
    policy = parsePolicy(suppliedPolicy);
  } else {
    const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
    const currentDay = clock?.last_completed_day ?? 0;
    if (day > currentDay + 1) return { status: 'skipped', reason: 'future_day' };
    policy = await currentPolicy(db, seasonId, Math.min(day, currentDay + 1));
  }
  if (policy.season_id && policy.season_id !== seasonId) throw conflictError('policy_season_conflict');
  if (Number.isSafeInteger(policy.effective_from_day) && policy.effective_from_day > day) {
    return { status: 'skipped', reason: 'policy_not_effective' };
  }
  const config = policy.config;
  const interval = config.monetaryPolicyIntervalDays ?? 30;
  if (!Number.isSafeInteger(day) || day <= 0 || !Number.isSafeInteger(interval) || interval <= 0 || day % interval !== 0) {
    return { status: 'skipped', reason: 'interval' };
  }
  const key = actionKey(seasonId, day);
  const inputs = await loadInputs(db, seasonId, day, interval, policy, args);
  const existing = await getActionRequest(db, { key, seasonId, policy, inputs });
  if (existing) return resumeAction(db, { request: existing, policy, resumed: true });

  const measurements = await measurementsForRun({ db, seasonId, day, interval, policy, inputs });
  if (!measurements.baseline) {
    return { status: 'skipped', reason: 'baseline_unavailable', ...metricFields(measurements) };
  }
  if (measurements.baseline.error) {
    return { status: 'skipped', reason: measurements.baseline.error, ...metricFields(measurements) };
  }
  if (!measurements.supply.reconciled) {
    return { status: 'skipped', reason: 'supply_not_reconciled', ...metricFields(measurements) };
  }
  const decision = decisionFor(config, measurements);
  if (!decision.direction) {
    const reason = measurements.inflationBps === null && measurements.activity.growthBps === null && measurements.demand.growthBps === null
      ? 'price_index_unavailable'
      : 'within_thresholds';
    return { status: 'skipped', reason, ...metricFields(measurements) };
  }
  const action = makeAction({ seasonId, day, policy, baseline: measurements.baseline, measurements, decision });
  if (!action) {
    return { status: 'skipped', reason: 'no_safeguarded_action', ...metricFields(measurements) };
  }
  let insertion;
  try {
    insertion = await insertActionRequest(db, { key, seasonId, policy, inputs, action, occurredAt });
  } catch (error) {
    if (isConflict(error)) throw error;
    return {
      status: 'skipped',
      reason: 'action_failed',
      error: error?.message ?? 'monetary_policy_failed',
      ...metricFields(measurements)
    };
  }
  return resumeAction(db, { request: insertion.request, policy, resumed: !insertion.created });
}
