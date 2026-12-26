// Orb supply projection and server-side supply adjustments.
// The journal and balance_cache remain the balance source of truth; engine
// events provide the audited issuance/destruction side of the supply identity.

import { stewardDetailToOrbs } from '../domain/evidence-money.js';
import { orbAmountToStorage } from '../domain/money-conversion.js';
import { requireActiveMembership } from './authorization.js';
import { postJournalEntry } from './ledger-service.js';
import { getMoneyScale } from './money-scale.js';

const OPENING_RULE = 'opening-issuance';

function requiredString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function getCityAccounts(db, seasonId) {
  const rows = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const treasuryCash = rows.find((row) => row.owner_type === 'city' && row.code === 'treasury-cash');
  const orbControl = rows.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  if (!treasuryCash || !orbControl) {
    throw new Error(`Season ${seasonId} is missing treasury-cash or orb-control accounts`);
  }
  return { treasuryCash, orbControl };
}

export async function getSupplyProjection(db, seasonId) {
  const season = await db.get('SELECT id, opening_supply FROM seasons WHERE id = ?', [seasonId]);
  const accounts = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const orbControl = accounts.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  const control = orbControl
    ? await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [orbControl.id])
    : null;
  const outstanding = control ? control.credit_total - control.debit_total : 0;
  let issued = 0;
  let destroyed = 0;
  let openingIssuance = 0;
  if (await hasTable(db, 'engine_events')) {
    const events = await db.all(
      `SELECT event_type, rule, COALESCE(SUM(amount), 0) AS amount
         FROM engine_events
        WHERE season_id = ? AND status = 'posted'
        GROUP BY event_type, rule`,
      [seasonId]
    );
    for (const event of events) {
      if (event.event_type === 'destruction') destroyed += event.amount;
      if (event.event_type === 'issuance') {
        if (event.rule === OPENING_RULE) openingIssuance += event.amount;
        else issued += event.amount;
      }
    }
  }
  const opening = season?.opening_supply ?? 0;
  const expectedOutstanding = opening + issued - destroyed;
  return {
    opening,
    issued,
    destroyed,
    openingIssuance,
    outstandingOrbs: outstanding,
    expectedOutstanding,
    reconciled: outstanding === expectedOutstanding && (openingIssuance === 0 || openingIssuance === opening)
  };
}

