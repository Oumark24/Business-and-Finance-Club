// Server-backed three-stage onboarding. Stage completion is persistent per
// member/season; starting Orbs and the guided review are derived from the
// immutable ledger rather than browser state.

import { buildStatements } from '../domain/statements.js';
import { assertOrbAmount } from '../domain/money.js';
import { onboardingSnapshotToOrbs } from '../domain/evidence-money.js';
import { ensureAccount, assetBalance } from './accounts.js';
import { requireActiveMembership, resolveSeasonId } from './authorization.js';
import { postJournalEntry } from './ledger-service.js';
import { getMoneyScale } from './money-scale.js';
import { assignResident } from './resident-service.js';
import {
  activeResidentAssignment,
  requireEconomicSubject,
  subjectCashCode
} from './economic-subject-service.js';

const PATHS = new Set(['earner', 'operator', 'investor']);

function nowIso() {
  return new Date().toISOString();
}

function requiredString(value, field, max = 120) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function context(db, env, actor) {
  const seasonId = await resolveSeasonId(db, env) ?? actor?.seasonId ?? null;
  if (!seasonId) throw new Error('no_active_season');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) {
    const error = new Error('forbidden: active club membership required');
    error.status = 403;
    throw error;
  }
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  if (!season || season.status !== 'active') {
    const error = new Error('season is not active');
    error.status = 403;
    throw error;
  }
  return { seasonId, season, membership, moneyScale: await getMoneyScale(db, seasonId) };
}

