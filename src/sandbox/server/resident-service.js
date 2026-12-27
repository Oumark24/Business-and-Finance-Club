// Persistent resident identities, school-session assignments, and learning.
// Residents never disappear at assignment boundaries. New residents receive
// new treasury-backed circumstances; no resident-to-resident wealth transfer
// is implemented or permitted.

import { minorUnitsToOrbs } from '../domain/money.js';
import { orbAmountToStorage } from '../domain/money-conversion.js';
import { ensureAccount } from './accounts.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { hasColumn } from './economic-subject-service.js';
import { generateReflectionFeedback } from './ai-reflection-service.js';
import { ensureBackgroundHousehold } from './background-population-service.js';
import {
  hasTable,
  operationError,
  requiredString,
  requireTable,
  validTimestamp
} from './business-operations-service.js';

const ASSIGNMENT_SESSION_DAYS = 60;
const MAX_ASSIGNMENTS_PER_PERIOD = 3;
const RESIDENT_STARTING_CASH_ORBS = 100;

function nowIso() {
  return new Date().toISOString();
}

function hash(value) {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

async function membershipFor(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  return membership;
}

async function residentAccounts(db, seasonId, residentId) {
  const base = { seasonId, ownerType: 'member', ownerId: residentId };
  const cash = await ensureAccount(db, { ...base, code: 'resident-cash', name: 'Resident Cash', category: 'asset', statementGroup: 'cash' });
  const income = await ensureAccount(db, { ...base, code: 'resident-income', name: 'Resident Income', category: 'revenue', statementGroup: 'revenue' });
  const living = await ensureAccount(db, { ...base, code: 'living-expenses', name: 'Resident Living Expenses', category: 'expense', statementGroup: 'operating' });
  const rent = await ensureAccount(db, { ...base, code: 'rent-expenses', name: 'Resident Rent Expenses', category: 'expense', statementGroup: 'operating' });
  const tax = await ensureAccount(db, { ...base, code: 'tax-expenses', name: 'Resident Tax Expenses', category: 'expense', statementGroup: 'tax' });
  const capital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Resident Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  return { cash, income, living, rent, tax, capital };
}

async function createResident({ db, seasonId, alias, background = '', populationTier = 'detailed', path = 'earner', spendingWeight = 1, occurredAt, provisionStartingCash = true }) {
  const residentId = `resident:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  await db.batch([{
    sql: `INSERT INTO residents
            (id, season_id, alias, background, population_tier, path, spending_weight, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    params: [residentId, seasonId, alias, background, populationTier, path, spendingWeight, timestamp]
  }]);
  const accounts = await residentAccounts(db, seasonId, residentId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const startingCash = orbAmountToStorage(RESIDENT_STARTING_CASH_ORBS, moneyScale, { inputMoneyScale: 'orbs', allowZero: false });
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
  if (!treasury) throw new Error('treasury account missing');
  const treasuryCache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [treasury.id]);
  const available = treasuryCache ? treasuryCache.debit_total - treasuryCache.credit_total : 0;
  if (provisionStartingCash && available >= startingCash) {
    const allocation = await ensureAccount(db, {
      seasonId, ownerType: 'city', ownerId: treasury.owner_id, code: 'resident-allocation-expenses',
      name: 'Resident Starting Allocation Expenses', category: 'expense', statementGroup: 'operating'
    });
    const key = `resident-start:${residentId}`;
    await postJournalEntry(db, {
      id: `entry:${key}`, seasonId, idempotencyKey: key, memo: `Starting circumstances for ${alias}`, occurredAt: timestamp,
      metadata: { actorId: 'system', operation: 'resident_starting_allocation', entityType: 'resident', entityId: residentId, requestIdentity: key },
      lines: [
        { accountId: accounts.cash.id, description: 'Resident starting cash', debit: startingCash, credit: 0 },
        { accountId: accounts.capital.id, description: 'Resident starting capital', debit: 0, credit: startingCash },
        { accountId: allocation.id, description: 'Treasury resident allocation', debit: startingCash, credit: 0 },
        { accountId: treasury.id, description: 'Treasury resident allocation payment', debit: 0, credit: startingCash }
      ]
    });
  }
  return db.get('SELECT * FROM residents WHERE id = ?', [residentId]);
}

