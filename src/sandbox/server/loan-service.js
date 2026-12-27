// Resident and business lending on the shared immutable ledger.
// Applications are inert until leadership approval. Origination and repayment
// post balanced entries through the existing journal, supply, and audit model.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { realMillisecondsForSimulationDays, simulationDayAtTimestamp } from '../domain/economy-clock.js';
import { stewardDetailToOrbs } from '../domain/evidence-money.js';
import {
  estimateDailyDemand,
  reputationFromEvents,
  ventureCapacity
} from '../domain/business-demand.js';
import { requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { availableCashFromLedger, getVenture, isVentureOwner } from './venture-service.js';
import {
  activeResidentAssignment,
  hasColumn,
  requireEconomicSubject,
  subjectEntity
} from './economic-subject-service.js';
import {
  hasTable,
  operationError,
  requiredString,
  requireTable,
  scopedKey,
  validTimestamp
} from './business-operations-service.js';

const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);
const DEFAULT_PAYMENT_INTERVAL_DAYS = 30;
const DEFAULT_TERM_DAYS = [30, 90, 180, 360];
const DEFAULT_RESIDENT_LIMIT_ORBS = 1000;
const DEFAULT_BUSINESS_LIMIT_ORBS = 5000;
// Minimum debt-service coverage: monthly eligible income must be at least
// 125% of required monthly obligations (10000 / 12500 = 0.8 maximum DTI).
const AFFORDABILITY_BUFFER_BPS = 12500;
const ASSESSMENT_MONTH_DAYS = 30;

function safeAssessmentNumber(value, label = 'amount') {
  const number = typeof value === 'bigint' ? Number(value) : value;
  if (!Number.isSafeInteger(number)) throw new RangeError(`${label} exceeds the safe integer range`);
  return number;
}

function addAssessmentAmounts(...values) {
  return safeAssessmentNumber(values.reduce((sum, value) => sum + BigInt(value), 0n));
}

function multiplyAssessmentAmounts(left, right) {
  return safeAssessmentNumber(BigInt(left) * BigInt(right));
}

function nowIso() {
  return new Date().toISOString();
}

function parsePolicy(row) {
  try {
    return { ...row, config: JSON.parse(row?.config_json ?? '{}') };
  } catch {
    throw new Error('invalid_policy_configuration');
  }
}

async function currentPolicy(db, seasonId) {
  const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  const day = (clock?.last_completed_day ?? 0) + 1;
  const row = await db.get(
    `SELECT * FROM policy_versions WHERE season_id = ? AND effective_from_day <= ?
      ORDER BY effective_from_day DESC, version DESC LIMIT 1`,
    [seasonId, day]
  );
  if (!row) throw new Error('no_active_policy');
  return parsePolicy(row);
}

async function clockDay(db, seasonId) {
  const row = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
  return row?.last_completed_day ?? 0;
}

async function requireActiveSeason(db, seasonId) {
  const season = await db.get('SELECT status FROM seasons WHERE id = ?', [seasonId]);
  if (!season || season.status !== 'active') {
    throw operationError('season is not active', 409, 'season_not_active');
  }
}

function loanView(row, outstanding = null) {
  if (!row) return null;
  return {
    loanId: row.id,
    seasonId: row.season_id,
    borrowerType: row.borrower_type,
    borrowerId: row.borrower_id,
    subjectResidentId: row.resident_id ?? null,
    principal: row.principal,
    outstandingPrincipal: outstanding ?? null,
    rateAprBps: row.rate_apr_bps,
    rateType: row.rate_type,
    termDays: row.term_days,
    paymentIntervalDays: row.payment_interval_days,
    nextPaymentDay: row.next_payment_day,
    lastPaymentDay: row.last_payment_day,
    status: row.status,
    missedPayments: row.missed_payments,
    refinanceOfId: row.refinance_of_id ?? null,
    rejectionNote: row.rejection_note ?? null,
    createdAt: row.created_at,
    approvedAt: row.approved_at ?? null,
    rejectedAt: row.rejected_at ?? null,
    repaymentEligible: row.repayment_eligible === null || row.repayment_eligible === undefined
      ? null
      : Boolean(row.repayment_eligible),
    repaymentAssessment: parseRepaymentAssessment(row.repayment_assessment_json),
    repaymentAssessedAt: row.repayment_assessed_at ?? null
  };
}

async function outstandingPrincipal(db, loanId) {
  const row = await db.get(
    `SELECT COALESCE(SUM(principal_amount), 0) AS paid
       FROM loan_payments WHERE loan_id = ? AND status = 'posted'`,
    [loanId]
  );
  const loan = await db.get('SELECT principal FROM loans WHERE id = ?', [loanId]);
  if (!loan) throw operationError('Unknown loan', 404, 'not_found');
  return Math.max(0, loan.principal - (row?.paid ?? 0));
}

function parseRepaymentAssessment(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function borrowerCashBalance(db, seasonId, borrowerType, borrowerId) {
  const ownerType = borrowerType === 'business' ? 'venture' : 'member';
  const codes = borrowerType === 'business' ? ['cash'] : ['resident-cash', 'member-cash'];
  const placeholders = codes.map(() => '?').join(', ');
  const rows = await db.all(
    `SELECT a.code, COALESCE(c.debit_total, 0) AS debit, COALESCE(c.credit_total, 0) AS credit
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = ? AND a.owner_id = ?
        AND a.code IN (${placeholders})`,
    [seasonId, ownerType, borrowerId, ...codes]
  );
  const preferred = borrowerType === 'business' ? 'cash' : 'resident-cash';
  const row = rows.find((candidate) => candidate.code === preferred) ?? rows[0];
  return row ? row.debit - row.credit : 0;
}

function monthlyFromTotal(total, termDays) {
  if (!Number.isSafeInteger(termDays) || termDays <= 0) throw new RangeError('termDays must be positive');
  const numerator = BigInt(total) * BigInt(ASSESSMENT_MONTH_DAYS);
  const denominator = BigInt(termDays);
  return safeAssessmentNumber((numerator + denominator - 1n) / denominator);
}

// Build a conservative debt-service projection in simulation days. The
// original term determines the installment count; the remaining term determines
// how much of that schedule is still owed. A final partial interval and any
// residual principal are included rather than disappearing at the term boundary.
function loanDebtService(loan, outstanding, rateAprBps, termDays, options = {}) {
  if (!Number.isSafeInteger(termDays) || termDays <= 0) throw new RangeError('termDays must be positive');
  if (!Number.isSafeInteger(outstanding) || outstanding < 0) throw new RangeError('outstanding must be nonnegative');
  const interval = Math.max(1, loan.payment_interval_days);
  const scheduleTerm = Math.max(1, options.paymentTermDays ?? loan.term_days ?? termDays);
  const paymentCount = Math.max(1, Math.ceil(scheduleTerm / interval));
  if (paymentCount > 10000) throw new RangeError('loan schedule exceeds supported range');
  const scheduledBase = options.scheduledPrincipal !== null && options.scheduledPrincipal !== undefined
    ? Math.max(1, Math.min(outstanding, options.scheduledPrincipal))
    : Math.max(1, Math.floor(loan.principal / paymentCount));
  const overduePayments = Array.isArray(options.overduePayments) ? options.overduePayments : [];
  let remaining = outstanding;
  let elapsed = 0;
  let total = 0n;
  let index = 0;
  // Overdue rows are immutable evidence. Pay their stored principal and
  // interest first instead of recalculating (and potentially losing) interest
  // from a later variable-rate policy.
  for (const payment of overduePayments) {
    const principalPart = Math.min(remaining, Math.max(0, payment.principal));
    const interest = Math.max(0, payment.interest);
    total += BigInt(principalPart) + BigInt(interest);
    remaining -= principalPart;
  }
  const lastOverdueDay = overduePayments.length > 0
    ? Math.max(...overduePayments.map((payment) => payment.day))
    : null;
  const firstDelay = lastOverdueDay !== null
    ? Math.max(0, lastOverdueDay + interval - (options.currentDay ?? 0))
    : Math.max(0, options.firstIntervalDays ?? interval);
  while (remaining > 0 && elapsed < termDays) {
    // An overdue payment can be due now (delay zero). Principal still decreases
    // on that iteration, and the following installment advances the clock.
    if (index > paymentCount + 1) throw new RangeError('loan schedule did not converge');
    const delay = index === 0 ? firstDelay : interval;
    const days = Math.min(delay, termDays - elapsed);
    const finalInHorizon = elapsed + days >= termDays;
    const principalPart = finalInHorizon ? remaining : Math.min(remaining, scheduledBase);
    const interest = days > 0 ? interestForDays(remaining, rateAprBps, days) : 0;
    total += BigInt(principalPart) + BigInt(interest);
    remaining -= principalPart;
    elapsed += days;
    index += 1;
  }
  // Terms are a planning horizon, not permission to omit a balloon payment.
  if (remaining > 0) total += BigInt(remaining);
  const totalNumber = safeAssessmentNumber(total, 'scheduled debt service');
  return { total: totalNumber, monthly: monthlyFromTotal(totalNumber, termDays) };
}

async function observationThreshold(db, seasonId, asOf, policy) {
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(asOfMs)) throw new TypeError('asOf must be a valid timestamp');
  const clock = await db.get(
    'SELECT last_completed_day, last_completed_at FROM simulation_clock WHERE season_id = ?',
    [seasonId]
  );
  const currentDay = clock?.last_completed_day ?? 0;
  const targetDay = Math.max(0, currentDay - ASSESSMENT_MONTH_DAYS);
  if (targetDay > 0 && await hasTable(db, 'engine_runs')) {
    const hasPeriodEnd = await hasColumn(db, 'engine_runs', 'period_ended_at');
    const run = await db.get(
      `SELECT ${hasPeriodEnd ? 'period_ended_at' : 'NULL AS period_ended_at'}, completed_at FROM engine_runs
        WHERE season_id = ? AND day = ? AND status = 'completed'
        ORDER BY completed_at DESC LIMIT 1`,
      [seasonId, targetDay]
    );
    const periodEnd = run?.period_ended_at ?? run?.completed_at;
    if (periodEnd) {
      return { threshold: periodEnd, basis: 'simulation-day-record', day: targetDay };
    }
  }
  const config = policy?.config ?? JSON.parse(policy?.config_json ?? '{}');
  const realMs = realMillisecondsForSimulationDays({
    days: ASSESSMENT_MONTH_DAYS,
    daysPerRealDay: config.daysPerRealDay,
    dayLengthHours: config.dayLengthHours
  });
  if (realMs > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('observation window exceeds safe range');
  const threshold = new Date(asOfMs - Number(realMs)).toISOString();
  return { threshold, basis: 'policy-clock-conversion', day: targetDay };
}

function normalizedRecurringMemo(value) {
  return String(value ?? '')
    .replace(/on simulated day \d+/g, 'on simulated day #')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '#');
}

function simulationDayForEntry(entry, clock, policy) {
  if (Number.isSafeInteger(entry.engine_day)) return entry.engine_day;
  const match = /(?:^|:)day:(\d+)(?::|$)/.exec(entry.idempotency_key ?? '');
  if (match) return Number(match[1]);
  const config = policy?.config ?? JSON.parse(policy?.config_json ?? '{}');
  return simulationDayAtTimestamp({
    timestamp: entry.occurred_at,
    lastCompletedAt: clock?.last_completed_at,
    lastCompletedDay: clock?.last_completed_day ?? 0,
    daysPerRealDay: config.daysPerRealDay,
    dayLengthHours: config.dayLengthHours
  });
}