async function activePolicy(db, seasonId) {
  const policy = await db.get(
    `SELECT * FROM policy_versions WHERE season_id = ?
      ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
    [seasonId]
  );
  if (!policy) throw new Error('no_active_policy');
  try {
    return { ...policy, config: JSON.parse(policy.config_json ?? '{}') };
  } catch {
    throw new Error('invalid_policy_configuration');
  }
}

async function progressRow(db, seasonId, memberId) {
  return db.get('SELECT * FROM onboarding_progress WHERE season_id = ? AND member_id = ?', [seasonId, memberId]);
}

function previewFor(policy, path) {
  const config = policy?.config?.paths?.[path] ?? {};
  const startingCash = config.startingCash ?? 0;
  const expectedIncome = config.wage ?? 0;
  const expectedCosts = (config.livingCost ?? 0) + (config.rent ?? 0) + (config.tax ?? 0);
  return {
    path,
    startingCash,
    expectedIncome,
    expectedCosts,
    projectedFirstDayCashFlow: startingCash + expectedIncome - expectedCosts
  };
}

function present(row, actor, preview = null, moneyScale = 1) {
  let dayReview = null;
  if (row?.day_review_snapshot_json) {
    try {
      dayReview = JSON.parse(row.day_review_snapshot_json);
    } catch {
      dayReview = null;
    }
  }
  const completedStages = [];
  if (row?.alias_path_completed_at && row.alias && row.path) completedStages.push('alias-path');
  if (row?.starting_allocation_completed_at && row.starting_allocation_entry_id) completedStages.push('starting-allocation');
  if (row?.day_review_completed_at && dayReview) completedStages.push('day-review');
  return {
    completedStages,
    moneyScale,
    alias: row?.alias ?? actor.alias,
    path: row?.path ?? null,
    preview,
    startingAllocationEntryId: row?.starting_allocation_entry_id ?? null,
    dayReview
  };
}

export async function getOnboarding({ db, env, actor }) {
  const { seasonId, moneyScale } = await context(db, env, actor);
  const policy = await activePolicy(db, seasonId);
  const row = await progressRow(db, seasonId, actor.id);
  const assignment = await activeResidentAssignment(db, actor, seasonId);
  return {
    ...present(row, actor, row?.path ? previewFor(policy, row.path) : null, moneyScale),
    residentAssignment: assignment ? { assignmentId: assignment.id, residentId: assignment.resident_id } : null
  };
}

export async function completeAliasPath({ db, env, actor, alias, path, occurredAt = nowIso() }) {
  const { seasonId } = await context(db, env, actor);
  const cleanAlias = requiredString(alias, 'alias', 40);
  if (!PATHS.has(path)) throw new RangeError('Unknown starting path');
  const existing = await progressRow(db, seasonId, actor.id);
  if (existing?.starting_allocation_completed_at && (existing.path !== path || existing.alias !== cleanAlias)) {
    throw new Error('onboarding_path_locked_after_allocation');
  }
  await db.batch([
    {
      sql: 'UPDATE members SET alias = ? WHERE id = ?',
      params: [cleanAlias, actor.id]
    },
    {
      sql: `INSERT INTO member_paths (season_id, member_id, path) VALUES (?, ?, ?)
            ON CONFLICT(season_id, member_id) DO UPDATE SET path = excluded.path`,
      params: [seasonId, actor.id, path]
    },
    {
      sql: `INSERT INTO onboarding_progress
              (season_id, member_id, alias, path, alias_path_completed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(season_id, member_id) DO UPDATE SET
              alias = excluded.alias,
              path = excluded.path,
              alias_path_completed_at = COALESCE(onboarding_progress.alias_path_completed_at, excluded.alias_path_completed_at),
              updated_at = excluded.updated_at`,
      params: [seasonId, actor.id, cleanAlias, path, occurredAt, occurredAt]
    }
  ]);
  return getOnboarding({ db, env, actor: { ...actor, alias: cleanAlias } });
}

async function ensureMemberAccounts(db, seasonId, memberId) {
  const base = { seasonId, ownerType: 'member', ownerId: memberId };
  const cash = await ensureAccount(db, { ...base, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const income = await ensureAccount(db, { ...base, code: 'income', name: 'Member Income', category: 'revenue', statementGroup: 'revenue' });
  const living = await ensureAccount(db, { ...base, code: 'living-expenses', name: 'Living Expenses', category: 'expense', statementGroup: 'operating' });
  const rent = await ensureAccount(db, { ...base, code: 'rent-expenses', name: 'Rent Expenses', category: 'expense', statementGroup: 'operating' });
  const tax = await ensureAccount(db, { ...base, code: 'tax-expenses', name: 'Tax Expenses', category: 'expense', statementGroup: 'tax' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  return { cash, income, living, rent, tax, capital };
}

export async function completeStartingAllocation({ db, env, actor, occurredAt = nowIso() }) {
  const { seasonId, season } = await context(db, env, actor);
  const progress = await progressRow(db, seasonId, actor.id);
  if (!progress?.alias_path_completed_at || !progress.path) throw new Error('complete_alias_path_first');
  if (progress.starting_allocation_completed_at) {
    if (!progress.starting_allocation_entry_id) throw new Error('onboarding_allocation_missing');
    const entry = await db.get('SELECT id FROM journal_entries WHERE id = ?', [progress.starting_allocation_entry_id]);
    if (!entry) throw new Error('onboarding_allocation_missing');
    return getOnboarding({ db, env, actor });
  }
  const policy = await activePolicy(db, seasonId);
  const preview = previewFor(policy, progress.path);
  const amount = assertOrbAmount(preview.startingCash, { allowZero: false });
  // Check the funding source before provisioning a resident, household, or
  // member accounts. A failed allocation must not leave a partial onboarding
  // economic identity behind.
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
  if (!treasury) throw new Error('treasury_account_missing');
  if ((await assetBalance(db, treasury.id)) < amount) throw new Error('insufficient_treasury_funds');
  let accounts;
  let economicSubject = null;
  if (await hasTable(db, 'residents')) {
    const existingAssignment = await activeResidentAssignment(db, actor, seasonId);
    if (!existingAssignment) {
      await assignResident({
        db, actor, seasonId, occurredAt,
        provisionStartingCash: false, forceNewResident: true
      });
    }
    economicSubject = await requireEconomicSubject(db, actor, seasonId);
    const base = { seasonId, ownerType: 'member', ownerId: economicSubject.ownerId };
    accounts = {
      cash: await ensureAccount(db, { ...base, code: 'resident-cash', name: 'Resident Cash', category: 'asset', statementGroup: 'cash' }),
      capital: await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Resident Contributed Capital', category: 'equity', statementGroup: 'contribution' })
    };
  } else {
    accounts = await ensureMemberAccounts(db, seasonId, actor.id);
  }
  const allocationExpense = await ensureAccount(db, {
    seasonId, ownerType: 'city', ownerId: treasury.owner_id, code: 'allocation-expenses',
    name: 'Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
  });

  const economicId = economicSubject?.ownerId ?? actor.id;
  const entryId = `entry:onboarding-start:${seasonId}:${economicId}`;
  const idempotencyKey = `onboarding-start:${seasonId}:${economicId}`;
  const statements = [{
    sql: `INSERT INTO onboarding_progress
            (season_id, member_id, alias, path, alias_path_completed_at,
             starting_allocation_completed_at, starting_allocation_entry_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(season_id, member_id) DO UPDATE SET
            starting_allocation_completed_at = excluded.starting_allocation_completed_at,
            starting_allocation_entry_id = excluded.starting_allocation_entry_id,
            updated_at = excluded.updated_at`,
    params: [seasonId, actor.id, progress.alias, progress.path, progress.alias_path_completed_at, occurredAt, entryId, occurredAt]
  }];
  if (await hasTable(db, 'engine_events')) {
    statements.push({
      sql: `INSERT INTO engine_events
              (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
               status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
            VALUES (?, ?, 0, 'onboarding-starting-allocation', ?, ?, 'transfer', ?, 'posted', ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        `event:${idempotencyKey}`, seasonId, economicId, idempotencyKey, amount,
        entryId, policy.id, accounts.cash.id, treasury.id, occurredAt
      ]
    });
  }
  const result = await postJournalEntry(db, {
    id: entryId,
    seasonId,
    policyVersionId: policy.id,
    idempotencyKey,
    memo: `Starting ${progress.path} allocation for ${progress.alias}`,
    occurredAt,
    metadata: {
      actorId: actor.id,
      operation: 'onboarding_starting_allocation',
      entityType: economicSubject?.subjectResidentId ? 'resident' : 'member',
      entityId: economicId,
      requestIdentity: idempotencyKey,
      policyVersionId: policy.id
    },
    lines: [
      { accountId: accounts.cash.id, description: 'Starting cash', debit: amount, credit: 0 },
      { accountId: accounts.capital.id, description: 'Starting capital contribution', debit: 0, credit: amount },
      { accountId: allocationExpense.id, description: 'Treasury starting allocation', debit: amount, credit: 0 },
      { accountId: treasury.id, description: 'Treasury payment', debit: 0, credit: amount }
    ]
  }, { additionalStatements: statements });
  if (result.status === 'duplicate') {
    // Repair only missing stage metadata; never post the allocation again.
    await db.batch(statements);
  }
  return getOnboarding({ db, env, actor });
}

export async function completeDayReview({ db, env, actor, occurredAt = nowIso() }) {
  const { seasonId, season, moneyScale } = await context(db, env, actor);
  const progress = await progressRow(db, seasonId, actor.id);
  if (!progress?.starting_allocation_completed_at) throw new Error('complete_starting_allocation_first');
  if (progress.day_review_completed_at) {
    if (!progress.day_review_snapshot_json) throw new Error('onboarding_review_missing');
    return getOnboarding({ db, env, actor });
  }
  const economicSubject = await requireEconomicSubject(db, actor, seasonId);
  const ownerId = economicSubject.ownerId;
  const accounts = await db.all(
    "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ?",
    [seasonId, ownerId]
  );
  const ownerAccountIds = accounts.map((account) => account.id);
  const lines = await db.all(
    `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt,
            jl.account_id AS accountId, jl.description, jl.debit, jl.credit,
            a.category, a.statement_group AS statementGroup
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       JOIN accounts a ON a.id = jl.account_id
      WHERE je.season_id = ?
        AND je.id IN (
          SELECT DISTINCT jl2.entry_id FROM journal_lines jl2
          JOIN accounts a2 ON a2.id = jl2.account_id
          WHERE a2.season_id = ? AND a2.owner_type = 'member' AND a2.owner_id = ?
        )
      ORDER BY je.occurred_at, je.id, jl.id`,
    [seasonId, seasonId, ownerId]
  );
  const period = { from: season.created_at, to: occurredAt };
  let statements = null;
  let statementError = null;
  try {
    statements = buildStatements({ journalLines: lines, ownerAccountIds, period });
  } catch (error) {
    if (error?.code !== 'ambiguous_cash_flow_entry') throw error;
    statementError = { code: error.code, entryId: error.entryId ?? null };
  }
  const cash = await db.get(
    "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ? AND code = ?",
    [seasonId, ownerId, subjectCashCode(economicSubject)]
  );
  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  const snapshot = {
    capturedAt: occurredAt,
    subjectResidentId: economicSubject.subjectResidentId,
    economyDay: clock?.last_completed_day ?? 0,
    availableCash: cash ? await assetBalance(db, cash.id) : 0,
    statements,
    statementError
  };
  await db.batch([{
    sql: `UPDATE onboarding_progress
            SET day_review_completed_at = ?, day_review_snapshot_json = ?, updated_at = ?
          WHERE season_id = ? AND member_id = ? AND day_review_completed_at IS NULL`,
    params: [occurredAt, JSON.stringify(onboardingSnapshotToOrbs(snapshot, moneyScale)), occurredAt, seasonId, actor.id]
  }]);
  return getOnboarding({ db, env, actor });
}