// Background residents are deliberately lightweight economic identities. They
// have no login credentials, memberships, or personal ledger accounts. Their
// integer spending weights participate in shared demand through the existing
// market buyer, while one aggregate household receives wage-funded spending
// power through the ledger. The first detailed assignment provisions both.
export async function ensureBackgroundPopulation({ db, seasonId, occurredAt = nowIso() }) {
  const timestamp = validTimestamp(occurredAt);
  const existing = await db.get(
    "SELECT COUNT(*) AS n FROM residents WHERE season_id = ? AND population_tier = 'background'",
    [seasonId]
  );
  if (!(existing?.n > 0)) {
    const statements = [];
    for (let index = 0; index < 30; index += 1) {
      statements.push({
        sql: `INSERT INTO residents
                (id, season_id, alias, background, population_tier, path, spending_weight, status, created_at)
              VALUES (?, ?, ?, ?, 'background', ?, ?, 'active', ?)
              ON CONFLICT(id) DO NOTHING`,
        params: [
          `background:${seasonId}:${index + 1}`,
          seasonId,
          `Background Resident ${index + 1}`,
          'Background household influencing shared demand',
          ['earner', 'operator', 'investor'][index % 3],
          index % 5 === 0 ? 2 : 1,
          timestamp
        ]
      });
    }
    await db.batch(statements);
  }
  // This is intentionally idempotent and also activates the aggregate model
  // for an existing background population after migration 0043.
  await ensureBackgroundHousehold({ db, seasonId, occurredAt: timestamp });
  return (await db.get(
    "SELECT COUNT(*) AS n FROM residents WHERE season_id = ? AND population_tier = 'background'",
    [seasonId]
  ))?.n ?? 0;
}

async function residentSummary(db, residentId, seasonId) {
  const resident = await db.get('SELECT * FROM residents WHERE id = ? AND season_id = ?', [residentId, seasonId]);
  if (!resident) throw operationError('Unknown resident', 404, 'not_found');
  const accounts = await db.all(
    `SELECT a.id, a.code, a.category, COALESCE(c.debit_total, 0) AS debit, COALESCE(c.credit_total, 0) AS credit
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'member' AND a.owner_id = ?`,
    [seasonId, residentId]
  );
  let availableCash = 0;
  let assets = 0;
  let liabilities = 0;
  for (const account of accounts) {
    const balance = account.category === 'asset' || account.category === 'expense'
      ? account.debit - account.credit
      : account.credit - account.debit;
    if (account.category === 'asset') {
      assets += balance;
      if (account.code === 'resident-cash') availableCash = balance;
    }
    if (account.category === 'liability') liabilities += balance;
  }
  const accountIds = accounts.map((account) => account.id);
  const recentActivity = accountIds.length === 0 ? [] : await db.all(
    `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt
       FROM journal_entries je
      WHERE je.season_id = ? AND je.id IN (
        SELECT DISTINCT jl.entry_id FROM journal_lines jl
        WHERE jl.account_id IN (${accountIds.map(() => '?').join(',')})
      ) ORDER BY je.occurred_at DESC, je.id DESC LIMIT 5`,
    [seasonId, ...accountIds]
  );
  return {
    residentId: resident.id,
    alias: resident.alias,
    background: resident.background,
    populationTier: resident.population_tier,
    availableCash,
    netWorth: assets - liabilities,
    recentActivity
  };
}

