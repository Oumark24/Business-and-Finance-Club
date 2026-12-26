// Server-backed savings goals and interest built on the immutable ledger.
// Pure MH ORBS planner/interest functions are reused with integer storage units.

import { calculateMonthlySavingsInterestCents, SAVINGS_APR_BPS } from '../../sim/monthly-economy.js';
import { calculateSavingsPlan } from '../../sim/savings-planner.js';
import { orbAmountToStorage } from '../domain/money-conversion.js';
import { stewardDetailToOrbs } from '../domain/evidence-money.js';
import { ensureAccount } from './accounts.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { transferMemberFunds } from './banking-service.js';
import { hasTable, operationError, requiredString, requireTable, validTimestamp } from './business-operations-service.js';
import {
  hasColumn,
  hasDetailedResidents,
  requireEconomicSubject,
  subjectCashCode,
  subjectEntity
} from './economic-subject-service.js';

const INTEREST_INTERVAL_DAYS = 30;

async function bindingFilter(db, table, subject, memberColumn = 'member_id') {
  const hasBinding = await hasColumn(db, table, 'resident_id');
  if (subject.subjectResidentId) {
    if (!hasBinding) {
      throw operationError('This operation requires the resident binding migration.', 503, 'schema_not_available');
    }
    return { sql: `${memberColumn} = ? AND resident_id = ?`, params: [subject.ownerId, subject.ownerId] };
  }
  return {
    sql: hasBinding ? `${memberColumn} = ? AND resident_id IS NULL` : `${memberColumn} = ?`,
    params: [subject.ownerId]
  };
}

async function membershipFor(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  return membership;
}