function eligibleIncomeLine(line, ownerType) {
  const code = String(line.code ?? '').toLowerCase();
  const description = String(line.description ?? '').toLowerCase();
  if (ownerType === 'business') {
    // Only actual sale revenue is recurring business operating income. Loan
    // proceeds, capital, distributions, interest, and asset sales are not wages.
    return code === 'revenue' && description === 'sale revenue';
  }
  if (['savings-income', 'interest-income', 'investment-income', 'distribution-income'].includes(code)) {
    return false;
  }
  const source = `${code} ${description}`;
  if (/savings|interest|investment|distribution|capital|contribution|loan|transfer|refund|asset|proceeds|sale/.test(source)) {
    return false;
  }
  return code === 'income' || code === 'resident-income' || code === 'wage-income' ||
    /wage|income earned|salary|employment/.test(description);
}

function recurringSourceKey(line, ownerType) {
  if (ownerType === 'business') return `sale|${line.code}|${line.description}`;
  const engineRule = line.engine_rule ? `engine:${line.engine_rule}` : 'ledger';
  return `${line.code}|${line.description}|${engineRule}|${normalizedRecurringMemo(line.memo)}`;
}

async function observedBorrowerFlows(db, seasonId, ownerType, ownerId, asOf, policy) {
  const accounts = await db.all(
    `SELECT id, category, code FROM accounts
      WHERE season_id = ? AND owner_type = ? AND owner_id = ?
        AND category IN ('revenue', 'expense')`,
    [seasonId, ownerType, ownerId]
  );
  const empty = {
    income: 0, expenses: 0, incomeDays: 0, recurringIncome: 0, recurringIncomeDays: 0,
    observationBasis: 'unavailable', observationDay: null
  };
  if (accounts.length === 0) return empty;
  const observation = await observationThreshold(db, seasonId, asOf, policy);
  const thresholdMs = Date.parse(observation.threshold);
  const asOfMs = Date.parse(asOf);
  const clock = await db.get(
    'SELECT last_completed_day, last_completed_at FROM simulation_clock WHERE season_id = ?',
    [seasonId]
  );
  const placeholders = accounts.map(() => '?').join(',');
  const hasEngineEvents = await hasTable(db, 'engine_events');
  const engineFields = hasEngineEvents
    ? `(SELECT ee.day FROM engine_events ee WHERE ee.journal_entry_id = je.id ORDER BY ee.day, ee.id LIMIT 1) AS engine_day,
       (SELECT ee.rule FROM engine_events ee WHERE ee.journal_entry_id = je.id ORDER BY ee.day, ee.id LIMIT 1) AS engine_rule`
    : 'NULL AS engine_day, NULL AS engine_rule';
  // Read immutable history so reversals can be matched even when the original
  // entry and its reversal fall on opposite sides of the observation window.
  const lines = await db.all(
    `SELECT jl.id AS line_id, a.category, a.code, jl.debit, jl.credit, jl.description,
            je.id AS entry_id, je.idempotency_key, je.memo, je.occurred_at, je.reverses_entry_id,
            ${engineFields}
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       JOIN accounts a ON a.id = jl.account_id
      WHERE je.season_id = ? AND jl.account_id IN (${placeholders})`,
    [seasonId, ...accounts.map((account) => account.id)]
  );
  const incomeKind = ownerType === 'venture' ? 'business' : ownerType;
  const visible = lines.filter((line) => {
    const occurred = Date.parse(line.occurred_at);
    return Number.isFinite(occurred) && occurred <= asOfMs;
  });
  const cancelledEntryIds = new Set();
  for (const line of visible) {
    if (line.reverses_entry_id) {
      cancelledEntryIds.add(line.entry_id);
      cancelledEntryIds.add(line.reverses_entry_id);
    }
  }
  let income = 0n;
  let expenses = 0n;
  const incomeByDay = new Map();
  const groups = new Map();
  for (const line of visible) {
    const occurred = Date.parse(line.occurred_at);
    if (occurred < thresholdMs) continue;
    const day = simulationDayForEntry(line, clock, policy);
    const dayKey = day === null || day === undefined ? `real:${line.occurred_at.slice(0, 10)}` : `day:${day}`;
    if (line.category === 'revenue' && eligibleIncomeLine(line, incomeKind)) {
      const net = BigInt(line.credit) - BigInt(line.debit);
      income += net;
      incomeByDay.set(dayKey, (incomeByDay.get(dayKey) ?? 0n) + net);
      // Reversed entries and their reversals are excluded from recurring
      // evidence, while the observed totals above retain the net ledger flow.
      if (!cancelledEntryIds.has(line.entry_id) && !cancelledEntryIds.has(line.reverses_entry_id)) {
        const sourceKey = recurringSourceKey(line, incomeKind);
        if (!groups.has(sourceKey)) groups.set(sourceKey, new Map());
        const days = groups.get(sourceKey);
        days.set(dayKey, (days.get(dayKey) ?? 0n) + net);
      }
    } else if (line.category === 'expense') {
      // Interest and principal are represented by existingLoanObligations();
      // counting them as essential expenses would count the same debt twice.
      if (line.code === 'interest-expenses' || line.code === 'loan-principal' || line.code === 'principal-payment') continue;
      expenses += BigInt(line.debit) - BigInt(line.credit);
    }
  }
  let recurringIncome = 0n;
  const recurringDays = new Set();
  for (const days of groups.values()) {
    const entries = [...days.entries()];
    if (entries.length < 2 || entries.some(([, amount]) => amount <= 0n)) continue;
    // Resident income must be consistent, not merely two arbitrary receipts.
    // Business sales may vary in quantity, but need actual sale activity on at
    // least two distinct simulated days and no reversed/negative day.
    if (incomeKind !== 'business' && new Set(entries.map(([, amount]) => amount.toString())).size !== 1) continue;
    const total = entries.reduce((sum, [, amount]) => sum + amount, 0n);
    if (total <= 0n) continue;
    recurringIncome += total;
    for (const [day] of entries) recurringDays.add(day);
  }
  const toSafeNumber = (value) => {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new RangeError('observed financial flow exceeds safe integer range');
    }
    return Number(value);
  };
  const positiveIncomeDays = [...incomeByDay.values()].filter((amount) => amount > 0n).length;
  return {
    income: toSafeNumber(income > 0n ? income : 0n),
    expenses: toSafeNumber(expenses > 0n ? expenses : 0n),
    incomeDays: positiveIncomeDays,
    recurringIncome: toSafeNumber(recurringIncome > 0n ? recurringIncome : 0n),
    recurringIncomeDays: recurringDays.size,
    observationBasis: observation.basis,
    observationDay: observation.day,
    observationStart: observation.threshold
  };
}

async function loanOriginationDay(db, loan, policy, currentDay) {
  const interval = Math.max(1, loan.payment_interval_days);
  const approval = await db.get(
    "SELECT created_at FROM loan_events WHERE loan_id = ? AND event_type = 'approved' ORDER BY created_at, id LIMIT 1",
    [loan.id]
  );
  if (approval?.created_at) {
    const clock = await db.get(
      'SELECT last_completed_day, last_completed_at FROM simulation_clock WHERE season_id = ?',
      [loan.season_id]
    );
    const config = policy?.config ?? JSON.parse(policy?.config_json ?? '{}');
    const day = simulationDayAtTimestamp({
      timestamp: approval.created_at,
      lastCompletedAt: clock?.last_completed_at,
      lastCompletedDay: clock?.last_completed_day ?? 0,
      daysPerRealDay: config.daysPerRealDay,
      dayLengthHours: config.dayLengthHours
    });
    if (day !== null && day !== undefined) return Math.max(0, Math.min(currentDay, day));
  }
  const postedScheduled = await db.all(
    "SELECT day FROM loan_payments WHERE loan_id = ? AND kind = 'scheduled' AND status = 'posted' ORDER BY day LIMIT 1",
    [loan.id]
  );
  if (postedScheduled.length > 0) return Math.max(0, postedScheduled[0].day - interval);
  // Before the first scheduled payment, last_payment_day is the approval day.
  return Math.max(0, loan.last_payment_day ?? loan.next_payment_day - interval);
}

async function existingLoanObligations(db, seasonId, borrowerType, borrowerId, policy, excludeLoanId = null) {
  const rows = await db.all(
    `SELECT * FROM loans
      WHERE season_id = ? AND borrower_type = ? AND borrower_id = ?
        AND status IN ('active', 'overdue', 'defaulted')
        AND (? IS NULL OR id <> ?)
      ORDER BY id`,
    [seasonId, borrowerType, borrowerId, excludeLoanId, excludeLoanId]
  );
  const currentDay = await clockDay(db, seasonId);
  let principal = 0;
  let payments = 0;
  let totalPayments = 0;
  for (const loan of rows) {
    const outstanding = await outstandingPrincipal(db, loan.id);
    if (outstanding <= 0) continue;
    principal = addAssessmentAmounts(principal, outstanding);
    const rate = rateForLoan(loan, policy);
    const paymentRows = await db.all(
      "SELECT day, status, principal_amount, interest_amount FROM loan_payments WHERE loan_id = ? AND kind = 'scheduled' ORDER BY day, id",
      [loan.id]
    );
    const overduePayments = paymentRows
      .filter((payment) => payment.status === 'overdue')
      .map((payment) => ({
        day: payment.day,
        principal: payment.principal_amount,
        interest: payment.interest_amount
      }));
    const originationDay = await loanOriginationDay(db, loan, policy, currentDay);
    const elapsed = Math.max(0, currentDay - originationDay);
    const adjustments = await effectiveAdjustmentTerms(db, loan, currentDay);
    const adjustedTerm = Math.max(1, adjustments.termDays ?? loan.term_days);
    const remainingTerm = Math.max(1, adjustedTerm - elapsed);
    const firstIntervalDays = Math.max(0, loan.next_payment_day - currentDay);
    const service = loanDebtService(loan, outstanding, rate, remainingTerm, {
      firstIntervalDays,
      paymentTermDays: adjustedTerm,
      scheduledPrincipal: adjustments.scheduledPrincipal,
      overduePayments,
      currentDay
    });
    payments = addAssessmentAmounts(payments, service.monthly);
    totalPayments = addAssessmentAmounts(totalPayments, service.total);
  }
  return { principal, payments, totalPayments };
}

async function residentRepaymentCapacity(db, seasonId, borrowerId, residentId, policy, asOf) {
  const resident = await db.get(
    'SELECT path FROM residents WHERE season_id = ? AND id = ?',
    [seasonId, residentId ?? borrowerId]
  );
  const memberPath = resident ? null : await db.get(
    'SELECT path FROM member_paths WHERE season_id = ? AND member_id = ?',
    [seasonId, borrowerId]
  );
  const path = resident?.path ?? memberPath?.path;
  const configured = policy.config.paths?.[path] ?? {};
  const wage = configured.wage ?? 0;
  const essentialDaily = addAssessmentAmounts(configured.livingCost ?? 0, configured.rent ?? 0, configured.tax ?? 0);
  const observed = await observedBorrowerFlows(db, seasonId, 'member', borrowerId, asOf, policy);
  const configuredMonthlyIncome = multiplyAssessmentAmounts(wage, ASSESSMENT_MONTH_DAYS);
  // A configured wage is recurring evidence. Without it, only consistent
  // same-source/same-amount receipts on distinct simulated days qualify;
  // unrelated occasional receipts never become recurring income by count alone.
  const monthlyIncome = configuredMonthlyIncome > 0
    ? configuredMonthlyIncome
    : (observed.recurringIncomeDays >= 2 ? observed.recurringIncome : 0);
  const monthlyEssentialExpenses = Math.max(multiplyAssessmentAmounts(essentialDaily, ASSESSMENT_MONTH_DAYS), observed.expenses);
  return {
    monthlyIncome,
    monthlyEssentialExpenses,
    projectedRevenue: monthlyIncome,
    projectedExpenses: monthlyEssentialExpenses,
    observedIncome: observed.income,
    observedIncomeDays: observed.incomeDays,
    recurringIncome: observed.recurringIncome,
    recurringIncomeDays: observed.recurringIncomeDays,
    observationBasis: observed.observationBasis,
    observationDay: observed.observationDay,
    basis: configuredMonthlyIncome > 0 ? 'configured-resident-wage-and-ledger-flows' : 'consistent-ledger-flows'
  };
}

