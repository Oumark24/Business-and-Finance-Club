// Scheduled economy engine. Each simulated day is claimed in D1, processed in
// order through the immutable ledger, and completed with its event records,
// snapshot, and monotonic clock update. Failed claims are retryable; completed
// claims and event idempotency keys make repeated Cron runs safe.

import { createDailyEvents } from '../domain/economic-events.js';
import { LEGACY_DAY_LENGTH_HOURS, dueSimulationDays } from '../domain/economy-clock.js';
import { postJournalEntry } from './ledger-service.js';
import { getSupplyProjection } from './supply.js';
import { ensureAccount } from './accounts.js';
import { runSeasonReconciliation, recordReconciliationError } from './reconciliation-service.js';
import { processBusinessDay } from './business-operations-service.js';
import { processLoanDay } from './loan-service.js';
import { runMonetaryPolicyDay } from './monetary-service.js';
import { processResidentAssignments } from './resident-service.js';
import { syncSeasonNotifications } from './notification-service.js';
import { processSavingsInterestDay } from './savings-service.js';
import { processPersonalMarketDay } from './portfolio-service.js';
import { activeResidentAssignment, hasDetailedResidents } from './economic-subject-service.js';

const DEFAULT_MAX_DAYS_PER_TICK = 30;
const STALE_CLAIM_MS = 15 * 60 * 1000;