async function ensureSavings(db, seasonId, subject) {
  await requireTable(db, 'member_savings', '0028');
  const hasBinding = await hasColumn(db, 'member_savings', 'resident_id');
  if (subject.subjectResidentId && !hasBinding) {
    throw operationError('This operation requires the resident binding migration.', 503, 'schema_not_available');
  }
  const filter = await bindingFilter(db, 'member_savings', subject);
  let settings = await db.get(`SELECT * FROM member_savings WHERE season_id = ? AND ${filter.sql}`, [seasonId, ...filter.params]);
  if (!settings) {
    const hasActor = await hasColumn(db, 'member_savings', 'actor_member_id');
    const columns = ['season_id', 'member_id'];
    const values = [seasonId, subject.ownerId];
    if (hasActor) {
      columns.push('actor_member_id');
      values.push(subject.actorMemberId ?? null);
    }
    if (hasBinding) {
      columns.push('resident_id');
      values.push(subject.subjectResidentId ?? null);
    }
    columns.push('apr_bps', 'last_interest_day');
    values.push(SAVINGS_APR_BPS);
    await db.batch([{
      sql: `INSERT INTO member_savings (${columns.join(', ')}) VALUES (${values.map(() => '?').join(', ')}, 0) ON CONFLICT(season_id, member_id) DO NOTHING`,
      params: values
    }]);
    settings = await db.get(`SELECT * FROM member_savings WHERE season_id = ? AND ${filter.sql}`, [seasonId, ...filter.params]);
  }
  if (!settings) {
    throw operationError('savings settings conflict with an existing economic subject', 409, 'savings_subject_conflict');
  }
  const base = { seasonId, ownerType: subject.ownerType ?? 'member', ownerId: subject.ownerId };
  const checking = await ensureAccount(db, { ...base, code: subjectCashCode(subject), name: subject.subjectResidentId ? 'Resident Cash' : 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const savings = await ensureAccount(db, { ...base, code: 'savings-cash', name: 'Savings Cash', category: 'asset', statementGroup: 'cash' });
  const income = await ensureAccount(db, { ...base, code: 'savings-income', name: 'Savings Interest Income', category: 'revenue', statementGroup: 'investment-income' });
  return { checking, savings, income, settings };
}

async function accountBalance(db, accountId) {
  const row = await db.get('SELECT COALESCE(SUM(debit), 0) AS debit, COALESCE(SUM(credit), 0) AS credit FROM journal_lines WHERE account_id = ?', [accountId]);
  return row.debit - row.credit;
}

async function savingsBalances(db, seasonId, subject, savingsAccountId) {
  const general = await accountBalance(db, savingsAccountId);
  const goals = await db.all(
    `SELECT a.id, COALESCE(SUM(jl.debit), 0) AS debit, COALESCE(SUM(jl.credit), 0) AS credit
       FROM accounts a
       LEFT JOIN journal_lines jl ON jl.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = ? AND a.owner_id = ? AND a.code LIKE 'goal-%'
      GROUP BY a.id`,
    [seasonId, subject.ownerType ?? 'member', subject.ownerId]
  );
  const goalTotal = goals.reduce((sum, account) => sum + account.debit - account.credit, 0);
  return { general, total: general + goalTotal };
}

function goalView(row, saved, generalSavings) {
  const monthly = row.monthly_contribution > 0
    ? row.monthly_contribution
    : Math.max(1, Math.ceil(row.target_amount / 12));
  const plan = calculateSavingsPlan({
    targetCents: row.target_amount,
    savedCents: saved,
    monthlyContributionCents: monthly,
    walletCents: generalSavings
  });
  return {
    goalId: row.id,
    name: row.name,
    targetAmount: row.target_amount,
    savedAmount: saved,
    monthlyContribution: monthly,
    plan,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function listSavings({ db, actor, seasonId }) {
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const { savings, settings } = await ensureSavings(db, seasonId, subject);
  const balances = await savingsBalances(db, seasonId, subject, savings.id);
  const filter = await bindingFilter(db, 'savings_goals', subject);
  const rows = await db.all(`SELECT * FROM savings_goals WHERE season_id = ? AND ${filter.sql} ORDER BY created_at, id`, [seasonId, ...filter.params]);
  const goals = [];
  for (const row of rows) {
    const total = await db.get('SELECT COALESCE(SUM(amount), 0) AS n FROM savings_goal_contributions WHERE goal_id = ?', [row.id]);
    goals.push(goalView(row, total?.n ?? 0, balances.general));
  }
  return {
    savingsBalance: balances.general,
    totalSaved: balances.total,
    subjectResidentId: subject.subjectResidentId,
    aprBps: settings.apr_bps,
    lastInterestDay: settings.last_interest_day,
    nextInterestDay: settings.last_interest_day + INTEREST_INTERVAL_DAYS,
    goals,
    moneyScale: await getMoneyScale(db, seasonId)
  };
}

export async function createSavingsGoal({
  db, actor, seasonId, input = {}, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = new Date().toISOString()
}) {
  input = input ?? {};
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  await ensureSavings(db, seasonId, subject);
  const name = requiredString(input.name, 'name', 80);
  const moneyScale = await getMoneyScale(db, seasonId);
  const target = orbAmountToStorage(input.targetAmount, moneyScale, { inputMoneyScale, allowZero: false });
  const requestedMonthly = input.monthlyContribution === undefined || input.monthlyContribution === null || input.monthlyContribution === 0
    ? Math.max(1, Math.ceil(target / 12))
    : orbAmountToStorage(input.monthlyContribution, moneyScale, { inputMoneyScale, allowZero: false });
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['savings-goal', seasonId, subject.ownerId, key].map((part) => encodeURIComponent(part)).join(':');
  const existing = await db.get('SELECT * FROM savings_goals WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    const hasBinding = await hasColumn(db, 'savings_goals', 'resident_id');
    const sameSubject = !hasBinding || (existing.resident_id ?? null) === (subject.subjectResidentId ?? null);
    if (!sameSubject || existing.name !== name || existing.target_amount !== target || existing.monthly_contribution !== requestedMonthly) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...goalView(existing, 0, 0), duplicate: true };
  }
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be valid');
  const timestamp = new Date(Date.parse(occurredAt)).toISOString();
  const goalId = `goal:${crypto.randomUUID()}`;
  const hasBinding = await hasColumn(db, 'savings_goals', 'resident_id');
  const hasActor = await hasColumn(db, 'savings_goals', 'actor_member_id');
  const columns = ['id', 'season_id', 'member_id'];
  const params = [goalId, seasonId, subject.ownerId];
  if (hasActor) {
    columns.push('actor_member_id');
    params.push(subject.actorMemberId ?? actor.id);
  }
  if (hasBinding) {
    columns.push('resident_id');
    params.push(subject.subjectResidentId ?? null);
  }
  columns.push('name', 'target_amount', 'monthly_contribution', 'idempotency_key', 'created_at', 'updated_at');
  params.push(name, target, requestedMonthly, scoped, timestamp, timestamp);
  await db.batch([{ sql: `INSERT INTO savings_goals (${columns.join(', ')}) VALUES (${params.map(() => '?').join(', ')})`, params }]);
  const row = await db.get('SELECT * FROM savings_goals WHERE id = ?', [goalId]);
  return goalView(row, 0, 0);
}

export async function contributeToSavingsGoal({
  db, actor, seasonId, goalId, input = {}, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = new Date().toISOString()
}) {
  input = input ?? {};
  await requireTable(db, 'savings_goal_contributions', '0028');
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const filter = await bindingFilter(db, 'savings_goals', subject);
  const goal = await db.get(`SELECT * FROM savings_goals WHERE id = ? AND season_id = ? AND ${filter.sql}`, [goalId, seasonId, ...filter.params]);
  if (!goal) throw operationError('Unknown savings goal', 404, 'not_found');
  const { savings } = await ensureSavings(db, seasonId, subject);
  const moneyScale = await getMoneyScale(db, seasonId);
  const amount = orbAmountToStorage(input.amount, moneyScale, { inputMoneyScale, allowZero: false });
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = ['savings-goal-contribution', seasonId, subject.ownerId, goalId, key].map((part) => encodeURIComponent(part)).join(':');
  const existing = await db.get('SELECT * FROM savings_goal_contributions WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    const hasBinding = await hasColumn(db, 'savings_goal_contributions', 'resident_id');
    const sameSubject = !hasBinding || (existing.resident_id ?? null) === (subject.subjectResidentId ?? null);
    if (!sameSubject || existing.goal_id !== goal.id || existing.amount !== amount) throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    return { ...contributionView(existing), duplicate: true };
  }
  const savedRow = await db.get('SELECT COALESCE(SUM(amount), 0) AS n FROM savings_goal_contributions WHERE goal_id = ?', [goal.id]);
  const saved = savedRow?.n ?? 0;
  if (BigInt(saved) + BigInt(amount) > BigInt(goal.target_amount)) {
    throw operationError('goal_target_exceeded', 409, 'goal_target_exceeded');
  }
  const available = await accountBalance(db, savings.id);
  if (available < amount) throw operationError('Insufficient savings cash', 409, 'insufficient_cash');
  const goalAsset = await ensureAccount(db, {
    seasonId, ownerType: subject.ownerType ?? 'member', ownerId: subject.ownerId, code: `goal-${goal.id}`,
    name: `Savings goal: ${goal.name}`, category: 'asset', statementGroup: 'investment'
  });
  const timestamp = validTimestamp(occurredAt);
  const entry = {
    id: `entry:${scoped}`,
    seasonId,
    idempotencyKey: scoped,
    memo: `Savings goal contribution: ${goal.name}`,
    occurredAt: timestamp,
    metadata: { actorId: actor.id, operation: 'savings_goal_contribution', entityType: subject.subjectResidentId ? 'resident' : 'member', entityId: subject.ownerId, subjectResidentId: subject.subjectResidentId, requestIdentity: scoped },
    requestPayload: { operation: 'savings_goal_contribution', goalId: goal.id, amount, subjectResidentId: subject.subjectResidentId },
    lines: [
      { accountId: goalAsset.id, description: 'Goal earmark', debit: amount, credit: 0 },
      { accountId: savings.id, description: 'General savings contribution', debit: 0, credit: amount }
    ]
  };
  const hasBinding = await hasColumn(db, 'savings_goal_contributions', 'resident_id');
  const hasActor = await hasColumn(db, 'savings_goal_contributions', 'actor_member_id');
  const columns = ['id', 'goal_id', 'season_id', 'member_id'];
  const params = [`contribution:${crypto.randomUUID()}`, goal.id, seasonId, subject.ownerId];
  if (hasActor) {
    columns.push('actor_member_id');
    params.push(actor.id);
  }
  if (hasBinding) {
    columns.push('resident_id');
    params.push(subject.subjectResidentId ?? null);
  }
  columns.push('amount', 'journal_entry_id', 'idempotency_key', 'created_at');
  params.push(amount, entry.id, scoped, timestamp);
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      { sql: `INSERT INTO savings_goal_contributions (${columns.join(', ')}) VALUES (${params.map(() => '?').join(', ')})`, params },
      { sql: 'UPDATE savings_goals SET updated_at = ? WHERE id = ?', params: [timestamp, goal.id] }
    ]
  });
  return {
    ...contributionView(await db.get('SELECT * FROM savings_goal_contributions WHERE idempotency_key = ?', [scoped])),
    operationStatus: result.status,
    entryId: result.entryId ?? entry.id
  };
}