async function businessRepaymentCapacity(db, seasonId, ventureId, policy, asOf) {
  const venture = await getVenture(db, ventureId, seasonId);
  const competitors = await db.all(
    "SELECT * FROM ventures WHERE season_id = ? AND status = 'active' ORDER BY id",
    [seasonId]
  );
  const backgroundRow = await db.get(
    "SELECT COALESCE(SUM(spending_weight), 0) AS weight FROM residents WHERE season_id = ? AND population_tier = 'background' AND status = 'active'",
    [seasonId]
  );
  const backgroundWeight = backgroundRow?.weight ?? 0;
  const treasury = await db.get(
    "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'",
    [seasonId]
  );
  const householdCash = await db.get(
    "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ? AND code = 'household-cash'",
    [seasonId, `background-household:${seasonId}`]
  );
  const totalCustomerFunds = addAssessmentAmounts(
    treasury ? await availableCashFromLedger(db, treasury.id) : 0,
    householdCash ? await availableCashFromLedger(db, householdCash.id) : 0
  );
  const contexts = [];
  for (const candidate of competitors) {
    const [purchases, reputationEvents, employees, inventory] = await Promise.all([
      db.all('SELECT capacity_delta FROM venture_investment_purchases WHERE venture_id = ?', [candidate.id]),
      db.all('SELECT delta FROM venture_reputation_events WHERE venture_id = ?', [candidate.id]),
      db.all('SELECT wage FROM venture_employees WHERE venture_id = ? AND active = 1', [candidate.id]),
      db.get(
        "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'venture' AND owner_id = ? AND code = 'inventory'",
        [seasonId, candidate.id]
      )
    ]);
    const inventoryValue = inventory ? await availableCashFromLedger(db, inventory.id) : 0;
    const unitCost = candidate.inventory_unit_cost ?? candidate.unit_cost;
    const inventoryBacked = ['food', 'retail', 'logistics'].includes(candidate.sector);
    const inventoryUnits = inventoryBacked
      ? (unitCost > 0 ? Math.floor(inventoryValue / unitCost) : 0)
      : Number.MAX_SAFE_INTEGER;
    const capacity = Math.max(0, Math.min(ventureCapacity(purchases), inventoryUnits));
    const reputation = reputationFromEvents(reputationEvents);
    const potential = estimateDailyDemand({
      venture: candidate,
      competitors,
      reputation,
      capacity,
      backgroundWeight
    });
    contexts.push({
      venture: candidate,
      competitors,
      reputation,
      capacity,
      unitCost,
      inventoryUnits: inventoryBacked ? inventoryUnits : null,
      wages: employees.reduce((sum, employee) => addAssessmentAmounts(sum, employee.wage), 0),
      potential,
      potentialCost: multiplyAssessmentAmounts(potential, candidate.price)
    });
  }
  const target = contexts.find((context) => context.venture.id === ventureId) ?? {
    venture, competitors, reputation: 50, capacity: 0, unitCost: venture.unit_cost,
    inventoryUnits: null, wages: 0, potential: 0, potentialCost: 0
  };
  const totalPotentialCost = contexts.reduce((sum, context) => addAssessmentAmounts(sum, context.potentialCost), 0);
  // Allocate the shared customer-cash pool across competing ventures. This
  // prevents every business from projecting sales against the entire treasury.
  const customerFunds = totalPotentialCost > 0 && target.potentialCost > 0
    ? Math.min(target.potentialCost, safeAssessmentNumber(
        (BigInt(totalCustomerFunds) * BigInt(target.potentialCost)) / BigInt(totalPotentialCost)
      ))
    : 0;
  const demand = policy.config.baselineDemandEnabled === true
    ? estimateDailyDemand({
        venture: target.venture,
        competitors: target.competitors,
        reputation: target.reputation,
        capacity: target.capacity,
        backgroundWeight,
        customerFunds
      })
    : 0;
  const revenue = multiplyAssessmentAmounts(multiplyAssessmentAmounts(demand, target.venture.price), ASSESSMENT_MONTH_DAYS);
  const dailyExpenses = addAssessmentAmounts(
    target.venture.operating_costs,
    target.wages,
    multiplyAssessmentAmounts(demand, target.unitCost)
  );
  const expenses = multiplyAssessmentAmounts(dailyExpenses, ASSESSMENT_MONTH_DAYS);
  const observed = await observedBorrowerFlows(db, seasonId, 'venture', ventureId, asOf, policy);
  const observedRecurringIncome = observed.recurringIncomeDays >= 2 ? observed.recurringIncome : 0;
  // Use actual sale history when available; otherwise use only a projection
  // bounded by funded customer cash, competition, capacity, and inventory.
  const monthlyIncome = revenue > 0
    ? (observedRecurringIncome > 0 ? Math.min(revenue, observedRecurringIncome) : revenue)
    : observedRecurringIncome;
  const monthlyEssentialExpenses = Math.max(expenses, observed.expenses);
  return {
    monthlyIncome,
    monthlyEssentialExpenses,
    projectedRevenue: revenue,
    projectedExpenses: expenses,
    observedIncome: observed.income,
    observedIncomeDays: observed.incomeDays,
    recurringIncome: observed.recurringIncome,
    recurringIncomeDays: observed.recurringIncomeDays,
    customerFunds,
    totalCustomerFunds,
    inventoryUnits: target.inventoryUnits,
    observationBasis: observed.observationBasis,
    observationDay: observed.observationDay,
    basis: policy.config.baselineDemandEnabled === true
      ? 'funded-venture-demand-and-ledger-flows'
      : 'venture-ledger-flows'
  };
}

// Repayment ability is deliberately separate from the borrowing limit. All
// calculations use integer storage units. Recurring income must cover 125% of
// monthly obligations. A separate liquid-cash fallback reserves every remaining
// debt payment plus one month of essential expenses; cash is never also treated
// as recurring income. Refinancing proceeds are offset before that fallback.
export async function assessLoanRepayment({
  db, seasonId, borrowerType, borrowerId, residentId = null, principal,
  rateAprBps, rateType = 'fixed', termDays, paymentIntervalDays = DEFAULT_PAYMENT_INTERVAL_DAYS,
  policy, excludeLoanId = null, asOf = nowIso()
}) {
  if (!Number.isSafeInteger(principal) || principal <= 0) throw new RangeError('principal must be positive');
  if (!['resident', 'business'].includes(borrowerType)) throw new RangeError('borrowerType must be resident or business');
  if (!Number.isSafeInteger(rateAprBps) || rateAprBps < 0) throw new RangeError('rateAprBps must be a nonnegative integer');
  if (!Number.isSafeInteger(termDays) || termDays <= 0 ||
      !Number.isSafeInteger(paymentIntervalDays) || paymentIntervalDays <= 0) {
    throw new RangeError('loan terms must be positive integers');
  }
  const capacity = borrowerType === 'business'
    ? await businessRepaymentCapacity(db, seasonId, borrowerId, policy, asOf)
    : await residentRepaymentCapacity(db, seasonId, borrowerId, residentId, policy, asOf);
  const availableCash = await borrowerCashBalance(db, seasonId, borrowerType, borrowerId);
  const existing = await existingLoanObligations(db, seasonId, borrowerType, borrowerId, policy, excludeLoanId);
  const applicationLoan = {
    principal,
    term_days: termDays,
    payment_interval_days: paymentIntervalDays
  };
  const newService = loanDebtService(applicationLoan, principal, rateAprBps, termDays, {
    firstIntervalDays: paymentIntervalDays,
    paymentTermDays: termDays
  });
  const baselineObligations = addAssessmentAmounts(capacity.monthlyEssentialExpenses, existing.payments);
  const requiredMonthlyObligations = addAssessmentAmounts(baselineObligations, newService.monthly);
  const recurringEligible = BigInt(capacity.monthlyIncome) * 10000n >=
    BigInt(requiredMonthlyObligations) * BigInt(AFFORDABILITY_BUFFER_BPS);
  let refinanceCashOffset = 0;
  if (excludeLoanId) {
    const oldLoan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [excludeLoanId, seasonId]);
    if (oldLoan) {
      const oldOutstanding = await outstandingPrincipal(db, oldLoan.id);
      const currentDay = await clockDay(db, seasonId);
      const oldInterest = interestForDays(
        oldOutstanding,
        rateForLoan(oldLoan, policy),
        Math.max(0, currentDay - oldLoan.last_payment_day)
      );
      refinanceCashOffset = addAssessmentAmounts(oldOutstanding, oldInterest);
    }
  }
  const fallbackCash = Math.max(0, availableCash - refinanceCashOffset);
  const cashFallbackRequired = addAssessmentAmounts(
    newService.total,
    existing.totalPayments,
    capacity.monthlyEssentialExpenses
  );
  const liquidEligible = fallbackCash >= cashFallbackRequired;
  const eligible = recurringEligible || liquidEligible;
  const reasons = [];
  if (!eligible) reasons.push('repayment_capacity_insufficient');
  if (capacity.monthlyIncome < baselineObligations) reasons.push('recurring_income_below_baseline_obligations');
  const coverageBps = requiredMonthlyObligations > 0
    ? safeAssessmentNumber((BigInt(capacity.monthlyIncome) * 10000n) / BigInt(requiredMonthlyObligations))
    : null;
  return {
    version: 2,
    eligible,
    recurringEligible,
    liquidEligible,
    basis: capacity.basis,
    currency: 'storage-minor-units',
    monthlyIncome: capacity.monthlyIncome,
    monthlyEssentialExpenses: capacity.monthlyEssentialExpenses,
    projectedRevenue: capacity.projectedRevenue,
    projectedExpenses: capacity.projectedExpenses,
    observedIncome: capacity.observedIncome,
    observedIncomeDays: capacity.observedIncomeDays,
    recurringIncome: capacity.recurringIncome,
    recurringIncomeDays: capacity.recurringIncomeDays,
    observationBasis: capacity.observationBasis,
    observationDay: capacity.observationDay,
    availableCash,
    fallbackCash,
    cashFallbackRequired,
    refinanceCashOffset,
    existingDebtPrincipal: existing.principal,
    existingScheduledPayments: existing.payments,
    existingTotalScheduledPayments: existing.totalPayments,
    newScheduledPayment: newService.monthly,
    newTotalScheduledPayment: newService.total,
    requiredMonthlyObligations,
    debtServiceCoverageBps: coverageBps,
    disposableIncome: safeAssessmentNumber(BigInt(capacity.monthlyIncome) - BigInt(requiredMonthlyObligations)),
    bufferBps: AFFORDABILITY_BUFFER_BPS,
    customerFunds: capacity.customerFunds ?? null,
    totalCustomerFunds: capacity.totalCustomerFunds ?? null,
    inventoryUnits: capacity.inventoryUnits ?? null,
    reasons
  };
}