export async function getPolicyForDay(db, seasonId, day) {
  return db.get(
    `SELECT * FROM policy_versions
      WHERE season_id = ? AND effective_from_day <= ?
      ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
    [seasonId, day]
  );
}

async function getAccounts(db, seasonId) {
  const rows = await db.all('SELECT * FROM accounts WHERE season_id = ?', [seasonId]);
  const treasuryCash = rows.find((row) => row.owner_type === 'city' && row.code === 'treasury-cash');
  const orbControl = rows.find((row) => row.owner_type === 'city' && row.code === 'orb-control');
  if (!treasuryCash || !orbControl) {
    throw new Error(`Season ${seasonId} is missing treasury-cash or orb-control accounts`);
  }
  return { treasuryCash, orbControl };
}

async function ensureEconomyAccounts(db, seasonId, members, accounts) {
  const cityOwner = `city:${seasonId}:treasury`;
  const cityIncome = await ensureAccount(db, {
    seasonId, ownerType: 'city', ownerId: cityOwner, code: 'income',
    name: 'City Income', category: 'revenue', statementGroup: 'revenue'
  });
  const cityExpense = await ensureAccount(db, {
    seasonId, ownerType: 'city', ownerId: cityOwner, code: 'operating-expenses',
    name: 'City Operating Expenses', category: 'expense', statementGroup: 'operating'
  });
  accounts.incomeAccountId = cityIncome.id;
  accounts.expenseAccountId = cityExpense.id;

  for (const member of members) {
    const base = { seasonId, ownerType: 'member', ownerId: member.id };
    const income = await ensureAccount(db, { ...base, code: 'income', name: 'Member Income', category: 'revenue', statementGroup: 'revenue' });
    const living = await ensureAccount(db, { ...base, code: 'living-expenses', name: 'Living Expenses', category: 'expense', statementGroup: 'operating' });
    const rent = await ensureAccount(db, { ...base, code: 'rent-expenses', name: 'Rent Expenses', category: 'expense', statementGroup: 'operating' });
    const tax = await ensureAccount(db, { ...base, code: 'tax-expenses', name: 'Tax Expenses', category: 'expense', statementGroup: 'tax' });
    member.incomeAccountId = income.id;
    member.livingExpenseAccountId = living.id;
    member.rentExpenseAccountId = rent.id;
    member.taxExpenseAccountId = tax.id;
  }
  return { members, accounts };
}

async function getMembers(db, seasonId) {
  const rows = await db.all(
    `SELECT mem.id, ms.role, mp.path, a.id AS cashAccountId
       FROM memberships ms
       JOIN members mem ON mem.id = ms.member_id
       LEFT JOIN member_paths mp ON mp.season_id = ms.season_id AND mp.member_id = mem.id
       LEFT JOIN accounts a ON a.season_id = ms.season_id
                      AND a.owner_type = 'member'
                      AND a.owner_id = mem.id
                      AND a.code = 'member-cash'
      WHERE ms.season_id = ? AND ms.status = 'active'
      ORDER BY mem.id`,
    [seasonId]
  );
  const setupIssues = [];
  // Once detailed residents exist, residents are the only ongoing personal
  // event stream. Former residents remain in getResidentEventIdentities so
  // their autonomous lives continue; assigned members are not processed a
  // second time through member-cash.
  if (await hasDetailedResidents(db, seasonId)) {
    for (const member of rows) {
      const assignment = await activeResidentAssignment(db, { id: member.id }, seasonId);
      if (!assignment) setupIssues.push({ memberId: member.id, reason: 'missing_active_resident_assignment' });
    }
    return { members: [], setupIssues };
  }
  const members = [];
  for (const member of rows) {
    if (!member.path || !member.cashAccountId) {
      setupIssues.push({ memberId: member.id, reason: 'missing_starting_path_or_member_cash' });
    } else {
      members.push(member);
    }
  }
  return { members, setupIssues };
}

async function tableExists(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

// Resident event identities reuse the existing daily-event shape, but their
// account codes are resident-* and their IDs never become club memberships.
async function getResidentEventIdentities(db, seasonId) {
  if (!await tableExists(db, 'residents')) return [];
  return db.all(
    `SELECT r.id, r.path,
            cash.id AS cashAccountId, income.id AS incomeAccountId,
            living.id AS livingExpenseAccountId, rent.id AS rentExpenseAccountId,
            tax.id AS taxExpenseAccountId
       FROM residents r
       LEFT JOIN accounts cash ON cash.season_id = r.season_id
         AND cash.owner_type = 'member' AND cash.owner_id = r.id AND cash.code = 'resident-cash'
       LEFT JOIN accounts income ON income.season_id = r.season_id
         AND income.owner_type = 'member' AND income.owner_id = r.id AND income.code = 'resident-income'
       LEFT JOIN accounts living ON living.season_id = r.season_id
         AND living.owner_type = 'member' AND living.owner_id = r.id AND living.code = 'living-expenses'
       LEFT JOIN accounts rent ON rent.season_id = r.season_id
         AND rent.owner_type = 'member' AND rent.owner_id = r.id AND rent.code = 'rent-expenses'
       LEFT JOIN accounts tax ON tax.season_id = r.season_id
         AND tax.owner_type = 'member' AND tax.owner_id = r.id AND tax.code = 'tax-expenses'
      WHERE r.season_id = ? AND r.population_tier = 'detailed' AND r.status = 'active'
      ORDER BY r.id`,
    [seasonId]
  );
}

function completeResidentIdentity(resident) {
  return resident.cashAccountId && resident.incomeAccountId && resident.livingExpenseAccountId &&
    resident.rentExpenseAccountId && resident.taxExpenseAccountId;
}

// The sending side of an entry is the credited asset-cash account (cash
// decreases when an asset account is credited). Issuance credits the
// currency-control equity account, so it has no cash sender to constrain.
async function sendingAccount(db, event) {
  const creditAccount = await db.get('SELECT * FROM accounts WHERE id = ?', [event.creditAccountId]);
  if (!creditAccount) throw new Error(`Unknown account: ${event.creditAccountId}`);
  if (creditAccount.category !== 'asset') return null;
  const cache = await db.get('SELECT * FROM balance_cache WHERE account_id = ?', [event.creditAccountId]);
  const available = cache ? cache.debit_total - cache.credit_total : 0;
  return { account: creditAccount, available };
}

function eventStatement(event, entryId, occurredAt) {
  return {
    sql: `INSERT INTO engine_events
            (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
             status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)
          ON CONFLICT(idempotency_key) DO UPDATE SET
            status = 'posted',
            journal_entry_id = excluded.journal_entry_id,
            policy_version_id = excluded.policy_version_id,
            debit_account_id = excluded.debit_account_id,
            credit_account_id = excluded.credit_account_id
          WHERE engine_events.status = 'arrears'`,
    params: [
      event.key,
      event.seasonId,
      event.day,
      event.rule,
      event.entityId,
      event.key,
      event.eventType,
      event.amount,
      entryId,
      event.policyVersionId,
      event.debitAccountId,
      event.creditAccountId,
      occurredAt
    ]
  };
}

function settlementStatement(event, entryId, occurredAt) {
  return {
    sql: `UPDATE arrears
            SET status = 'settled', settled_at = ?, settlement_entry_id = ?
          WHERE id = ? AND status = 'open'`,
    params: [occurredAt, entryId, `arrears:${event.key}`]
  };
}

async function recordArrears(db, event, occurredAt) {
  const debtorType = event.debtorType === 'member' && String(event.debtorId ?? '').startsWith('resident:')
    ? 'resident'
    : event.debtorType;
  const creditorType = event.creditorType === 'member' && String(event.creditorId ?? '').startsWith('resident:')
    ? 'resident'
    : event.creditorType;
  const memberId = debtorType === 'member' ? event.debtorId : null;
  await db.batch([
    {
      sql: `INSERT INTO engine_events
              (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
               status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'arrears', NULL, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO UPDATE SET
              status = 'arrears',
              policy_version_id = excluded.policy_version_id,
              debit_account_id = excluded.debit_account_id,
              credit_account_id = excluded.credit_account_id
            WHERE engine_events.status = 'arrears'`,
      params: [
        event.key,
        event.seasonId,
        event.day,
        event.rule,
        event.entityId,
        event.key,
        event.eventType,
        event.amount,
        event.policyVersionId,
        event.debitAccountId,
        event.creditAccountId,
        occurredAt
      ]
    },
    {
      sql: `INSERT INTO arrears
              (id, season_id, member_id, debtor_type, debtor_id, creditor_type, creditor_id,
               day, rule, amount, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
            ON CONFLICT(id) DO NOTHING`,
      params: [
        `arrears:${event.key}`,
        event.seasonId,
        memberId,
        debtorType,
        event.debtorId,
        creditorType,
        event.creditorId,
        event.day,
        event.rule,
        event.amount,
        occurredAt
      ]
    }
  ]);
}

async function postEvent(db, event, occurredAt) {
  const existing = await db.get('SELECT status FROM engine_events WHERE idempotency_key = ?', [event.key]);
  if (existing?.status === 'posted') {
    const entry = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [event.key]);
    const eventRow = await db.get('SELECT * FROM engine_events WHERE idempotency_key = ?', [event.key]);
    if (!entry || !eventRow?.journal_entry_id || eventRow.journal_entry_id !== entry.id ||
        eventRow.day !== event.day || eventRow.amount !== event.amount) {
      const error = new Error('posted_event_metadata_conflict');
      error.status = 409;
      throw error;
    }
    await db.batch([settlementStatement(event, entry.id, occurredAt)]);
    return 'duplicate';
  }

  const sender = await sendingAccount(db, event);
  if (sender && sender.available < event.amount) {
    await recordArrears(db, event, occurredAt);
    return 'arrears';
  }

  const entry = {
    id: `entry:${event.key}`,
    seasonId: event.seasonId,
    policyVersionId: event.policyVersionId,
    idempotencyKey: event.key,
    memo: event.description,
    occurredAt,
    metadata: {
      actorId: 'system',
      operation: event.eventType || event.rule,
      entityType: event.debtorType || 'economy',
      entityId: event.entityId,
      requestIdentity: event.key,
      policyVersionId: event.policyVersionId
    },
    lines: event.lines ?? [
      { accountId: event.debitAccountId, description: event.description, debit: event.amount, credit: 0 },
      { accountId: event.creditAccountId, description: event.description, debit: 0, credit: event.amount }
    ]
  };
  let result;
  try {
    result = await postJournalEntry(db, entry, {
      additionalStatements: [eventStatement(event, entry.id, occurredAt), settlementStatement(event, entry.id, occurredAt)]
    });
  } catch (error) {
    // The balance-cache trigger is the final race backstop. If another
    // posting consumed the cash first, convert this event to arrears rather
    // than leaving a partial journal entry.
    if (!/insufficient_funds/.test(error?.message ?? '')) throw error;
    await recordArrears(db, event, occurredAt);
    return 'arrears';
  }

  const entryId = result.entryId ?? entry.id;
  if (result.status === 'duplicate') {
    // The winning request may have committed the journal without its companion
    // statements. Repair those statements idempotently.
    await db.batch([
      eventStatement(event, entryId, occurredAt),
      settlementStatement(event, entryId, occurredAt)
    ]);
    return 'duplicate';
  }
  return 'posted';
}

async function snapshotStatement(db, seasonId, day, occurredAt, orbControlId, policyVersionId) {
  const supply = await getSupplyProjection(db, seasonId);
  if (!supply.reconciled) {
    const error = new Error('supply_identity_mismatch');
    error.code = 'supply_identity_mismatch';
    throw error;
  }
  const cash = await db.get(
    `SELECT COALESCE(SUM(c.debit_total - c.credit_total), 0) AS total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.category = 'asset'`,
    [seasonId]
  );
  return {
    sql: `INSERT INTO engine_snapshots
            (id, season_id, day, outstanding_orbs, total_cash, issued_orbs, destroyed_orbs,
             policy_version_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(season_id, day) DO NOTHING`,
    params: [
      `snapshot:${seasonId}:day:${day}`,
      seasonId,
      day,
      supply.outstandingOrbs,
      cash?.total ?? 0,
      supply.issued,
      supply.destroyed,
      policyVersionId,
      occurredAt
    ]
  };
}

function newClaimToken() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}:${Math.random()}`;
}

async function claimRun(db, { seasonId, period, policy, nowUtc, token }) {
  const id = `run:${seasonId}:day:${period.day}`;
  const staleBefore = new Date(Date.parse(nowUtc) - STALE_CLAIM_MS).toISOString();
  await db.batch([
    {
      sql: `INSERT INTO engine_runs
              (id, season_id, day, policy_version_id, idempotency_key,
               period_started_at, period_ended_at, started_at, completed_at, status,
               claim_token, error_message, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'running', ?, NULL, ?)
            ON CONFLICT(idempotency_key) DO UPDATE SET
              policy_version_id = excluded.policy_version_id,
              period_started_at = excluded.period_started_at,
              period_ended_at = excluded.period_ended_at,
              started_at = excluded.started_at,
              completed_at = NULL,
              status = 'running',
              claim_token = excluded.claim_token,
              error_message = NULL,
              updated_at = excluded.updated_at
            WHERE engine_runs.status = 'failed'
               OR (engine_runs.status = 'running' AND engine_runs.updated_at <= ?)`,
      params: [
        id,
        seasonId,
        period.day,
        policy.id,
        id,
        period.startUtc,
        period.endUtc,
        nowUtc,
        token,
        nowUtc,
        staleBefore
      ]
    }
  ]);
  const row = await db.get('SELECT * FROM engine_runs WHERE id = ?', [id]);
  return { row, claimed: row?.claim_token === token && row?.status === 'running' };
}

async function failRun(db, run, error, nowUtc) {
  await db.batch([
    {
      sql: `UPDATE engine_runs
               SET status = 'failed', completed_at = NULL, error_message = ?, updated_at = ?
             WHERE id = ? AND claim_token = ? AND status = 'running'`,
      params: [(error?.message ?? 'economy_processing_failed').slice(0, 500), nowUtc, run.id, run.claim_token]
    }
  ]);
}

async function processResidentDay({ db, season, period, policy, seasonRef }) {
  if (!await tableExists(db, 'residents')) return { posted: 0, arrears: 0 };
  const residents = await getResidentEventIdentities(db, season.id);
  const config = { ...policy, config: JSON.parse(policy.config_json) };
  let posted = 0;
  let arrears = 0;
  const errors = [];
  for (const resident of residents) {
    if (!completeResidentIdentity(resident)) {
      errors.push({ residentId: resident.id, error: 'resident_accounts_incomplete' });
      continue;
    }
    try {
      const events = createDailyEvents({
        season: seasonRef, policyVersion: config, day: period.day, members: [resident]
      });
      for (const event of events) {
        const status = await postEvent(db, event, period.endUtc);
        if (status === 'posted') posted += 1;
        if (status === 'arrears') arrears += 1;
      }
    } catch (error) {
      errors.push({ residentId: resident.id, error: error?.message ?? 'resident_day_failed' });
    }
  }
  if (errors.length > 0) {
    throw new Error(`resident_day_processing_failed: ${errors.map((error) => error.error).join(', ')}`);
  }
  return { posted, arrears };
}

async function processDay({ db, season, period, policy, members, accounts, nowUtc }) {
  const token = newClaimToken();
  const claim = await claimRun(db, {
    seasonId: season.id,
    period,
    policy,
    nowUtc,
    token
  });
  if (!claim.claimed) return { claimed: false, ...claim };

  const run = claim.row;
  let eventsPosted = 0;
  let eventsArrears = 0;
  try {
    await ensureEconomyAccounts(db, season.id, members, accounts);
    const config = { ...policy, config: JSON.parse(policy.config_json) };
    const seasonRef = {
      id: season.id,
      accounts: {
        treasuryCash: accounts.treasuryCash.id,
        incomeAccountId: accounts.incomeAccountId,
        expenseAccountId: accounts.expenseAccountId
      }
    };
    const events = createDailyEvents({ season: seasonRef, policyVersion: config, day: period.day, members });
    for (const event of events) {
      const status = await postEvent(db, event, period.endUtc);
      if (status === 'posted') eventsPosted += 1;
      if (status === 'arrears') eventsArrears += 1;
    }
    const residentDay = await processResidentDay({ db, season, period, policy, seasonRef });
    eventsPosted += residentDay.posted ?? 0;
    eventsArrears += residentDay.arrears ?? 0;
    const business = await processBusinessDay({
      db,
      seasonId: season.id,
      day: period.day,
      occurredAt: period.endUtc,
      policy
    });
    eventsPosted += business.posted ?? 0;
    eventsArrears += business.shortfalls ?? 0;
    const lending = await processLoanDay({
      db,
      seasonId: season.id,
      day: period.day,
      occurredAt: period.endUtc,
      policy
    });
    eventsPosted += lending.posted ?? 0;
    eventsArrears += lending.overdue ?? 0;
    const monetary = await runMonetaryPolicyDay({
      db,
      seasonId: season.id,
      day: period.day,
      occurredAt: period.endUtc,
      policy
    });
    if (monetary.status === 'posted') eventsPosted += 1;
    const savings = await processSavingsInterestDay({
      db, seasonId: season.id, day: period.day, occurredAt: period.endUtc, policy
    });
    eventsPosted += savings.posted ?? 0;
    await processPersonalMarketDay({ db, seasonId: season.id, day: period.day });

    const snapshot = await snapshotStatement(
      db,
      season.id,
      period.day,
      period.endUtc,
      accounts.orbControl.id,
      policy.id
    );
    await db.batch([
      {
        sql: `UPDATE engine_runs
                 SET status = 'completed', completed_at = ?, updated_at = ?, error_message = NULL
               WHERE id = ? AND claim_token = ? AND status = 'running'`,
        params: [nowUtc, nowUtc, run.id, run.claim_token]
      },
      snapshot,
      {
        sql: `UPDATE simulation_clock
                 SET last_completed_day = ?, last_completed_at = ?, updated_at = ?
               WHERE season_id = ?
                 AND (last_completed_day < ?
                      OR (last_completed_day = ? AND (last_completed_at IS NULL OR last_completed_at <= ?)))`,
        params: [period.day, period.endUtc, nowUtc, season.id, period.day, period.day, period.endUtc]
      }
    ]);
    return { claimed: true, status: 'completed', eventsPosted, eventsArrears };
  } catch (error) {
    await failRun(db, run, error, nowUtc);
    return { claimed: true, status: 'failed', error, eventsPosted, eventsArrears };
  }
}

async function retryOpenArrears(db, seasonId, nowUtc, { members = [], residentMembers = [], accounts = null } = {}) {
  const rows = await db.all(
    `SELECT e.*, a.id AS arrears_id, a.debtor_type, a.debtor_id, a.creditor_type, a.creditor_id,
            a.status AS arrears_status
       FROM arrears a
       JOIN engine_events e ON a.id = 'arrears:' || e.idempotency_key
      WHERE a.season_id = ? AND a.status = 'open'
      ORDER BY a.day, a.id`,
    [seasonId]
  );
  let settled = 0;
  const errors = [];
  for (const row of rows) {
    if (!row.debit_account_id || !row.credit_account_id || !row.policy_version_id) {
      errors.push({ eventKey: row.idempotency_key, error: 'arrears_event_missing_accounting_metadata' });
      continue;
    }
    const event = {
      key: row.idempotency_key,
      seasonId: row.season_id,
      day: row.day,
      rule: row.rule,
      entityId: row.entity_id,
      eventType: row.event_type,
      amount: row.amount,
      policyVersionId: row.policy_version_id,
      debitAccountId: row.debit_account_id,
      creditAccountId: row.credit_account_id,
      debtorType: row.debtor_type,
      debtorId: row.debtor_id,
      creditorType: row.creditor_type,
      creditorId: row.creditor_id,
      description: `${row.rule} for ${row.entity_id} on simulated day ${row.day}`
    };
    try {
      // Arrears rows store the primary cash accounts, not the full journal
      // lines. Recreate the locked-policy event so retries use the same
      // member-income/expense and city-side lines as the original design.
      if (accounts) {
        const policy = await db.get('SELECT * FROM policy_versions WHERE id = ?', [row.policy_version_id]);
        if (policy) {
          const generated = createDailyEvents({
            season: {
              id: seasonId,
              accounts: {
                treasuryCash: accounts.treasuryCash.id,
                incomeAccountId: accounts.incomeAccountId,
                expenseAccountId: accounts.expenseAccountId
              }
            },
            policyVersion: { ...policy, config: JSON.parse(policy.config_json) },
            day: row.day,
            members: [...members, ...residentMembers.filter(completeResidentIdentity)]
          });
          const original = generated.find((candidate) => candidate.key === row.idempotency_key);
          if (original?.lines) event.lines = original.lines;
        }
      }
      await postEvent(db, event, nowUtc);
      const arrears = await db.get('SELECT status FROM arrears WHERE id = ?', [row.arrears_id]);
      if (arrears?.status === 'settled') settled += 1;
    } catch (error) {
      errors.push({ eventKey: row.idempotency_key, error: error?.message ?? 'arrears_retry_failed' });
    }
  }
  return { settled, errors };
}

async function runSeasonTick({ db, season, nowUtc, maxDaysPerTick }) {
  const clock = await db.get('SELECT * FROM simulation_clock WHERE season_id = ?', [season.id]);
  if (!clock) return { seasonId: season.id, daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, reason: 'no_simulation_clock' };
  if (!clock.last_completed_at) {
    return { seasonId: season.id, daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, reason: 'clock_not_initialized' };
  }

  // Detect derived-cache drift before using balances to authorize or post
  // new financial activity. A mismatch degrades only this season.
  let reconciliation;
  try {
    reconciliation = await runSeasonReconciliation(db, season.id, { nowUtc });
  } catch (error) {
    await recordReconciliationError(db, season.id, error, { nowUtc }).catch(() => {});
    return {
      seasonId: season.id,
      daysProcessed: 0,
      eventsPosted: 0,
      eventsArrears: 0,
      reason: 'balance_cache_reconciliation_error',
      failure: error,
      reconciliation: { reconciled: false, status: 'error', error: error?.message }
    };
  }
  if (!reconciliation.reconciled) {
    return {
      seasonId: season.id,
      daysProcessed: 0,
      eventsPosted: 0,
      eventsArrears: 0,
      reason: 'balance_cache_mismatch',
      reconciliation: {
        reconciled: false,
        status: 'mismatch',
        mismatchCount: reconciliation.mismatchCount
      }
    };
  }

  const accounts = await getAccounts(db, season.id);
  const { members, setupIssues } = await getMembers(db, season.id);
  const residentMembers = await getResidentEventIdentities(db, season.id);
  await ensureEconomyAccounts(db, season.id, members, accounts);
  const arrearsRetry = await retryOpenArrears(db, season.id, nowUtc, { members, residentMembers, accounts });
  let currentDay = clock.last_completed_day;
  let currentAt = clock.last_completed_at;
  let daysProcessed = 0;
  let eventsPosted = 0;
  let eventsArrears = 0;
  let failure = null;
  let reason = null;

  while (daysProcessed < maxDaysPerTick) {
    const nextDay = currentDay + 1;
    const policy = await getPolicyForDay(db, season.id, nextDay);
    if (!policy) {
      failure = new Error(`No policy version effective for season ${season.id} day ${nextDay}`);
      break;
    }
    const config = JSON.parse(policy.config_json);
    const dayLengthHours = config.dayLengthHours ?? LEGACY_DAY_LENGTH_HOURS;
    const due = dueSimulationDays({
      nowUtc,
      lastCompletedAt: currentAt,
      startDay: nextDay,
      dayLengthHours,
      daysPerRealDay: config.daysPerRealDay,
      maxDays: 1
    });
    if (due.length === 0) break;
    const period = due[0];
    const result = await processDay({ db, season, period, policy, members, accounts, nowUtc });
    if (!result.claimed) {
      if (result.row?.status === 'completed' && result.row?.period_ended_at === period.endUtc) {
        // Another worker finished this exact period (or a prior attempt did so
        // before a lost clock update). Count the reconciled period, but never
        // post its events again. Persist the same monotonic clock advance so a
        // lost update is repaired rather than replayed on every tick.
        await db.batch([
          {
            sql: `UPDATE simulation_clock
                     SET last_completed_day = ?, last_completed_at = ?, updated_at = ?
                   WHERE season_id = ?
                     AND (last_completed_day < ?
                          OR (last_completed_day = ? AND (last_completed_at IS NULL OR last_completed_at <= ?)))`,
            params: [period.day, period.endUtc, nowUtc, season.id, period.day, period.day, period.endUtc]
          }
        ]);
        currentDay = period.day;
        currentAt = period.endUtc;
        daysProcessed += 1;
        continue;
      }
      reason = 'day_claimed_by_another_worker';
      break;
    }
    eventsPosted += result.eventsPosted ?? 0;
    eventsArrears += result.eventsArrears ?? 0;
    if (result.status === 'failed') {
      failure = result.error;
      break;
    }
    currentDay = period.day;
    currentAt = period.endUtc;
    daysProcessed += 1;
  }

  return {
    seasonId: season.id,
    daysProcessed,
    eventsPosted,
    eventsArrears,
    arrearsSettled: arrearsRetry.settled,
    arrearsErrors: arrearsRetry.errors,
    memberSetupIssues: setupIssues.length,
    failure,
    reason
  };
}

export async function runScheduledTick({ db, nowUtc, maxDaysPerTick = DEFAULT_MAX_DAYS_PER_TICK }) {
  if (!Number.isSafeInteger(maxDaysPerTick) || maxDaysPerTick <= 0) {
    throw new RangeError('maxDaysPerTick must be a positive integer');
  }
  const firstSeason = await db.get("SELECT * FROM seasons WHERE status = 'active' ORDER BY created_at, id LIMIT 1");
  const seasons = firstSeason
    ? [
        firstSeason,
        ...(await db.all(
          "SELECT * FROM seasons WHERE status = 'active' AND id <> ? ORDER BY created_at, id",
          [firstSeason.id]
        ))
      ]
    : [];
  if (seasons.length === 0) {
    return { daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, reason: 'no_active_season', residentTransitions: 0, residentCompletions: 0, residentErrors: [], seasons: [] };
  }

  const result = {
    daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, arrearsSettled: 0,
    arrearsErrors: [], memberSetupIssues: 0, residentTransitions: 0, residentCompletions: 0, residentErrors: [],
    notificationsSynced: 0, notificationErrors: [], seasons: []
  };
  for (const season of seasons) {
    try {
      const seasonResult = await runSeasonTick({ db, season, nowUtc, maxDaysPerTick });
      // Assignment catch-up is deliberately outside the claimed economic day.
      // It cannot duplicate or roll back wages, expenses, loans, or snapshots.
      try {
        const residents = await processResidentAssignments({ db, seasonId: season.id, nowUtc });
        seasonResult.residentTransitions = residents.transitioned;
        seasonResult.residentCompletions = residents.completed ?? 0;
        seasonResult.residentErrors = residents.errors;
        result.residentTransitions += residents.transitioned;
        result.residentCompletions += residents.completed ?? 0;
        result.residentErrors.push(...residents.errors);
      } catch (residentError) {
        seasonResult.residentErrors = [{ error: residentError?.message ?? 'resident_processing_failed' }];
        result.residentErrors.push(...seasonResult.residentErrors);
      }
      try {
        const notifications = await syncSeasonNotifications({ db, seasonId: season.id });
        seasonResult.notificationsSynced = notifications.synced;
        seasonResult.notificationErrors = notifications.errors;
        result.notificationsSynced += notifications.synced;
        result.notificationErrors.push(...notifications.errors);
      } catch (notificationError) {
        seasonResult.notificationErrors = [{ error: notificationError?.message ?? 'notification_processing_failed' }];
        result.notificationErrors.push(...seasonResult.notificationErrors);
      }
      result.daysProcessed += seasonResult.daysProcessed;
      result.eventsPosted += seasonResult.eventsPosted;
      result.eventsArrears += seasonResult.eventsArrears;
      result.arrearsSettled += seasonResult.arrearsSettled ?? 0;
      result.arrearsErrors.push(...(seasonResult.arrearsErrors ?? []));
      result.memberSetupIssues += seasonResult.memberSetupIssues ?? 0;

      // Scheduled balance-cache reconciliation: compare the derived cache
      // with journal lines and record a timestamped result. Mismatches are
      // recorded for authorized operator review; they are never silently
      // overwritten and never exposed on ordinary member responses.
      try {
        const reconciliation = await runSeasonReconciliation(db, season.id, { nowUtc });
        seasonResult.reconciliation = {
          reconciled: reconciliation.reconciled,
          status: reconciliation.status,
          mismatchCount: reconciliation.mismatchCount
        };
      } catch (reconError) {
        // Isolate reconciliation failures so they do not fail the season.
        await recordReconciliationError(db, season.id, reconError, { nowUtc }).catch(() => {});
        seasonResult.reconciliation = { reconciled: false, status: 'error', error: reconError?.message };
      }

      result.seasons.push(seasonResult);
      if (seasonResult.failure) {
        result.reason = 'season_processing_failed';
      } else if (seasonResult.reason && !result.reason) {
        result.reason = seasonResult.reason;
      }
    } catch (error) {
      // A malformed season must not prevent other active seasons from being
      // processed. Record reconciliation/operator evidence when possible.
      await recordReconciliationError(db, season.id, error, { nowUtc }).catch(() => {});
      result.seasons.push({ seasonId: season.id, daysProcessed: 0, eventsPosted: 0, eventsArrears: 0, error });
      result.reason = 'season_processing_failed';
    }
  }
  return result;
}