function dateOnly(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

async function ensurePlanningCalendar(db, seasonId, assignedAt, academicPeriod) {
  if (!academicPeriod?.id) {
    throw operationError('an academic period is required before resident assignment', 409, 'academic_period_required');
  }
  if (!academicPeriod.starts_on || !academicPeriod.ends_on) {
    throw operationError('academic period boundaries are required before resident assignment', 409, 'academic_period_bounds_required');
  }
  const assignedDate = assignedAt.slice(0, 10);
  if (assignedDate < academicPeriod.starts_on || assignedDate > academicPeriod.ends_on) {
    throw operationError('resident assignment date is outside the academic period', 409, 'academic_period_date_mismatch');
  }
  const hasPeriod = await hasColumn(db, 'school_calendar_days', 'academic_period_id');
  const rows = await db.all(
    `SELECT date, is_session${hasPeriod ? ', academic_period_id' : ''}
       FROM school_calendar_days
      WHERE season_id = ? AND date >= ? AND date <= ?
      ORDER BY date`,
    [seasonId, academicPeriod.starts_on, academicPeriod.ends_on]
  );
  if (rows.length === 0) {
    throw operationError('an imported school calendar is required before resident assignment', 409, 'school_calendar_required');
  }
  const expectedDays = Math.round(
    (Date.parse(`${academicPeriod.ends_on}T00:00:00.000Z`) - Date.parse(`${academicPeriod.starts_on}T00:00:00.000Z`)) / 86400000
  ) + 1;
  if (rows.length !== expectedDays) {
    throw operationError('school calendar is incomplete for the academic period', 409, 'school_calendar_incomplete');
  }
  let previous = null;
  for (const row of rows) {
    if (previous && row.date !== new Date(Date.parse(`${previous}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10)) {
      throw operationError('school calendar dates are not contiguous', 409, 'school_calendar_incomplete');
    }
    if (hasPeriod && row.academic_period_id && row.academic_period_id !== academicPeriod.id) {
      throw operationError('school calendar belongs to a different academic period', 409, 'academic_period_conflict');
    }
    previous = row.date;
  }
  return rows;
}

async function resolveAcademicPeriod(db, seasonId, academicPeriodId, timestamp) {
  if (academicPeriodId) {
    const period = await db.get('SELECT * FROM academic_periods WHERE id = ? AND season_id = ?', [academicPeriodId, seasonId]);
    if (!period) throw operationError('Unknown academic period', 404, 'not_found');
    const season = await db.get('SELECT school_id FROM seasons WHERE id = ?', [seasonId]);
    if (!season?.school_id || period.school_id !== season.school_id) {
      throw operationError('Unknown academic period', 404, 'not_found');
    }
    return period;
  }
  const season = await db.get('SELECT school_id FROM seasons WHERE id = ?', [seasonId]);
  if (!season?.school_id) return null;
  const date = timestamp.slice(0, 10);
  return db.get(
    `SELECT * FROM academic_periods
      WHERE season_id = ? AND school_id = ? AND starts_on <= ?
        AND (ends_on IS NULL OR ends_on >= ?)
      ORDER BY starts_on DESC, id DESC LIMIT 1`,
    [seasonId, season.school_id, date, date]
  ) ?? null;
}

async function assignmentCount(db, seasonId, memberId, period) {
  if (!period?.id) {
    throw operationError('an academic period is required to count resident assignments', 409, 'academic_period_required');
  }
  const unscoped = (await db.get(
    'SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ? AND academic_period_id IS NULL',
    [seasonId, memberId]
  ))?.n ?? 0;
  if (unscoped > 0) {
    throw operationError('legacy resident assignments require academic period review', 409, 'academic_period_required');
  }
  return (await db.get(
    'SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ? AND academic_period_id = ?',
    [seasonId, memberId, period.id]
  ))?.n ?? 0;
}

async function allocationForAssignment(db, seasonId, memberId, period, assignedAt, priorAssignments) {
  const hasPeriod = await hasColumn(db, 'school_calendar_days', 'academic_period_id');
  const periodLink = hasPeriod ? 'AND (academic_period_id IS NULL OR academic_period_id = ?)' : '';
  const periodParams = hasPeriod ? [seasonId, period.starts_on, period.ends_on, period.id] : [seasonId, period.starts_on, period.ends_on];
  const total = (await db.get(
    `SELECT COUNT(*) AS n FROM school_calendar_days
      WHERE season_id = ? AND is_session = 1 AND date >= ? AND date <= ? ${periodLink}`,
    periodParams
  ))?.n ?? 0;
  const allocated = (await db.get(
    'SELECT COALESCE(SUM(school_session_days), 0) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ? AND academic_period_id = ?',
    [seasonId, memberId, period.id]
  ))?.n ?? 0;
  const remaining = Math.max(0, total - allocated);
  const assignedDate = assignedAt.slice(0, 10);
  const availableParams = hasPeriod
    ? [seasonId, assignedDate, period.ends_on, period.id]
    : [seasonId, assignedDate, period.ends_on];
  const available = (await db.get(
    `SELECT COUNT(*) AS n FROM school_calendar_days
      WHERE season_id = ? AND is_session = 1 AND date >= ? AND date <= ? ${periodLink}`,
    availableParams
  ))?.n ?? 0;
  const remainingAvailable = Math.min(remaining, available);
  const target = priorAssignments >= 2
    ? remainingAvailable
    : Math.min(ASSIGNMENT_SESSION_DAYS, remainingAvailable);
  if (target <= 0) {
    throw operationError('no actual school-session days remain for another resident assignment', 409, 'academic_calendar_exhausted');
  }
  return target;
}

async function selectResident(db, seasonId, memberId, academicPeriod) {
  if (!academicPeriod?.id) {
    throw operationError('an academic period is required to select a resident', 409, 'academic_period_required');
  }
  const previous = await db.all(
    `SELECT ra.resident_id, r.path, ra.academic_period_id
       FROM resident_assignments ra
       JOIN residents r ON r.id = ra.resident_id
      WHERE ra.season_id = ? AND ra.member_id = ?
      ORDER BY ra.assigned_at DESC, ra.id DESC`,
    [seasonId, memberId]
  );
  const previousIds = new Set(previous.map((row) => row.resident_id));
  const latestPeriodId = previous[0]?.academic_period_id ?? null;
  const latestPeriodResidentIds = new Set(
    previous.filter((row) => row.academic_period_id === latestPeriodId).map((row) => row.resident_id)
  );
  const currentPeriodPreviousIds = new Set(
    previous.filter((row) => row.academic_period_id === academicPeriod.id).map((row) => row.resident_id)
  );
  const currentPeriodPaths = new Set(
    previous.filter((row) => row.academic_period_id === academicPeriod.id).map((row) => row.path)
  );
  const previousPaths = new Set(previous.map((row) => row.path));
  const candidates = await db.all(
    `SELECT * FROM residents r
      WHERE r.season_id = ? AND r.population_tier = 'detailed' AND r.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM resident_assignments active
          WHERE active.resident_id = r.id AND active.status = 'active'
            AND active.member_id <> ?
        )
      ORDER BY r.id`,
    [seasonId, memberId]
  );
  const periodEligible = candidates.filter((resident) => !currentPeriodPreviousIds.has(resident.id));
  // Prefer residents new to this member. If only an immediate previous-period
  // resident is available, create a fresh investigation instead of forcing an
  // immediate reuse; older returning residents remain eligible and scored.
  let eligible = periodEligible.filter((resident) => !previousIds.has(resident.id));
  if (eligible.length === 0) {
    const returning = periodEligible;
    const hasOlderReturn = returning.some((resident) => previous.some((row) =>
      row.resident_id === resident.id && row.academic_period_id !== latestPeriodId
    ));
    const onlyImmediateReturn = latestPeriodId !== null && returning.length > 0 && !hasOlderReturn &&
      returning.every((resident) => latestPeriodResidentIds.has(resident.id));
    if (!onlyImmediateReturn) eligible = returning;
  }
  if (eligible.length === 0) return null;
  const moneyScale = await getMoneyScale(db, seasonId);
  const scored = [];
  for (const resident of eligible) {
    const summary = await residentSummary(db, resident.id, seasonId);
    const diversity = currentPeriodPaths.has(resident.path) ? 0 : previousPaths.has(resident.path) ? 1 : 2;
    const balance = summary.availableCash < 100 * moneyScale ? 1 : summary.availableCash > 1000 * moneyScale ? -1 : 0;
    const unpredictability = hash(`${memberId}:${resident.id}:${previous.length}`) % 7;
    const recencyPenalty = latestPeriodResidentIds.has(resident.id) ? -2 : 0;
    scored.push({ resident, score: diversity + balance + unpredictability + recencyPenalty });
  }
  scored.sort((left, right) => right.score - left.score || left.resident.id.localeCompare(right.resident.id));
  return scored[0].resident;
}

async function bindLegacyVenturesToResident(db, seasonId, memberId, residentId) {
  if (!await hasTable(db, 'venture_owners') || !await hasColumn(db, 'venture_owners', 'resident_id')) return;
  const owned = await db.all(
    `SELECT vo.venture_id FROM venture_owners vo
       JOIN ventures v ON v.id = vo.venture_id
      WHERE v.season_id = ? AND vo.member_id = ? AND vo.resident_id IS NULL`,
    [seasonId, memberId]
  );
  for (const row of owned) {
    await db.batch([{
      sql: `UPDATE venture_owners SET resident_id = ?
             WHERE venture_id = ? AND member_id = ? AND resident_id IS NULL`,
      params: [residentId, row.venture_id, memberId]
    }]);
  }
}

export async function assignResident({ db, actor, seasonId, academicPeriodId = null, occurredAt = nowIso(), provisionStartingCash = true, forceNewResident = false }) {
  await requireTable(db, 'resident_assignments', '0023');
  await membershipFor(db, actor, seasonId);
  const timestamp = validTimestamp(occurredAt);
  const academicPeriod = await resolveAcademicPeriod(db, seasonId, academicPeriodId, timestamp);
  if (!academicPeriod) {
    throw operationError('an academic period is required before resident assignment', 409, 'academic_period_required');
  }
  const priorAssignments = await assignmentCount(db, seasonId, actor.id, academicPeriod);
  if (priorAssignments >= MAX_ASSIGNMENTS_PER_PERIOD) {
    throw operationError('assignment_limit_reached', 409, 'assignment_limit_reached');
  }
  // Prepare everything that can fail before changing the current assignment.
  // The completion and replacement inserts then commit in one D1 batch.
  await ensurePlanningCalendar(db, seasonId, timestamp, academicPeriod);
  const sessionDays = await allocationForAssignment(db, seasonId, actor.id, academicPeriod, timestamp, priorAssignments);
  await ensureBackgroundPopulation({ db, seasonId, occurredAt: timestamp });
  let resident = forceNewResident ? null : await selectResident(db, seasonId, actor.id, academicPeriod);
  if (!resident) {
    resident = await createResident({
      db, seasonId, alias: `New York Resident ${hash(`${seasonId}:${actor.id}:${Date.now()}`) % 10000}`,
      background: 'A detailed resident beginning a new investigation', occurredAt: timestamp,
      provisionStartingCash
    });
  }
  const assignmentIndex = (await db.get(
    'SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ?',
    [seasonId, actor.id]
  ))?.n ?? 0;
  if (assignmentIndex === 0) {
    await bindLegacyVenturesToResident(db, seasonId, actor.id, resident.id);
  }
  const assignmentId = `assignment:${crypto.randomUUID()}`;
  const statements = [];
  const active = await db.get(
    "SELECT id FROM resident_assignments WHERE season_id = ? AND member_id = ? AND status = 'active'",
    [seasonId, actor.id]
  );
  if (active) {
    statements.push({
      sql: "UPDATE resident_assignments SET status = 'completed', ended_at = ? WHERE id = ? AND status = 'active'",
      params: [timestamp, active.id]
    });
  }
  statements.push({
    sql: `INSERT INTO resident_assignments
            (id, season_id, resident_id, member_id, academic_period_id, assignment_index,
             school_session_days, status, assigned_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    params: [assignmentId, seasonId, resident.id, actor.id, academicPeriod?.id ?? null, assignmentIndex + 1,
      sessionDays, timestamp]
  });
  await db.batch(statements);
  return getResidentAssignment({ db, actor, seasonId, assignmentId });
}

export async function getResidentAssignment({ db, actor, seasonId, assignmentId = null, includeHistory = false }) {
  await requireTable(db, 'resident_assignments', '0023');
  await membershipFor(db, actor, seasonId);
  const assignment = assignmentId
    ? await db.get('SELECT * FROM resident_assignments WHERE id = ? AND season_id = ? AND member_id = ?', [assignmentId, seasonId, actor.id])
    : await db.get("SELECT * FROM resident_assignments WHERE season_id = ? AND member_id = ? AND status = 'active' ORDER BY assigned_at DESC LIMIT 1", [seasonId, actor.id]);
  if (!assignment) return null;
  const result = {
    assignmentId: assignment.id,
    assignmentIndex: assignment.assignment_index,
    academicPeriodId: assignment.academic_period_id ?? null,
    schoolSessionDays: assignment.school_session_days,
    status: assignment.status,
    assignedAt: assignment.assigned_at,
    endedAt: assignment.ended_at ?? null,
    resident: await residentSummary(db, assignment.resident_id, seasonId)
  };
  if (includeHistory) {
    result.assignments = await db.all(
      'SELECT id, resident_id, assignment_index, status, assigned_at, ended_at FROM resident_assignments WHERE season_id = ? AND member_id = ? ORDER BY assigned_at',
      [seasonId, actor.id]
    );
    result.learningRecordCount = (await db.get(
      'SELECT COUNT(*) AS n FROM learning_records WHERE season_id = ? AND member_id = ?',
      [seasonId, actor.id]
    ))?.n ?? 0;
  }
  return result;
}

export async function processResidentAssignments({ db, seasonId, nowUtc = nowIso() }) {
  if (!await hasTable(db, 'resident_assignments')) return { transitioned: 0, completed: 0, errors: [] };
  const assignments = await db.all("SELECT * FROM resident_assignments WHERE season_id = ? AND status = 'active' ORDER BY assigned_at", [seasonId]);
  const timestamp = validTimestamp(nowUtc);
  const today = timestamp.slice(0, 10);
  const hasPeriod = await hasColumn(db, 'school_calendar_days', 'academic_period_id');
  const hasExam = await hasColumn(db, 'school_calendar_days', 'is_exam');
  let transitioned = 0;
  let completed = 0;
  const errors = [];
  for (const assignment of assignments) {
    const oldPeriod = assignment.academic_period_id
      ? await db.get('SELECT * FROM academic_periods WHERE id = ? AND season_id = ?', [assignment.academic_period_id, seasonId])
      : null;
    if (!oldPeriod) {
      errors.push({ assignmentId: assignment.id, error: 'academic_period_required' });
      continue;
    }
    const periodLink = hasPeriod ? 'AND (academic_period_id IS NULL OR academic_period_id = ?)' : '';
    const sessionParams = hasPeriod
      ? [seasonId, assignment.assigned_at.slice(0, 10), today, oldPeriod.ends_on, oldPeriod.id]
      : [seasonId, assignment.assigned_at.slice(0, 10), today, oldPeriod.ends_on];
    const sessionDays = (await db.get(
      `SELECT COUNT(*) AS n FROM school_calendar_days
        WHERE season_id = ? AND is_session = 1
          AND date >= ? AND date < ? AND date <= ?
          ${periodLink}`,
      sessionParams
    ))?.n ?? 0;
    const periodEnded = Boolean(oldPeriod.ends_on && today > oldPeriod.ends_on);
    if (!periodEnded) {
      const todayRow = await db.get(
        `SELECT is_session${hasExam ? ', is_exam' : ', 0 AS is_exam'} FROM school_calendar_days WHERE season_id = ? AND date = ?`,
        [seasonId, today]
      );
      // Transitions are coordinated around breaks and Regents/exam periods.
      // The old assignment counts through yesterday; the new one starts today.
      if (!todayRow || todayRow.is_session !== 1 || todayRow.is_exam === 1) continue;
    }
    if (!periodEnded && sessionDays < assignment.school_session_days) continue;
    try {
      const targetPeriod = periodEnded
        ? await resolveAcademicPeriod(db, seasonId, null, timestamp)
        : oldPeriod;
      if (periodEnded && !targetPeriod) {
        await db.batch([{
          sql: "UPDATE resident_assignments SET status = 'completed', ended_at = ? WHERE id = ? AND status = 'active'",
          params: [timestamp, assignment.id]
        }]);
        completed += 1;
        continue;
      }
      if (!targetPeriod) {
        throw operationError('an academic period is required for resident rotation', 409, 'academic_period_required');
      }
      const count = await assignmentCount(db, seasonId, assignment.member_id, targetPeriod);
      if (count >= MAX_ASSIGNMENTS_PER_PERIOD) {
        await db.batch([{
          sql: "UPDATE resident_assignments SET status = 'completed', ended_at = ? WHERE id = ? AND status = 'active'",
          params: [timestamp, assignment.id]
        }]);
        completed += 1;
        continue;
      }
      await assignResident({
        db, actor: { id: assignment.member_id, seasonId }, seasonId,
        academicPeriodId: targetPeriod.id, occurredAt: timestamp
      });
      transitioned += 1;
    } catch (error) {
      errors.push({ assignmentId: assignment.id, error: error?.message ?? 'assignment_transition_failed' });
    }
  }
  return { transitioned, completed, errors };
}

async function reflectionFeedback({ env, facts, explanation }) {
  return generateReflectionFeedback({ env, facts, explanation });
}

export async function createLearningReflection({ db, env, actor, seasonId, assignmentId, explanation, occurredAt = nowIso() }) {
  await requireTable(db, 'learning_records', '0023');
  await membershipFor(db, actor, seasonId);
  const cleanExplanation = requiredString(explanation, 'explanation', 2000);
  const assignment = await db.get(
    "SELECT * FROM resident_assignments WHERE id = ? AND season_id = ? AND member_id = ? AND status = 'active'",
    [assignmentId, seasonId, actor.id]
  );
  if (!assignment) throw operationError('Unknown active resident assignment', 404, 'not_found');
  const summary = await residentSummary(db, assignment.resident_id, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const presentAmount = (value) => moneyScale === 100 ? minorUnitsToOrbs(value) : value;
  const facts = {
    availableCash: presentAmount(summary.availableCash),
    netWorth: presentAmount(summary.netWorth),
    recentActivityCount: summary.recentActivity.length,
    residentBackground: summary.background
  };
  const feedback = await reflectionFeedback({ env, facts, explanation: cleanExplanation });
  const recordId = `reflection:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  await db.batch([{
    sql: `INSERT INTO learning_records
            (id, season_id, member_id, resident_id, assignment_id, member_explanation, facts_json, ai_feedback, provider, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [recordId, seasonId, actor.id, assignment.resident_id, assignmentId, cleanExplanation,
      JSON.stringify(facts), feedback.text, feedback.provider, timestamp]
  }]);
  return {
    recordId,
    assignmentId,
    residentId: assignment.resident_id,
    facts,
    memberExplanation: cleanExplanation,
    aiFeedback: feedback.text,
    provider: feedback.provider,
    providerStatus: feedback.providerStatus,
    createdAt: timestamp
  };
}

export async function listLearningRecords({ db, actor, seasonId }) {
  await requireTable(db, 'learning_records', '0023');
  await membershipFor(db, actor, seasonId);
  // Learning explanations are personal records too. Leadership roles do not
  // grant access to another member's raw reflection or financial evidence.
  const rows = await db.all(
    'SELECT * FROM learning_records WHERE season_id = ? AND member_id = ? ORDER BY created_at, id',
    [seasonId, actor.id]
  );
  return rows.map((row) => ({
    recordId: row.id,
    residentId: row.resident_id,
    assignmentId: row.assignment_id,
    memberExplanation: row.member_explanation,
    facts: JSON.parse(row.facts_json),
    aiFeedback: row.ai_feedback,
    provider: row.provider,
    createdAt: row.created_at
  }));
}

export async function assessLearning({ db, actor, seasonId, academicPeriodId = null, occurredAt = nowIso() }) {
  await requireTable(db, 'learning_assessments', '0023');
  await membershipFor(db, actor, seasonId);
  const timestamp = validTimestamp(occurredAt);
  const period = await resolveAcademicPeriod(db, seasonId, academicPeriodId, timestamp);
  let reflectionCount;
  let assignmentCount;
  if (period?.id) {
    reflectionCount = (await db.get(
      `SELECT COUNT(*) AS n FROM learning_records lr
        JOIN resident_assignments ra ON ra.id = lr.assignment_id
       WHERE lr.season_id = ? AND lr.member_id = ? AND ra.academic_period_id = ?`,
      [seasonId, actor.id, period.id]
    ))?.n ?? 0;
    assignmentCount = (await db.get(
      'SELECT COUNT(*) AS n FROM resident_assignments WHERE season_id = ? AND member_id = ? AND academic_period_id = ?',
      [seasonId, actor.id, period.id]
    ))?.n ?? 0;
  } else {
    throw operationError('an academic period is required for learning assessment', 409, 'academic_period_required');
  }
  const score = Math.min(100, reflectionCount * 10 + assignmentCount * 5);
  const assessmentId = `assessment:${crypto.randomUUID()}`;
  await db.batch([{
    sql: `INSERT INTO learning_assessments
            (id, season_id, member_id, academic_period_id, score, reflection_count, assignment_count, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [assessmentId, seasonId, actor.id, period?.id ?? null, score, reflectionCount, assignmentCount,
      'Assessment reflects investigation and explanation, not accumulated wealth.', timestamp]
  }]);
  return { assessmentId, score, reflectionCount, assignmentCount, academicPeriodId: period?.id ?? null, note: 'Assessment reflects investigation and explanation, not accumulated wealth.', createdAt: timestamp };
}