async function borrowerContext(db, actor, seasonId, borrowerType, borrowerId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  if (borrowerType === 'resident') {
    if (borrowerId === actor.id) {
      // Legacy member-scoped loans remain payable and visible. New resident
      // applications use the resident ID rather than this compatibility path.
      return membership;
    }
    const resident = await db.get('SELECT id FROM residents WHERE id = ? AND season_id = ?', [borrowerId, seasonId]);
    if (!resident) throw operationError('forbidden: unknown resident borrower', 403, 'forbidden');
    const assignment = await activeResidentAssignment(db, actor, seasonId);
    if (!assignment || assignment.resident_id !== borrowerId) {
      throw operationError('forbidden: residents can borrow only for the actively assigned resident', 403, 'forbidden');
    }
    return membership;
  }
  if (borrowerType !== 'business') throw new RangeError('borrowerType must be resident or business');
  const venture = await getVenture(db, borrowerId, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  const owner = await isVentureOwner(db, actor, venture);
  if (!owner) throw operationError('forbidden: only the authorized business owner can borrow', 403, 'forbidden');
  return membership;
}

// The scoped idempotency key already contains the authenticated requester.
// New rows also get an explicit immutable application event; the key remains
// a compatibility fallback for applications written before that event existed.
function requesterFromIdempotencyKey(loan) {
  const parts = String(loan.idempotency_key ?? '').split(':');
  if (parts.length !== 6 || parts[0] !== 'business-operation' ||
      parts[1] !== encodeURIComponent(loan.season_id)) return null;
  const action = parts[4];
  const subject = action === 'loan-application'
    ? loan.borrower_id
    : action === 'loan-refinance' ? loan.refinance_of_id : null;
  if (!subject || parts[2] !== encodeURIComponent(subject)) return null;
  try {
    const actorId = decodeURIComponent(parts[3]);
    return actorId ? { id: actorId } : null;
  } catch {
    return null;
  }
}

async function originalRequester(db, loan) {
  const event = await db.get(
    `SELECT actor_id FROM loan_events
      WHERE loan_id = ? AND event_type IN ('application_requested', 'refinance_requested')
        AND actor_id IS NOT NULL
      ORDER BY created_at, id LIMIT 1`,
    [loan.id]
  );
  if (event?.actor_id) return { id: event.actor_id };
  const keyedRequester = requesterFromIdempotencyKey(loan);
  if (keyedRequester) return keyedRequester;
  // Pre-resident member-scoped rows have no separate economic binding. Do
  // not guess a requester for resident-bound or venture rows without one.
  if (loan.borrower_type === 'resident' && (loan.resident_id ?? null) === null) {
    const member = await db.get('SELECT id FROM members WHERE id = ?', [loan.borrower_id]);
    if (member) return { id: member.id };
  }
  return null;
}

async function revalidateApprovalBorrower(db, loan) {
  await requireActiveSeason(db, loan.season_id);
  const requester = await originalRequester(db, loan);
  if (!requester) {
    throw operationError('application requester binding is missing', 409, 'requester_binding_missing');
  }
  // This deliberately uses the original requester, not the leadership
  // reviewer. Membership, current resident assignment, venture status, and
  // current ownership are all re-read from the database at approval time.
  await borrowerContext(db, requester, loan.season_id, loan.borrower_type, loan.borrower_id);
  if (await hasColumn(db, 'loans', 'resident_id')) {
    const legacyMemberLoan = loan.borrower_type === 'resident' &&
      loan.borrower_id === requester.id && (loan.resident_id ?? null) === null;
    if (!legacyMemberLoan) {
      const boundResident = loan.resident_id ?? null;
      if (loan.borrower_type === 'resident') {
        const resident = await db.get(
          'SELECT status FROM residents WHERE id = ? AND season_id = ?',
          [boundResident ?? loan.borrower_id, loan.season_id]
        );
        if (!resident || resident.status !== 'active') {
          throw operationError('forbidden: unknown or inactive resident borrower', 403, 'forbidden');
        }
      }
      const subject = await requireEconomicSubject(db, requester, loan.season_id);
      if (!subject || boundResident !== (subject.subjectResidentId ?? null) ||
          (loan.borrower_type === 'resident' && loan.borrower_id !== subject.ownerId)) {
        throw operationError('forbidden: loan resident binding is no longer authorized', 403, 'forbidden');
      }
    }
  }
  return requester;
}

async function leadership(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !LEADERSHIP_ROLES.has(membership.role)) {
    throw operationError('forbidden: club leadership required', 403, 'forbidden');
  }
  return membership;
}

async function cityAndBorrowerAccounts(db, seasonId, borrowerType, borrowerId) {
  const treasury = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'treasury-cash'", [seasonId]);
  const orbControl = await db.get("SELECT * FROM accounts WHERE season_id = ? AND owner_type = 'city' AND code = 'orb-control'", [seasonId]);
  if (!treasury || !orbControl) throw new Error('city currency accounts are missing');
  const cityOwner = treasury.owner_id;
  const loanAsset = await ensureAccount(db, {
    seasonId, ownerType: 'city', ownerId: cityOwner, code: 'loans-receivable',
    name: 'Central Bank Loans Receivable', category: 'asset', statementGroup: 'investment'
  });
  const interestIncome = await ensureAccount(db, {
    seasonId, ownerType: 'city', ownerId: cityOwner, code: 'interest-income',
    name: 'Central Bank Interest Income', category: 'revenue', statementGroup: 'investment-income'
  });
  const base = borrowerType === 'resident'
    ? { seasonId, ownerType: 'member', ownerId: borrowerId }
    : { seasonId, ownerType: 'venture', ownerId: borrowerId };
  const resident = borrowerType === 'resident' && await hasTable(db, 'residents')
    ? await db.get('SELECT id FROM residents WHERE id = ? AND season_id = ?', [borrowerId, seasonId])
    : null;
  const cash = await ensureAccount(db, {
    ...base, code: borrowerType === 'resident' ? (resident ? 'resident-cash' : 'member-cash') : 'cash',
    name: borrowerType === 'resident' ? (resident ? 'Resident Cash' : 'Member Cash') : 'Venture Cash', category: 'asset', statementGroup: 'cash'
  });
  const liability = await ensureAccount(db, {
    ...base, code: 'loan-liability', name: 'Central Bank Loan Liability', category: 'liability', statementGroup: 'loan'
  });
  const interestExpense = await ensureAccount(db, {
    ...base, code: 'interest-expenses', name: 'Loan Interest Expenses', category: 'expense', statementGroup: 'operating'
  });
  return { treasury, orbControl, loanAsset, interestIncome, cash, liability, interestExpense };
}

function eventStatement({ seasonId, day, key, type, amount, entryId, policyId, debitAccountId, creditAccountId, occurredAt }) {
  return {
    sql: `INSERT INTO engine_events
            (id, season_id, day, rule, entity_id, idempotency_key, event_type, amount,
             status, journal_entry_id, policy_version_id, debit_account_id, credit_account_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)
          ON CONFLICT(idempotency_key) DO NOTHING`,
    params: [
      `event:${key}`, seasonId, day, type === 'issuance' ? 'loan-origination' : 'loan-repayment',
      'city-treasury', key, type, amount, entryId, policyId, debitAccountId, creditAccountId, occurredAt
    ]
  };
}