async function activePolicy(db, seasonId) {
  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  const day = Math.max(1, (clock?.last_completed_day ?? 0) + 1);
  return db.get(
    `SELECT * FROM policy_versions
      WHERE season_id = ? AND effective_from_day <= ?
      ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
    [seasonId, day]
  );
}

// Internal server operation for an audited city issuance or destruction.
// There is deliberately no public route enabled by this assignment: the
// owner’s sensitive-operation approval matrix remains undecided. The service
// still checks the database-backed active membership and role on every call.
export async function postOrbSupplyAdjustment({
  db,
  seasonId,
  actor,
  type,
  amount,
  memo = 'Audited Orb supply adjustment',
  idempotencyKey,
  occurredAt,
  day = 0,
  policyVersionId,
  inputMoneyScale = 'orbs',
  internal = false
}) {
  requiredString(seasonId, 'seasonId');
  requiredString(idempotencyKey, 'idempotencyKey');
  requiredString(occurredAt, 'occurredAt');
  const moneyScale = await getMoneyScale(db, seasonId);
  if (!Number.isSafeInteger(day) || day < 0) throw new RangeError('day must be a nonnegative integer');
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  if (type !== 'issuance' && type !== 'destruction') {
    throw new RangeError('type must be issuance or destruction');
  }
  const membership = internal
    ? { member_id: actor?.id ?? 'system', role: 'steward' }
    : await requireActiveMembership(db, actor, seasonId);
  if (!internal && (!membership || !['steward', 'teacher', 'admin'].includes(membership.role))) {
    const error = new Error('forbidden');
    error.status = 403;
    throw error;
  }

  const { treasuryCash, orbControl } = await getCityAccounts(db, seasonId);
  const policy = policyVersionId
    ? await db.get('SELECT * FROM policy_versions WHERE id = ? AND season_id = ?', [policyVersionId, seasonId])
    : await activePolicy(db, seasonId);
  if (!policy) throw new Error(`No active policy for season ${seasonId}`);
  const presentedDetail = stewardDetailToOrbs(
    { amount: quantity, policyVersionId: policy.id, day },
    moneyScale
  );

  if (type === 'destruction') {
    const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
      treasuryCash.id
    ]);
    const available = cache ? cache.debit_total - cache.credit_total : 0;
    if (available < quantity) {
      const error = new Error('insufficient_funds');
      error.status = 409;
      throw error;
    }
  }

  const entryId = `entry:supply:${idempotencyKey}`;
  const eventId = `event:supply:${idempotencyKey}`;
  const auditId = `steward:supply:${idempotencyKey}`;
  const lines = type === 'issuance'
    ? [
        { accountId: treasuryCash.id, description: memo, debit: quantity, credit: 0 },
        { accountId: orbControl.id, description: memo, debit: 0, credit: quantity }
      ]
    : [
        { accountId: orbControl.id, description: memo, debit: quantity, credit: 0 },
        { accountId: treasuryCash.id, description: memo, debit: 0, credit: quantity }
      ];
  const eventStatement = {
    sql: `INSERT INTO engine_events
            (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
             status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)
          ON CONFLICT(idempotency_key) DO NOTHING`,
    params: [
      eventId,
      seasonId,
      day,
      type === 'issuance' ? 'audited-issuance' : 'audited-destruction',
      'city-treasury',
      idempotencyKey,
      type,
      quantity,
      entryId,
      policy.id,
      lines[0].accountId,
      lines[1].accountId,
      occurredAt
    ]
  };
  const auditStatement = {
    sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`,
    params: [
      auditId,
      seasonId,
      membership.member_id,
      type === 'issuance' ? 'orb_issuance' : 'orb_destruction',
      JSON.stringify(presentedDetail),
      occurredAt
    ]
  };

  const result = await postJournalEntry(
    db,
    {
      id: entryId,
      seasonId,
      policyVersionId: policy.id,
      idempotencyKey,
      memo,
      occurredAt,
      metadata: {
        actorId: membership.member_id,
        operation: type === 'issuance' ? 'orb_issuance' : 'orb_destruction',
        entityType: 'season',
        entityId: seasonId,
        requestIdentity: idempotencyKey,
        policyVersionId: policy.id
      },
      lines
    },
    { additionalStatements: [eventStatement, auditStatement] }
  );

  // A duplicate may repair only missing companion metadata when the existing
  // records prove the same operation. Never attach a loser's day, policy,
  // amount, or actor payload to the winner's journal entry.
  if (result.status === 'duplicate') {
    const existingEvent = await db.get('SELECT * FROM engine_events WHERE idempotency_key = ?', [idempotencyKey]);
    const expectedRule = type === 'issuance' ? 'audited-issuance' : 'audited-destruction';
    if (existingEvent && (
      (existingEvent.journal_entry_id && existingEvent.journal_entry_id !== result.entryId) ||
      existingEvent.day !== day || existingEvent.rule !== expectedRule ||
      existingEvent.event_type !== type || existingEvent.amount !== quantity ||
      existingEvent.policy_version_id !== policy.id ||
      existingEvent.debit_account_id !== lines[0].accountId ||
      existingEvent.credit_account_id !== lines[1].accountId
    )) {
      const error = new Error('idempotency_conflict');
      error.status = 409;
      throw error;
    }
    const expectedDetail = JSON.stringify(presentedDetail);
    const existingAudit = await db.get('SELECT * FROM steward_actions WHERE id = ?', [auditId]);
    if (existingAudit && (existingAudit.action !== (type === 'issuance' ? 'orb_issuance' : 'orb_destruction') || existingAudit.detail_json !== expectedDetail)) {
      const error = new Error('idempotency_conflict');
      error.status = 409;
      throw error;
    }
    await db.batch([
      { ...eventStatement, params: [eventId, seasonId, day, expectedRule, 'city-treasury', idempotencyKey, type, quantity, result.entryId ?? entryId, policy.id, lines[0].accountId, lines[1].accountId, occurredAt] },
      auditStatement
    ]);
  }
  return { status: result.status, entryId: result.entryId ?? entryId, eventId, policyVersionId: policy.id };
}