function contributionView(row) {
  if (!row) return null;
  return {
    contributionId: row.id,
    goalId: row.goal_id,
    amount: row.amount,
    journalEntryId: row.journal_entry_id,
    createdAt: row.created_at
  };
}

export async function moveSavingsFunds({
  db, actor, seasonId, direction, amount, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = new Date().toISOString()
}) {
  await membershipFor(db, actor, seasonId);
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const { checking, savings } = await ensureSavings(db, seasonId, subject);
  if (!['wallet_to_savings', 'savings_to_wallet'].includes(direction)) throw new RangeError('Unsupported savings transfer direction');
  const walletToSavings = direction === 'wallet_to_savings';
  return transferMemberFunds({
    db, actor, seasonId,
    fromAccountId: walletToSavings ? checking.id : savings.id,
    toAccountId: walletToSavings ? savings.id : checking.id,
    amount, memo: 'Simulated savings transfer', idempotencyKey, occurredAt, inputMoneyScale, subject
  });
}

function interestForBalance(balance, aprBps) {
  if (aprBps === SAVINGS_APR_BPS) return calculateMonthlySavingsInterestCents(balance);
  if (!Number.isSafeInteger(balance) || balance < 0 || !Number.isSafeInteger(aprBps) || aprBps < 0) {
    throw new RangeError('Invalid savings interest input');
  }
  const numerator = BigInt(balance) * BigInt(aprBps);
  const rounded = (numerator + 60000n) / 120000n;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Savings interest is outside the safe range');
  return Number(rounded);
}