function auditStatement({ seasonId, actorId, key, type, amount, loanId, day, moneyScale, occurredAt }) {
  const detail = stewardDetailToOrbs({ amount, loanId, day }, moneyScale);
  return {
    sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`,
    params: [
      `steward:${key}`, seasonId, actorId, type === 'issuance' ? 'orb_issuance' : 'orb_destruction',
      JSON.stringify(detail), occurredAt
    ]
  };
}

function applicationEventStatement({ loanId, seasonId, actorId, eventType, amount, note, occurredAt }) {
  return {
    sql: `INSERT INTO loan_events
            (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
          VALUES (?, ?, ?, ?, NULL, 'pending', ?, ?, ?, ?)`,
    params: [
      `event:${loanId}:${eventType}`, loanId, seasonId, eventType, amount, note, actorId, occurredAt
    ]
  };
}

function interestForDays(principal, aprBps, days) {
  if (principal <= 0 || aprBps <= 0 || days <= 0) return 0;
  const value = (BigInt(principal) * BigInt(aprBps) * BigInt(days)) / (10000n * 365n);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('interest calculation exceeds safe integer range');
  return Number(value);
}

function rateForLoan(loan, policy) {
  return loan.rate_type === 'variable' ? (policy.config.loanAprBps ?? loan.rate_apr_bps) : loan.rate_apr_bps;
}

async function postOrigination({ db, loan, actorId, policy, occurredAt, approvalClaim = null }) {
  const accounts = await cityAndBorrowerAccounts(db, loan.season_id, loan.borrower_type, loan.borrower_id);
  const amount = loan.principal;
  const key = `loan-origination:${loan.id}`;
  const entry = {
    id: `entry:${key}`,
    seasonId: loan.season_id,
    policyVersionId: policy.id,
    idempotencyKey: key,
    memo: `Central Bank loan origination for ${loan.borrower_id}`,
    occurredAt,
    metadata: {
      actorId, operation: 'loan_origination', entityType: loan.borrower_type, entityId: loan.borrower_id,
      requestIdentity: key, policyVersionId: policy.id
    },
    requestPayload: {
      operation: 'loan_origination', loanId: loan.id, borrowerType: loan.borrower_type,
      borrowerId: loan.borrower_id, loanAmount: amount, principal: amount,
      rateAprBps: loan.rate_apr_bps, rateType: loan.rate_type, termDays: loan.term_days
    },
    lines: [
      { accountId: accounts.treasury.id, description: 'Issue loan funds', debit: amount, credit: 0 },
      { accountId: accounts.orbControl.id, description: 'Issue loan funds', debit: 0, credit: amount },
      { accountId: accounts.cash.id, description: 'Loan proceeds', debit: amount, credit: 0 },
      { accountId: accounts.treasury.id, description: 'Disburse loan proceeds', debit: 0, credit: amount },
      { accountId: accounts.loanAsset.id, description: 'Central Bank loan receivable', debit: amount, credit: 0 },
      { accountId: accounts.liability.id, description: 'Borrower loan liability', debit: 0, credit: amount }
    ]
  };
  const moneyScale = await getMoneyScale(db, loan.season_id);
  const approvalParams = [actorId, occurredAt, loan.rate_apr_bps, loan.last_payment_day, loan.next_payment_day, loan.id];
  if (approvalClaim) approvalParams.push(approvalClaim);
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      eventStatement({
        seasonId: loan.season_id, day: loan.last_payment_day, key, type: 'issuance', amount,
        entryId: entry.id, policyId: policy.id, debitAccountId: accounts.treasury.id,
        creditAccountId: accounts.orbControl.id, occurredAt
      }),
      auditStatement({
        seasonId: loan.season_id, actorId, key, type: 'issuance', amount,
        loanId: loan.id, day: loan.last_payment_day, moneyScale, occurredAt
      }),
      {
        sql: `UPDATE loans
                 SET status = 'active', approved_by = ?, approved_at = ?, rejected_at = NULL,
                     rate_apr_bps = ?, last_payment_day = ?, next_payment_day = ?
               WHERE id = ? AND status = 'pending'${approvalClaim ? ' AND approved_by = ?' : ''}`,
        params: approvalParams
      },
      {
        sql: `INSERT INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
              VALUES (?, ?, ?, 'approved', 'pending', 'active', ?, 'Loan approved and funded', ?, ?)`,
        params: [`event:${key}:approved`, loan.id, loan.season_id, amount, actorId, occurredAt]
      }
    ]
  });
  return { status: result.status, entryId: result.entryId ?? entry.id };
}

async function postPayment({ db, loan, payment, actorId, policy, occurredAt }) {
  const accounts = await cityAndBorrowerAccounts(db, loan.season_id, loan.borrower_type, loan.borrower_id);
  const { amount, principalAmount, interestAmount } = payment;
  const key = payment.idempotencyKey;
  const lines = [
    { accountId: accounts.treasury.id, description: 'Loan payment received', debit: amount, credit: 0 },
    { accountId: accounts.cash.id, description: 'Loan payment sent', debit: 0, credit: amount }
  ];
  if (principalAmount > 0) {
    lines.push(
      { accountId: accounts.liability.id, description: 'Principal repaid', debit: principalAmount, credit: 0 },
      { accountId: accounts.loanAsset.id, description: 'Central Bank loan receivable repaid', debit: 0, credit: principalAmount },
      { accountId: accounts.orbControl.id, description: 'Principal destroyed', debit: principalAmount, credit: 0 },
      { accountId: accounts.treasury.id, description: 'Principal returned to currency control', debit: 0, credit: principalAmount }
    );
  }
  if (interestAmount > 0) {
    lines.push(
      { accountId: accounts.interestExpense.id, description: 'Loan interest expense', debit: interestAmount, credit: 0 },
      { accountId: accounts.interestIncome.id, description: 'Central Bank interest income', debit: 0, credit: interestAmount }
    );
  }
  const entry = {
    id: `entry:${key}`,
    seasonId: loan.season_id,
    policyVersionId: policy.id,
    idempotencyKey: key,
    memo: `Loan payment for ${loan.borrower_id} on simulated day ${payment.day}`,
    occurredAt,
    metadata: {
      actorId, operation: 'loan_payment', entityType: loan.borrower_type, entityId: loan.borrower_id,
      requestIdentity: key, policyVersionId: policy.id
    },
    requestPayload: {
      operation: 'loan_payment', loanId: loan.id, day: payment.day, kind: payment.kind,
      amount, principal: principalAmount, interest: interestAmount
    },
    lines
  };
  const outstandingAfter = await outstandingPrincipal(db, loan.id) - principalAmount;
  const repaid = outstandingAfter === 0;
  const nextStatus = repaid ? (payment.kind === 'refinance' ? 'refinanced' : 'repaid') : 'active';
  const nextPaymentDay = payment.kind === 'scheduled' && !repaid
    ? payment.day + (payment.intervalDays ?? loan.payment_interval_days)
    : loan.next_payment_day;
  const lastPaymentDay = payment.day;
  const statements = [
    {
      sql: `INSERT INTO loan_payments
              (id, loan_id, season_id, day, kind, status, amount, principal_amount, interest_amount,
               idempotency_key, journal_entry_id, created_at, posted_at)
            VALUES (?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO UPDATE SET
              status = 'posted', journal_entry_id = excluded.journal_entry_id, posted_at = excluded.posted_at
            WHERE loan_payments.status = 'overdue'`,
      params: [
        `payment:${key}`, loan.id, loan.season_id, payment.day, payment.kind,
        amount, principalAmount, interestAmount, key, entry.id, occurredAt, occurredAt
      ]
    },
    {
      sql: `UPDATE loans
               SET status = ?, last_payment_day = ?, next_payment_day = ?, missed_payments = 0
             WHERE id = ?`,
      params: [nextStatus, lastPaymentDay, nextPaymentDay, loan.id]
    },
    {
      sql: `INSERT INTO loan_events
              (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
            VALUES (?, ?, ?, 'payment_posted', ?, ?, ?, 'Loan payment posted', ?, ?)`,
      params: [`event:${key}:posted`, loan.id, loan.season_id, loan.status, nextStatus, amount, actorId, occurredAt]
    }
  ];
  if (principalAmount > 0) {
    const moneyScale = await getMoneyScale(db, loan.season_id);
    statements.push(
      eventStatement({
        seasonId: loan.season_id, day: payment.day, key: `loan-destruction:${key}`, type: 'destruction', amount: principalAmount,
        entryId: entry.id, policyId: policy.id, debitAccountId: accounts.orbControl.id,
        creditAccountId: accounts.treasury.id, occurredAt
      }),
      auditStatement({
        seasonId: loan.season_id, actorId, key: `loan-destruction:${key}`, type: 'destruction', amount: principalAmount,
        loanId: loan.id, day: payment.day, moneyScale, occurredAt
      })
    );
  }
  const result = await postJournalEntry(db, entry, { additionalStatements: statements });
  return { status: result.status, entryId: result.entryId ?? entry.id, nextStatus };
}

export async function requestRefinancing({
  db, actor, seasonId, loanId, input = {}, idempotencyKey, occurredAt = nowIso()
}) {
  input = input ?? {};
  await requireTable(db, 'loans', '0022');
  const oldLoan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loanId, seasonId]);
  if (!oldLoan) throw operationError('Unknown loan', 404, 'not_found');
  await borrowerContext(db, actor, seasonId, oldLoan.borrower_type, oldLoan.borrower_id);
  if (!['active', 'overdue', 'defaulted'].includes(oldLoan.status)) {
    throw operationError('loan is not eligible for refinancing', 409, 'loan_not_open');
  }
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = scopedKey(seasonId, oldLoan.id, actor.id, 'loan-refinance', key);
  const hasBinding = await hasColumn(db, 'loans', 'resident_id');
  const rateType = input.rateType ?? oldLoan.rate_type;
  if (!['fixed', 'variable'].includes(rateType)) throw new RangeError('rateType must be fixed or variable');
  const termDays = input.termDays ?? oldLoan.term_days;
  const paymentIntervalDays = input.paymentIntervalDays ?? oldLoan.payment_interval_days;
  if (!Number.isSafeInteger(termDays) || !DEFAULT_TERM_DAYS.includes(termDays)) {
    throw new RangeError('Unsupported repayment period');
  }
  if (!Number.isSafeInteger(paymentIntervalDays) || paymentIntervalDays <= 0) {
    throw new RangeError('paymentIntervalDays must be a positive integer');
  }
  const outstanding = await outstandingPrincipal(db, oldLoan.id);
  if (outstanding <= 0) throw operationError('loan is already repaid', 409, 'loan_not_open');
  const existing = await db.get('SELECT * FROM loans WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.refinance_of_id !== oldLoan.id || existing.principal !== outstanding ||
        existing.rate_type !== rateType || existing.term_days !== termDays ||
        existing.payment_interval_days !== paymentIntervalDays ||
        (hasBinding && (existing.resident_id ?? null) !== (oldLoan.resident_id ?? null))) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...loanView(existing), duplicate: true };
  }
  const pending = await db.get("SELECT id FROM loans WHERE refinance_of_id = ? AND status = 'pending'", [oldLoan.id]);
  if (pending) throw operationError('refinance_already_requested', 409, 'refinance_already_requested');
  const day = await clockDay(db, seasonId);
  const loanIdNew = `loan:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  const hasAssessment = await hasColumn(db, 'loans', 'repayment_eligible');
  const policy = hasAssessment ? await currentPolicy(db, seasonId) : null;
  const rateAprBps = policy?.config.loanAprBps ?? oldLoan.rate_apr_bps;
  const assessment = hasAssessment
    ? await assessLoanRepayment({
        db, seasonId, borrowerType: oldLoan.borrower_type, borrowerId: oldLoan.borrower_id,
        residentId: oldLoan.resident_id ?? null,
        principal: outstanding, rateAprBps, rateType, termDays,
        paymentIntervalDays, policy,
        excludeLoanId: oldLoan.id, asOf: timestamp
      })
    : null;
  const row = {
    id: loanIdNew,
    season_id: seasonId,
    borrower_type: oldLoan.borrower_type,
    borrower_id: oldLoan.borrower_id,
    principal: outstanding,
    rate_apr_bps: 0,
    rate_type: rateType,
    term_days: termDays,
    payment_interval_days: paymentIntervalDays,
    next_payment_day: day + paymentIntervalDays,
    last_payment_day: day,
    status: 'pending',
    idempotency_key: scoped,
    refinance_of_id: oldLoan.id,
    created_at: timestamp
  };
  if (hasBinding) row.resident_id = oldLoan.resident_id ?? null;
  if (hasAssessment) {
    row.repayment_eligible = assessment.eligible ? 1 : 0;
    row.repayment_assessment_json = JSON.stringify(assessment);
    row.repayment_assessed_at = timestamp;
  }
  const columns = Object.keys(row);
  await db.batch([
    {
      sql: `INSERT INTO loans (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      params: columns.map((column) => row[column])
    },
    applicationEventStatement({
      loanId: loanIdNew, seasonId, actorId: actor.id, eventType: 'refinance_requested',
      amount: outstanding, note: 'Refinance application requested', occurredAt: timestamp
    })
  ]);
  return loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loanIdNew]));
}

async function postRefinancing({ db, oldLoan, newLoan, actorId, policy, day, occurredAt, approvalClaim = null }) {
  const outstanding = await outstandingPrincipal(db, oldLoan.id);
  if (outstanding <= 0 || outstanding !== newLoan.principal) {
    throw operationError('refinance_terms_changed', 409, 'refinance_terms_changed');
  }
  if (!['active', 'overdue', 'defaulted'].includes(oldLoan.status)) {
    throw operationError('loan is not eligible for refinancing', 409, 'loan_not_open');
  }
  if (await hasColumn(db, 'loans', 'resident_id') &&
      (oldLoan.resident_id ?? null) !== (newLoan.resident_id ?? null)) {
    throw operationError('refinance_terms_changed', 409, 'refinance_terms_changed');
  }
  const interest = interestForDays(
    outstanding, rateForLoan(oldLoan, policy), Math.max(0, day - oldLoan.last_payment_day)
  );
  const accounts = await cityAndBorrowerAccounts(db, oldLoan.season_id, oldLoan.borrower_type, oldLoan.borrower_id);
  const cashRow = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accounts.cash.id]);
  const available = cashRow ? cashRow.debit_total - cashRow.credit_total : 0;
  if (available < interest) {
    const error = new Error('insufficient_funds');
    error.status = 409;
    error.code = 'insufficient_funds';
    throw error;
  }
  const key = `loan-refinance:${oldLoan.id}:${newLoan.id}`;
  const lines = [
    // New loan issuance and disbursement.
    { accountId: accounts.treasury.id, description: 'Refinance loan issuance', debit: outstanding, credit: 0 },
    { accountId: accounts.orbControl.id, description: 'Refinance loan issuance', debit: 0, credit: outstanding },
    { accountId: accounts.cash.id, description: 'Refinance proceeds', debit: outstanding, credit: 0 },
    { accountId: accounts.treasury.id, description: 'Refinance disbursement', debit: 0, credit: outstanding },
    { accountId: accounts.loanAsset.id, description: 'New Central Bank loan receivable', debit: outstanding, credit: 0 },
    { accountId: accounts.liability.id, description: 'New borrower loan liability', debit: 0, credit: outstanding },
    // Old loan principal payoff and destruction.
    { accountId: accounts.treasury.id, description: 'Refinance old-loan payoff', debit: outstanding, credit: 0 },
    { accountId: accounts.cash.id, description: 'Refinance old-loan payment', debit: 0, credit: outstanding },
    { accountId: accounts.liability.id, description: 'Old borrower loan liability repaid', debit: outstanding, credit: 0 },
    { accountId: accounts.loanAsset.id, description: 'Old Central Bank loan receivable repaid', debit: 0, credit: outstanding },
    { accountId: accounts.orbControl.id, description: 'Old principal destroyed', debit: outstanding, credit: 0 },
    { accountId: accounts.treasury.id, description: 'Old principal returned to currency control', debit: 0, credit: outstanding }
  ];
  if (interest > 0) {
    lines.push(
      { accountId: accounts.treasury.id, description: 'Refinance accrued interest received', debit: interest, credit: 0 },
      { accountId: accounts.cash.id, description: 'Refinance accrued interest paid', debit: 0, credit: interest },
      { accountId: accounts.interestExpense.id, description: 'Refinance interest expense', debit: interest, credit: 0 },
      { accountId: accounts.interestIncome.id, description: 'Central Bank refinance interest income', debit: 0, credit: interest }
    );
  }
  const entry = {
    id: `entry:${key}`,
    seasonId: oldLoan.season_id,
    policyVersionId: policy.id,
    idempotencyKey: key,
    memo: `Refinance loan ${oldLoan.id} into ${newLoan.id}`,
    occurredAt,
    metadata: {
      actorId, operation: 'loan_refinance', entityType: oldLoan.borrower_type,
      entityId: oldLoan.borrower_id, requestIdentity: key, policyVersionId: policy.id
    },
    requestPayload: {
      operation: 'loan_refinance', oldLoanId: oldLoan.id, newLoanId: newLoan.id,
      day, principal: outstanding, interest, newPrincipal: outstanding
    },
    lines
  };
  const moneyScale = await getMoneyScale(db, oldLoan.season_id);
  const totalPayment = outstanding + interest;
  const approvalParams = [actorId, occurredAt, policy.config.loanAprBps ?? newLoan.rate_apr_bps,
    day, day + newLoan.payment_interval_days, newLoan.id];
  if (approvalClaim) approvalParams.push(approvalClaim);
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      {
        sql: `UPDATE loans
                 SET status = 'active', approved_by = ?, approved_at = ?, rejected_at = NULL,
                     rate_apr_bps = ?, last_payment_day = ?, next_payment_day = ?
               WHERE id = ? AND status = 'pending'${approvalClaim ? ' AND approved_by = ?' : ''}`,
        params: approvalParams
      },
      {
        sql: `UPDATE loans
                 SET status = 'refinanced', last_payment_day = ?, next_payment_day = ?, missed_payments = 0
               WHERE id = ? AND status IN ('active', 'overdue', 'defaulted')`,
        params: [day, day, oldLoan.id]
      },
      {
        sql: `INSERT INTO loan_payments
                (id, loan_id, season_id, day, kind, status, amount, principal_amount, interest_amount,
                 idempotency_key, journal_entry_id, created_at, posted_at)
              VALUES (?, ?, ?, ?, 'refinance', 'posted', ?, ?, ?, ?, ?, ?, ?)`,
        params: [`payment:${key}`, oldLoan.id, oldLoan.season_id, day, totalPayment,
          outstanding, interest, key, entry.id, occurredAt, occurredAt]
      },
      {
        sql: `INSERT INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
              VALUES (?, ?, ?, 'refinanced', ?, 'refinanced', ?, 'Old loan paid through refinancing', ?, ?)`,
        params: [`event:${key}:old`, oldLoan.id, oldLoan.season_id, oldLoan.status, totalPayment, actorId, occurredAt]
      },
      {
        sql: `INSERT INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
              VALUES (?, ?, ?, 'approved', 'pending', 'active', ?, 'Refinance loan approved and funded', ?, ?)`,
        params: [`event:${key}:new`, newLoan.id, newLoan.season_id, outstanding, actorId, occurredAt]
      },
      eventStatement({
        seasonId: oldLoan.season_id, day, key: `loan-origination:${newLoan.id}`, type: 'issuance', amount: outstanding,
        entryId: entry.id, policyId: policy.id, debitAccountId: accounts.treasury.id,
        creditAccountId: accounts.orbControl.id, occurredAt
      }),
      auditStatement({
        seasonId: oldLoan.season_id, actorId, key: `loan-origination:${newLoan.id}`, type: 'issuance', amount: outstanding,
        loanId: newLoan.id, day, moneyScale, occurredAt
      }),
      eventStatement({
        seasonId: oldLoan.season_id, day, key: `loan-destruction:${key}`, type: 'destruction', amount: outstanding,
        entryId: entry.id, policyId: policy.id, debitAccountId: accounts.orbControl.id,
        creditAccountId: accounts.treasury.id, occurredAt
      }),
      auditStatement({
        seasonId: oldLoan.season_id, actorId, key: `loan-destruction:${key}`, type: 'destruction', amount: outstanding,
        loanId: oldLoan.id, day, moneyScale, occurredAt
      })
    ]
  });
  return { status: result.status, entryId: result.entryId ?? entry.id, nextStatus: 'refinanced' };
}

async function recordMissedPayment({ db, loan, payment, policy, occurredAt }) {
  const existing = await db.get('SELECT status FROM loan_payments WHERE idempotency_key = ?', [payment.idempotencyKey]);
  if (existing) return { status: 'duplicate' };
  const missed = loan.missed_payments + 1;
  const status = missed >= 3 ? 'defaulted' : 'overdue';
  const key = payment.idempotencyKey;
  await db.batch([
    {
      sql: `INSERT INTO loan_payments
              (id, loan_id, season_id, day, kind, status, amount, principal_amount, interest_amount,
               idempotency_key, created_at)
            VALUES (?, ?, ?, ?, 'scheduled', 'overdue', ?, ?, ?, ?, ?)`,
      params: [`payment:${key}`, loan.id, loan.season_id, payment.day, payment.amount, payment.principalAmount, payment.interestAmount, key, occurredAt]
    },
    {
      sql: `UPDATE loans SET status = ?, missed_payments = ? WHERE id = ?`,
      params: [status, missed, loan.id]
    },
    {
      sql: `INSERT INTO loan_events
              (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
            VALUES (?, ?, ?, 'payment_overdue', ?, ?, ?, 'Scheduled payment could not be funded; no late fee added', 'system', ?)`,
      params: [`event:${key}:overdue`, loan.id, loan.season_id, loan.status, status, payment.amount, occurredAt]
    }
  ]);
  return { status: 'overdue', loanStatus: status };
}

export async function applyForLoan({
  db, actor, seasonId, input, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  await requireTable(db, 'loans', '0022');
  input = input ?? {};
  const borrowerType = input.borrowerType ?? 'resident';
  const subject = await requireEconomicSubject(db, actor, seasonId);
  const borrowerId = borrowerType === 'business' ? input.ventureId : subject.ownerId;
  await borrowerContext(db, actor, seasonId, borrowerType, borrowerId);
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  const principal = orbAmountToStorage(input?.principal, moneyScale, { inputMoneyScale, allowZero: false });
  const rateType = input?.rateType ?? 'fixed';
  if (!['fixed', 'variable'].includes(rateType)) throw new RangeError('rateType must be fixed or variable');
  const termDays = input?.termDays ?? 90;
  const paymentIntervalDays = input?.paymentIntervalDays ?? DEFAULT_PAYMENT_INTERVAL_DAYS;
  if (!Number.isSafeInteger(termDays) || !DEFAULT_TERM_DAYS.includes(termDays)) throw new RangeError('Unsupported repayment period');
  if (!Number.isSafeInteger(paymentIntervalDays) || paymentIntervalDays <= 0) throw new RangeError('paymentIntervalDays must be a positive integer');
  const scoped = scopedKey(seasonId, borrowerId, actor.id, 'loan-application', key);
  const existing = await db.get('SELECT * FROM loans WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    const hasBinding = await hasColumn(db, 'loans', 'resident_id');
    const sameSubject = !hasBinding || (existing.resident_id ?? null) === (subject.subjectResidentId ?? null);
    if (!sameSubject || existing.borrower_id !== borrowerId || existing.principal !== principal || existing.rate_type !== rateType || existing.term_days !== termDays || existing.payment_interval_days !== paymentIntervalDays) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...loanView(existing), duplicate: true };
  }
  const day = await clockDay(db, seasonId);
  const loanId = `loan:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  const hasBinding = await hasColumn(db, 'loans', 'resident_id');
  const hasAssessment = await hasColumn(db, 'loans', 'repayment_eligible');
  const policy = hasAssessment ? await currentPolicy(db, seasonId) : null;
  const rateAprBps = policy?.config.loanAprBps ?? 500;
  const assessment = hasAssessment
    ? await assessLoanRepayment({
        db, seasonId, borrowerType, borrowerId,
        residentId: subject.subjectResidentId ?? null,
        principal, rateAprBps, rateType, termDays,
        paymentIntervalDays, policy, asOf: timestamp
      })
    : null;
  const row = {
    id: loanId,
    season_id: seasonId,
    borrower_type: borrowerType,
    borrower_id: borrowerId,
    principal,
    rate_apr_bps: 0,
    rate_type: rateType,
    term_days: termDays,
    payment_interval_days: paymentIntervalDays,
    next_payment_day: day + paymentIntervalDays,
    last_payment_day: day,
    status: 'pending',
    idempotency_key: scoped,
    created_at: timestamp
  };
  if (hasBinding) row.resident_id = subject.subjectResidentId ?? null;
  if (hasAssessment) {
    row.repayment_eligible = assessment.eligible ? 1 : 0;
    row.repayment_assessment_json = JSON.stringify(assessment);
    row.repayment_assessed_at = timestamp;
  }
  const columns = Object.keys(row);
  await db.batch([
    {
      sql: `INSERT INTO loans (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      params: columns.map((column) => row[column])
    },
    applicationEventStatement({
      loanId, seasonId, actorId: actor.id, eventType: 'application_requested',
      amount: principal, note: 'Loan application requested', occurredAt: timestamp
    })
  ]);
  return loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loanId]));
}

export async function listLoans({ db, actor, seasonId }) {
  await requireTable(db, 'loans', '0022');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  const leadershipView = LEADERSHIP_ROLES.has(membership.role);
  let rows = leadershipView
    ? await db.all('SELECT * FROM loans WHERE season_id = ? ORDER BY created_at, id', [seasonId])
    : await db.all('SELECT * FROM loans WHERE season_id = ? ORDER BY created_at, id', [seasonId]);
  if (!leadershipView) {
    const owned = await db.all('SELECT venture_id FROM venture_owners WHERE member_id = ?', [actor.id]);
    const ventureIds = new Set(owned.map((row) => row.venture_id));
    const assignments = await hasTable(db, 'resident_assignments')
      ? await db.all('SELECT resident_id FROM resident_assignments WHERE season_id = ? AND member_id = ?', [seasonId, actor.id])
      : [];
    const residentIds = new Set(assignments.map((row) => row.resident_id));
    const hasBinding = await hasColumn(db, 'loans', 'resident_id');
    rows = rows.filter((row) => {
      const boundResident = hasBinding && row.resident_id && residentIds.has(row.resident_id);
      const legacyResident = row.borrower_type === 'resident' && row.borrower_id === actor.id;
      const ownedBusiness = row.borrower_type === 'business' && ventureIds.has(row.borrower_id);
      return row.borrower_id === actor.id || legacyResident || boundResident || ownedBusiness;
    });
  }
  const result = [];
  const hasAdjustments = await hasTable(db, 'loan_adjustments');
  for (const row of rows) {
    const adjustments = hasAdjustments
      ? await db.all('SELECT * FROM loan_adjustments WHERE loan_id = ? ORDER BY created_at, id', [row.id])
      : [];
    result.push({
      ...loanView(row, await outstandingPrincipal(db, row.id)),
      adjustments: adjustments.map(adjustmentView)
    });
  }
  return result;
}

// Reserve an approval and check the borrower limit in one atomic D1 batch.
// Pending rows with a reservation are counted just like open loans. A pending
// refinance reservation replaces its old loan in the aggregate, avoiding both
// double-counting and a race between two different applications.
function approvalClaimStatement({ loan, limit, claimToken, timestamp }) {
  return {
    sql: `UPDATE loans
             SET approved_by = ?, approved_at = ?
           WHERE id = ? AND season_id = ? AND status = 'pending'
             AND approved_by IS NULL
             AND ? + COALESCE((
               SELECT SUM(
                 CASE WHEN l.status = 'pending' THEN l.principal
                      ELSE MAX(l.principal - COALESCE(p.paid, 0), 0)
                 END
               )
               FROM loans l
               LEFT JOIN (
                 SELECT loan_id, SUM(principal_amount) AS paid
                 FROM loan_payments WHERE status = 'posted' GROUP BY loan_id
               ) p ON p.loan_id = l.id
               WHERE l.season_id = ? AND l.borrower_type = ? AND l.borrower_id = ?
                 AND l.id NOT IN (?, ?)
                 AND (l.status IN ('active', 'overdue', 'defaulted')
                      OR (l.status = 'pending' AND l.approved_by IS NOT NULL))
                 AND NOT EXISTS (
                   SELECT 1 FROM loans r
                   WHERE r.refinance_of_id = l.id
                     AND r.status = 'pending' AND r.approved_by IS NOT NULL
                 )
             ), 0) <= ?
             AND (
               ? IS NULL OR (
                 EXISTS (
                   SELECT 1 FROM loans old_loan
                   WHERE old_loan.id = ? AND old_loan.season_id = ?
                     AND old_loan.status IN ('active', 'overdue', 'defaulted')
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM loans other_loan
                   WHERE other_loan.refinance_of_id = ? AND other_loan.id <> ?
                     AND other_loan.status = 'pending' AND other_loan.approved_by IS NOT NULL
                 )
               )
             )`,
    params: [
      claimToken, timestamp, loan.id, loan.season_id, loan.principal,
      loan.season_id, loan.borrower_type, loan.borrower_id,
      loan.id, loan.refinance_of_id ?? '', limit,
      loan.refinance_of_id ?? null, loan.refinance_of_id ?? null, loan.season_id,
      loan.refinance_of_id ?? null, loan.id
    ]
  };
}

async function releaseApprovalClaim(db, loanId, claimToken) {
  await db.batch([{
    sql: `UPDATE loans SET approved_by = NULL, approved_at = NULL
           WHERE id = ? AND status = 'pending' AND approved_by = ?`,
    params: [loanId, claimToken]
  }]);
}

async function refinanceClaimConflict(db, loan) {
  if (!loan.refinance_of_id) return null;
  const oldLoan = await db.get('SELECT status FROM loans WHERE id = ? AND season_id = ?', [loan.refinance_of_id, loan.season_id]);
  if (!oldLoan) return operationError('Unknown loan', 404, 'not_found');
  if (!['active', 'overdue', 'defaulted'].includes(oldLoan.status)) {
    return operationError('loan is not eligible for refinancing', 409, 'loan_not_open');
  }
  const other = await db.get(
    `SELECT id FROM loans
      WHERE refinance_of_id = ? AND id <> ? AND status = 'pending' AND approved_by IS NOT NULL
      LIMIT 1`,
    [loan.refinance_of_id, loan.id]
  );
  return other ? operationError('refinance_already_requested', 409, 'refinance_already_requested') : null;
}

export async function reviewLoanApplication({
  db, actor, applicationId, seasonId, decision, reviewNote = null, occurredAt = nowIso()
}) {
  await requireTable(db, 'loans', '0022');
  const membership = await leadership(db, actor, seasonId);
  requiredString(applicationId, 'applicationId');
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  const loan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [applicationId, seasonId]);
  if (!loan) throw operationError('Unknown loan application', 404, 'not_found');
  if (loan.status === 'active' || loan.status === 'overdue' || loan.status === 'defaulted') return { ...loanView(loan), duplicate: true };
  if (loan.status === 'rejected') throw operationError('application_already_rejected', 409, 'application_already_rejected');
  if (loan.status !== 'pending') {
    throw operationError('loan application is not pending', 409, 'application_not_pending');
  }
  const timestamp = validTimestamp(occurredAt);
  if (decision === 'reject') {
    await db.batch([
      {
        sql: `UPDATE loans SET status = 'rejected', rejection_note = ?, rejected_at = ?
               WHERE id = ? AND status = 'pending' AND approved_by IS NULL`,
        params: [reviewNote, timestamp, loan.id]
      },
      {
        sql: `INSERT OR IGNORE INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, note, actor_id, created_at)
              SELECT ?, ?, ?, 'rejected', 'pending', 'rejected', ?, ?, ?
              FROM loans WHERE id = ? AND status = 'rejected'`,
        params: [`event:${loan.id}:rejected`, loan.id, seasonId, reviewNote ?? '', actor.id, timestamp, loan.id]
      }
    ]);
    const rejected = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loan.id, seasonId]);
    if (rejected?.status !== 'rejected') {
      throw operationError('loan application is not pending', 409, 'application_not_pending');
    }
    return loanView(rejected);
  }

  await requireActiveSeason(db, seasonId);
  // Revalidate before reserving, then again after the atomic reservation so
  // a membership/assignment/ownership change cannot slip between the checks.
  await revalidateApprovalBorrower(db, loan);
  const policy = await currentPolicy(db, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const configuredLimit = loan.borrower_type === 'business'
    ? policy.config.maxBusinessLoan
    : policy.config.maxResidentLoan;
  const limit = configuredLimit === undefined || configuredLimit === null
    ? orbAmountToStorage(loan.borrower_type === 'business' ? DEFAULT_BUSINESS_LIMIT_ORBS : DEFAULT_RESIDENT_LIMIT_ORBS, moneyScale, { inputMoneyScale: 'orbs', allowZero: false })
    : orbAmountToStorage(configuredLimit, moneyScale, { inputMoneyScale: 'storage', allowZero: false });
  const hasAssessment = await hasColumn(db, 'loans', 'repayment_eligible');
  const assessmentRate = policy.config.loanAprBps ?? loan.rate_apr_bps ?? 500;
  const applicationAssessment = hasAssessment
    ? await assessLoanRepayment({
        db, seasonId, borrowerType: loan.borrower_type, borrowerId: loan.borrower_id,
        residentId: loan.resident_id ?? null, principal: loan.principal,
        rateAprBps: assessmentRate, rateType: loan.rate_type, termDays: loan.term_days,
        paymentIntervalDays: loan.payment_interval_days, policy,
        excludeLoanId: loan.refinance_of_id ?? null, asOf: timestamp
      })
    : null;
  if (applicationAssessment && !applicationAssessment.eligible) {
    throw operationError('repayment capacity is insufficient', 409, 'repayment_unaffordable');
  }
  const approvalDay = await clockDay(db, seasonId);
  const claimToken = `loan-approval:${crypto.randomUUID()}`;
  let claimed;
  try {
    await db.batch([approvalClaimStatement({ loan, limit, claimToken, timestamp })]);
    claimed = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loan.id, seasonId]);
  } catch (error) {
    await releaseApprovalClaim(db, loan.id, claimToken).catch(() => {});
    throw error;
  }
  if (!claimed || claimed.status !== 'pending' || claimed.approved_by !== claimToken) {
    if (claimed?.status === 'pending' && !claimed.approved_by) {
      const refinanceConflict = await refinanceClaimConflict(db, loan);
      if (refinanceConflict) throw refinanceConflict;
      throw operationError('borrowing_limit_exceeded', 409, 'borrowing_limit_exceeded');
    }
    if (claimed?.status === 'pending') {
      throw operationError('application approval is already in progress', 409, 'application_approval_in_progress');
    }
    throw operationError('loan application is not pending', 409, 'application_not_pending');
  }

  try {
    await revalidateApprovalBorrower(db, claimed);
    if (hasAssessment) {
      const approvalAssessment = await assessLoanRepayment({
        db, seasonId, borrowerType: claimed.borrower_type, borrowerId: claimed.borrower_id,
        residentId: claimed.resident_id ?? null, principal: claimed.principal,
        rateAprBps: assessmentRate, rateType: claimed.rate_type, termDays: claimed.term_days,
        paymentIntervalDays: claimed.payment_interval_days, policy,
        excludeLoanId: claimed.refinance_of_id ?? null, asOf: timestamp
      });
      if (!approvalAssessment.eligible) {
        throw operationError('repayment capacity is insufficient', 409, 'repayment_unaffordable');
      }
      await db.batch([{
        sql: `UPDATE loans SET repayment_eligible = ?, repayment_assessment_json = ?, repayment_assessed_at = ?
               WHERE id = ? AND status = 'pending' AND approved_by = ?`,
        params: [1, JSON.stringify(approvalAssessment), timestamp, claimed.id, claimToken]
      }]);
    }
    if (claimed.refinance_of_id) {
      const oldLoan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [claimed.refinance_of_id, seasonId]);
      if (!oldLoan) throw operationError('Unknown loan', 404, 'not_found');
      const funded = await postRefinancing({
        db, oldLoan, newLoan: claimed, actorId: membership.member_id, policy,
        day: approvalDay, occurredAt: timestamp, approvalClaim: claimToken
      });
      return {
        ...loanView(await db.get('SELECT * FROM loans WHERE id = ?', [claimed.id])),
        oldLoan: loanView(await db.get('SELECT * FROM loans WHERE id = ?', [oldLoan.id])),
        operationStatus: funded.status,
        entryId: funded.entryId
      };
    }
    const rate = policy.config.loanAprBps ?? 500;
    const funded = await postOrigination({
      db,
      loan: {
        ...claimed,
        rate_apr_bps: rate,
        last_payment_day: approvalDay,
        next_payment_day: approvalDay + claimed.payment_interval_days
      },
      actorId: membership.member_id,
      policy,
      occurredAt: timestamp,
      approvalClaim: claimToken
    });
    return {
      ...loanView(await db.get('SELECT * FROM loans WHERE id = ?', [claimed.id])),
      operationStatus: funded.status,
      entryId: funded.entryId
    };
  } catch (error) {
    // A failed eligibility check or journal posting must not leave a pending
    // loan permanently reserved or count it against a later approval.
    await releaseApprovalClaim(db, claimed.id, claimToken).catch(() => {});
    throw error;
  }
}

export async function makeLoanPayment({
  db, actor, loanId, seasonId, amount, day = null, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  await requireTable(db, 'loan_payments', '0022');
  const loan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loanId, seasonId]);
  if (!loan) throw operationError('Unknown loan', 404, 'not_found');
  await borrowerContext(db, actor, seasonId, loan.borrower_type, loan.borrower_id);
  if (!['active', 'overdue'].includes(loan.status)) throw operationError('loan is not open for payments', 409, 'loan_not_open');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const scoped = scopedKey(seasonId, loanId, actor.id, 'loan-payment', key);
  const existing = await db.get('SELECT * FROM loan_payments WHERE idempotency_key = ?', [scoped]);
  if (existing) return { ...loanView(loan), duplicate: true, payment: existing };
  const moneyScale = await getMoneyScale(db, seasonId);
  const quantity = orbAmountToStorage(amount, moneyScale, { inputMoneyScale, allowZero: false });
  const paymentDay = day ?? await clockDay(db, seasonId);
  if (!Number.isSafeInteger(paymentDay) || paymentDay <= 0) throw new RangeError('day must be a positive integer');
  const outstanding = await outstandingPrincipal(db, loan.id);
  if (outstanding <= 0) throw operationError('loan is already repaid', 409, 'loan_not_open');
  const policy = await currentPolicy(db, seasonId);
  const interest = interestForDays(outstanding, rateForLoan(loan, policy), Math.max(0, paymentDay - loan.last_payment_day));
  const maximum = outstanding + interest;
  if (quantity > maximum) throw new RangeError('Payment exceeds outstanding principal and accrued interest');
  const interestAmount = Math.min(quantity, interest);
  const principalAmount = quantity - interestAmount;
  const early = quantity === maximum;
  const timestamp = validTimestamp(occurredAt);
  const payment = {
    idempotencyKey: scoped, day: paymentDay, kind: early ? 'early' : 'additional', amount: quantity,
    principalAmount, interestAmount
  };
  const result = await postPayment({ db, loan, payment, actorId: actor.id, policy, occurredAt: timestamp });
  return { ...result, payment: { ...payment, status: result.status } };
}

const AUTO_PAYMENT_REDUCTION_BPS = 2500;
const AUTO_EXTENSION_DAYS = 90;
const AUTO_PAUSE_DAYS = 7;
const MAX_PAUSE_DAYS = 360;

function atLeastRatio(value, reference, numerator, denominator = 10000) {
  return BigInt(value) * BigInt(denominator) >= BigInt(reference) * BigInt(numerator);
}

function adjustmentView(row) {
  if (!row) return null;
  return {
    adjustmentId: row.id,
    loanId: row.loan_id,
    adjustmentType: row.adjustment_type,
    amount: row.amount,
    termDays: row.term_days,
    pauseDays: row.pause_days,
    pauseUntilDay: row.pause_until_day,
    effectiveDay: row.effective_day,
    status: row.status,
    automatic: row.automatic === 1,
    reason: row.reason,
    reviewNote: row.review_note ?? null,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null
  };
}

function scheduledPrincipalForLoan(loan, outstanding, termDays = loan.term_days, override = null) {
  if (override !== null && override !== undefined) return Math.min(outstanding, override);
  const paymentCount = Math.max(1, Math.ceil(termDays / loan.payment_interval_days));
  return Math.min(outstanding, Math.max(1, Math.floor(loan.principal / paymentCount)));
}

function adjustmentScheduleStatements({ loan, adjustment, actorId, occurredAt }) {
  const nextPaymentDay = adjustment.adjustment_type === 'pause'
    ? adjustment.pause_until_day + 1
    : adjustment.effective_day + loan.payment_interval_days;
  return [
    {
      sql: `UPDATE loans SET next_payment_day = ?
             WHERE id = ? AND status IN ('active', 'overdue', 'defaulted')`,
      params: [nextPaymentDay, loan.id]
    },
    {
      sql: `INSERT INTO loan_events
              (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
            VALUES (?, ?, ?, 'adjustment_approved', ?, ?, ?, ?, ?, ?)`,
      params: [`event:${adjustment.id}:approved`, loan.id, loan.season_id, loan.status, loan.status,
        adjustment.amount, `Approved ${adjustment.adjustment_type}; future schedule only`, actorId, occurredAt]
    }
  ];
}

export async function requestLoanAdjustment({
  db, actor, seasonId, loanId, input = {}, idempotencyKey, inputMoneyScale = 'orbs', occurredAt = nowIso()
}) {
  input = input ?? {};
  await requireTable(db, 'loan_adjustments', '0025');
  const loan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loanId, seasonId]);
  if (!loan) throw operationError('Unknown loan', 404, 'not_found');
  await borrowerContext(db, actor, seasonId, loan.borrower_type, loan.borrower_id);
  if (!['active', 'overdue', 'defaulted'].includes(loan.status)) {
    throw operationError('loan is not open for adjustments', 409, 'loan_not_open');
  }
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const reason = requiredString(input.reason, 'reason', 2000);
  const type = input.adjustmentType;
  if (!['reduce_payment', 'extend_term', 'pause'].includes(type)) throw new RangeError('Unsupported adjustment type');
  const scoped = scopedKey(seasonId, loan.id, actor.id, 'loan-adjustment', key);
  const moneyScale = await getMoneyScale(db, seasonId);
  const day = await clockDay(db, seasonId);
  let amount = null;
  let termDays = null;
  let pauseDays = null;
  let pauseUntilDay = null;
  let automatic = false;
  if (type === 'reduce_payment') {
    amount = orbAmountToStorage(input.amount, moneyScale, { inputMoneyScale, allowZero: false });
    const outstanding = await outstandingPrincipal(db, loan.id);
    const scheduled = scheduledPrincipalForLoan(loan, outstanding);
    if (amount >= scheduled) throw new RangeError('Requested payment must be smaller than the scheduled principal');
    // Larger reductions remain requestable for leadership; only the
    // automatic-approval decision uses this configurable threshold.
    automatic = atLeastRatio(amount, scheduled, 10000 - AUTO_PAYMENT_REDUCTION_BPS);
  } else if (type === 'extend_term') {
    termDays = input.termDays;
    if (!Number.isSafeInteger(termDays) || !DEFAULT_TERM_DAYS.includes(termDays) || termDays <= loan.term_days) {
      throw new RangeError('Requested term must be a longer eligible repayment period');
    }
    automatic = termDays - loan.term_days <= AUTO_EXTENSION_DAYS;
  } else {
    pauseDays = input.pauseDays;
    if (!Number.isSafeInteger(pauseDays) || pauseDays <= 0 || pauseDays > MAX_PAUSE_DAYS) {
      throw new RangeError('pauseDays must be a positive integer no greater than 360');
    }
    pauseUntilDay = day + pauseDays;
    automatic = pauseDays <= AUTO_PAUSE_DAYS;
  }
  const existing = await db.get('SELECT * FROM loan_adjustments WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.adjustment_type !== type || existing.amount !== amount || existing.term_days !== termDays ||
        existing.pause_days !== pauseDays || existing.reason !== reason) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...adjustmentView(existing), duplicate: true };
  }
  const adjustmentId = `adjustment:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  const status = automatic ? 'approved' : 'pending';
  const statements = [
    {
      sql: `INSERT INTO loan_adjustments
              (id, loan_id, season_id, requested_by, adjustment_type, amount, term_days, pause_days,
               pause_until_day, effective_day, status, automatic, reason, idempotency_key, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [adjustmentId, loan.id, seasonId, actor.id, type, amount, termDays, pauseDays,
        pauseUntilDay, day, status, automatic ? 1 : 0, reason, scoped, timestamp]
    },
    {
      sql: `INSERT INTO loan_events
              (id, loan_id, season_id, event_type, from_status, to_status, amount, note, actor_id, created_at)
            VALUES (?, ?, ?, 'adjustment_requested', ?, ?, ?, ?, ?, ?)`,
      params: [`event:${adjustmentId}:requested`, loan.id, seasonId, loan.status, loan.status, amount, reason, actor.id, timestamp]
    }
  ];
  if (automatic) {
    statements.push(...adjustmentScheduleStatements({
      loan, adjustment: { id: adjustmentId, adjustment_type: type, amount, pause_until_day: pauseUntilDay, effective_day: day },
      actorId: actor.id, occurredAt: timestamp
    }));
  }
  await db.batch(statements);
  return {
    ...adjustmentView(await db.get('SELECT * FROM loan_adjustments WHERE id = ?', [adjustmentId])),
    loan: loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loan.id]))
  };
}

export async function reviewLoanAdjustment({
  db, actor, seasonId, adjustmentId, decision, reviewNote = null, occurredAt = nowIso()
}) {
  await requireTable(db, 'loan_adjustments', '0025');
  const membership = await leadership(db, actor, seasonId);
  requiredString(adjustmentId, 'adjustmentId');
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  const adjustment = await db.get('SELECT * FROM loan_adjustments WHERE id = ? AND season_id = ?', [adjustmentId, seasonId]);
  if (!adjustment) throw operationError('Unknown loan adjustment', 404, 'not_found');
  if (adjustment.status === 'approved') return { ...adjustmentView(adjustment), duplicate: true };
  if (adjustment.status === 'rejected') throw operationError('adjustment_already_rejected', 409, 'adjustment_already_rejected');
  const loan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [adjustment.loan_id, seasonId]);
  if (!loan) throw operationError('Unknown loan', 404, 'not_found');
  if (!['active', 'overdue', 'defaulted'].includes(loan.status)) {
    throw operationError('loan is not open for adjustments', 409, 'loan_not_open');
  }
  const timestamp = validTimestamp(occurredAt);
  if (decision === 'reject') {
    await db.batch([
      {
        sql: 'UPDATE loan_adjustments SET status = \'rejected\', review_note = ?, reviewed_at = ? WHERE id = ? AND status = \'pending\'',
        params: [reviewNote, timestamp, adjustment.id]
      },
      {
        sql: `INSERT INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, note, actor_id, created_at)
              VALUES (?, ?, ?, 'adjustment_rejected', 'pending', 'rejected', ?, ?, ?)`,
        params: [`event:${adjustment.id}:rejected`, loan.id, seasonId, reviewNote ?? '', membership.member_id, timestamp]
      }
    ]);
    return adjustmentView(await db.get('SELECT * FROM loan_adjustments WHERE id = ?', [adjustment.id]));
  }
  await db.batch([
    {
      sql: 'UPDATE loan_adjustments SET status = \'approved\', review_note = ?, reviewed_at = ? WHERE id = ? AND status = \'pending\'',
      params: [reviewNote, timestamp, adjustment.id]
    },
    ...adjustmentScheduleStatements({ loan, adjustment, actorId: membership.member_id, occurredAt: timestamp })
  ]);
  return {
    ...adjustmentView(await db.get('SELECT * FROM loan_adjustments WHERE id = ?', [adjustment.id])),
    loan: loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loan.id]))
  };
}

async function effectiveAdjustmentTerms(db, loan, day) {
  if (!await hasTable(db, 'loan_adjustments')) {
    return { scheduledPrincipal: null, termDays: loan.term_days, pauseUntilDay: 0 };
  }
  const rows = await db.all(
    "SELECT * FROM loan_adjustments WHERE loan_id = ? AND status = 'approved' AND effective_day <= ? ORDER BY effective_day, created_at, id",
    [loan.id, day]
  );
  let scheduledPrincipal = null;
  let termDays = loan.term_days;
  let pauseUntilDay = 0;
  for (const row of rows) {
    if (row.amount !== null) scheduledPrincipal = row.amount;
    if (row.term_days !== null) termDays = row.term_days;
    if (row.pause_until_day !== null) pauseUntilDay = Math.max(pauseUntilDay, row.pause_until_day);
  }
  return { scheduledPrincipal, termDays, pauseUntilDay };
}

async function processScheduledLoan({ db, loan, day, policy, occurredAt }) {
  const idempotencyKey = `loan-scheduled:${loan.id}:${day}`;
  const existing = await db.get(
    'SELECT * FROM loan_payments WHERE idempotency_key = ? AND loan_id = ?',
    [idempotencyKey, loan.id]
  );
  if (existing?.status === 'posted') return { status: 'duplicate' };
  if (existing && existing.status !== 'overdue') return { status: 'duplicate' };

  const outstanding = await outstandingPrincipal(db, loan.id);
  if (outstanding <= 0) return { status: 'skipped' };
  const terms = await effectiveAdjustmentTerms(db, loan, day);
  if (terms.pauseUntilDay >= day) return { status: 'skipped' };

  let payment;
  if (existing?.status === 'overdue') {
    // The overdue row is immutable financial evidence. In particular, do not
    // recalculate interest from a newer variable-rate policy on retry.
    payment = {
      idempotencyKey: existing.idempotency_key,
      day: existing.day,
      kind: existing.kind,
      amount: existing.amount,
      principalAmount: existing.principal_amount,
      interestAmount: existing.interest_amount,
      intervalDays: loan.payment_interval_days
    };
    if (payment.principalAmount > outstanding) {
      throw operationError('stored payment exceeds outstanding principal', 409, 'loan_payment_conflict');
    }
  } else {
    const scheduledPrincipal = scheduledPrincipalForLoan(
      loan, outstanding, terms.termDays, terms.scheduledPrincipal
    );
    const interest = interestForDays(outstanding, rateForLoan(loan, policy), Math.max(0, day - loan.last_payment_day));
    payment = {
      idempotencyKey,
      day,
      kind: 'scheduled',
      amount: scheduledPrincipal + interest,
      principalAmount: scheduledPrincipal,
      interestAmount: interest,
      intervalDays: loan.payment_interval_days
    };
  }
  const accounts = await cityAndBorrowerAccounts(db, loan.season_id, loan.borrower_type, loan.borrower_id);
  const cashRow = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [accounts.cash.id]);
  const available = cashRow ? cashRow.debit_total - cashRow.credit_total : 0;
  if (available < payment.amount) {
    return recordMissedPayment({ db, loan, payment, policy, occurredAt });
  }
  return postPayment({ db, loan, payment, actorId: 'system', policy, occurredAt });
}

export async function processLoanDay({ db, seasonId, day, occurredAt, policy: suppliedPolicy = null }) {
  if (!await hasTable(db, 'loans')) return { skipped: true, posted: 0, overdue: 0, errors: [] };
  const policy = suppliedPolicy ? parsePolicy(suppliedPolicy) : await currentPolicy(db, seasonId);
  const loans = await db.all(
    "SELECT * FROM loans WHERE season_id = ? AND status IN ('active', 'overdue', 'defaulted') AND next_payment_day <= ? ORDER BY next_payment_day, id",
    [seasonId, day]
  );
  let posted = 0;
  let overdue = 0;
  const errors = [];
  for (const loan of loans) {
    try {
      const result = await processScheduledLoan({ db, loan, day: loan.next_payment_day, policy, occurredAt });
      if (result.status === 'posted') posted += 1;
      if (result.status === 'overdue') overdue += 1;
    } catch (error) {
      errors.push({ loanId: loan.id, error: error?.message ?? 'loan_processing_failed' });
    }
  }
  return { posted, overdue, errors };
}