export async function processSavingsInterestDay({ db, seasonId, day, occurredAt, policy = null }) {
  if (!await hasTable(db, 'member_savings')) return { skipped: true, posted: 0 };
  if (!Number.isSafeInteger(day) || day <= 0 || day % INTEREST_INTERVAL_DAYS !== 0) return { skipped: true, posted: 0 };
  const timestamp = validTimestamp(occurredAt);
  const hasBinding = await hasColumn(db, 'member_savings', 'resident_id');
  const residentMode = hasBinding && await hasDetailedResidents(db, seasonId);
  const rows = await db.all('SELECT * FROM member_savings WHERE season_id = ? AND last_interest_day < ? ORDER BY member_id', [seasonId, day]);
  let posted = 0;
  for (const settings of rows) {
    // Once the resident world exists, legacy member wallets are historical
    // records, not a second economic life to accrue interest into.
    if (residentMode && !settings.resident_id) continue;
    const subject = settings.resident_id
      ? { ownerId: settings.resident_id, subjectResidentId: settings.resident_id, actorMemberId: settings.actor_member_id ?? null, ownerType: 'member' }
      : { ownerId: settings.member_id, subjectResidentId: null, actorMemberId: settings.actor_member_id ?? settings.member_id, ownerType: 'member' };
    // A scheduler normally visits every day. If a caller catches up directly
    // from day 0 to day 60, process day 30 and day 60 separately rather than
    // collapsing two monthly periods into one interest entry. Recalculate the
    // balance after each credit so compounded interest remains exact.
    const nextInterestDay = (Math.floor(settings.last_interest_day / INTEREST_INTERVAL_DAYS) + 1) * INTEREST_INTERVAL_DAYS;
    for (let interestDay = nextInterestDay;
      interestDay <= day; interestDay += INTEREST_INTERVAL_DAYS) {
      const { savings, income } = await ensureSavings(db, seasonId, subject);
      const balances = await savingsBalances(db, seasonId, subject, savings.id);
      const interest = interestForBalance(balances.total, settings.apr_bps);
      const key = `savings-interest:${seasonId}:${settings.member_id}:${interestDay}`;
      if (interest === 0) {
        await db.batch([{
          sql: 'UPDATE member_savings SET last_interest_day = ? WHERE season_id = ? AND member_id = ? AND last_interest_day < ?',
          params: [interestDay, seasonId, settings.member_id, interestDay]
        }]);
        continue;
      }
      const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
      const orbControl = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'orb-control'", [seasonId]);
      const cityExpense = await ensureAccount(db, {
        seasonId, ownerType: 'city', ownerId: treasury.owner_id, code: 'operating-expenses',
        name: 'City Operating Expenses', category: 'expense', statementGroup: 'operating'
      });
      const entry = {
        id: `entry:${key}`,
        seasonId,
        policyVersionId: policy?.id ?? null,
        idempotencyKey: key,
        memo: `Monthly simulated savings interest for ${settings.member_id}`,
        occurredAt: timestamp,
        metadata: {
          actorId: 'system', operation: 'savings_interest',
          entityType: settings.resident_id ? 'resident' : 'member', entityId: settings.member_id,
          subjectResidentId: settings.resident_id ?? null,
          requestIdentity: key, policyVersionId: policy?.id ?? null
        },
        requestPayload: { operation: 'savings_interest', day: interestDay, amount: interest, aprBps: settings.apr_bps, subjectResidentId: settings.resident_id ?? null },
        lines: [
          { accountId: savings.id, description: 'Savings interest credit', debit: interest, credit: 0 },
          { accountId: cityExpense.id, description: 'Central Bank savings interest expense', debit: interest, credit: 0 },
          { accountId: orbControl.id, description: 'Savings interest issuance', debit: 0, credit: interest },
          { accountId: income.id, description: 'Savings interest income', debit: 0, credit: interest }
        ]
      };
      const moneyScale = await getMoneyScale(db, seasonId);
      await postJournalEntry(db, entry, {
        additionalStatements: [
          {
            sql: 'UPDATE member_savings SET last_interest_day = ? WHERE season_id = ? AND member_id = ? AND last_interest_day < ?',
            params: [interestDay, seasonId, settings.member_id, interestDay]
          },
          {
            sql: `INSERT INTO engine_events
                    (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
                     status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
                  VALUES (?, ?, ?, 'savings-interest', ?, ?, 'issuance', ?, 'posted', ?, ?, ?, ?, ?)`,
            params: [`event:${key}`, seasonId, interestDay, settings.member_id, key, interest, entry.id, policy?.id ?? null,
              savings.id, orbControl.id, timestamp]
          },
          {
            sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
                  VALUES (?, ?, 'system', 'orb_issuance', ?, ?)`,
            params: [`steward:${key}`, seasonId, JSON.stringify(stewardDetailToOrbs({ amount: interest, day: interestDay }, moneyScale)), timestamp]
          }
        ]
      });
      posted += 1;
    }
  }
  return { skipped: false, posted };
}
