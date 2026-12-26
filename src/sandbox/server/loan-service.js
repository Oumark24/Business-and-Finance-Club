// Resident and business lending on the shared immutable ledger.
// Applications are inert until leadership approval. Origination and repayment
// post balanced entries through the existing journal, supply, and audit model.

import { orbAmountToStorage } from '../domain/money-conversion.js';
import { stewardDetailToOrbs } from '../domain/evidence-money.js';
import { requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';
import { getMoneyScale } from './money-scale.js';
import { postJournalEntry } from './ledger-service.js';
import { getVenture } from './venture-service.js';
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
  return await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId])?.last_completed_day ?? 0;
}

function loanView(row, outstanding = null) {
  if (!row) return null;
  return {
    loanId: row.id,
    seasonId: row.season_id,
    borrowerType: row.borrower_type,
    borrowerId: row.borrower_id,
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
    rejectedAt: row.rejected_at ?? null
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

async function borrowerContext(db, actor, seasonId, borrowerType, borrowerId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw operationError('forbidden: active school membership required', 403, 'forbidden');
  if (borrowerType === 'resident') {
    if (borrowerId !== actor.id) throw operationError('forbidden: residents can borrow only for themselves', 403, 'forbidden');
    return membership;
  }
  if (borrowerType !== 'business') throw new RangeError('borrowerType must be resident or business');
  const venture = await getVenture(db, borrowerId, seasonId);
  if (venture.status !== 'active') throw operationError('venture is not active', 409, 'venture_not_active');
  const owner = await db.get('SELECT 1 FROM venture_owners WHERE venture_id = ? AND member_id = ?', [borrowerId, actor.id]);
  if (!owner) throw operationError('forbidden: only the authorized business owner can borrow', 403, 'forbidden');
  return membership;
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
  const cash = await ensureAccount(db, {
    ...base, code: borrowerType === 'resident' ? 'member-cash' : 'cash',
    name: borrowerType === 'resident' ? 'Member Cash' : 'Venture Cash', category: 'asset', statementGroup: 'cash'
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

function interestForDays(principal, aprBps, days) {
  if (principal <= 0 || aprBps <= 0 || days <= 0) return 0;
  const value = (BigInt(principal) * BigInt(aprBps) * BigInt(days)) / (10000n * 365n);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('interest calculation exceeds safe integer range');
  return Number(value);
}

function rateForLoan(loan, policy) {
  return loan.rate_type === 'variable' ? (policy.config.loanAprBps ?? loan.rate_apr_bps) : loan.rate_apr_bps;
}

async function postOrigination({ db, loan, actorId, policy, occurredAt }) {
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
               WHERE id = ? AND status = 'pending'`,
        params: [actorId, occurredAt, loan.rate_apr_bps, loan.last_payment_day, loan.next_payment_day, loan.id]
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
  const rateType = input.rateType ?? oldLoan.rate_type;
  if (!['fixed', 'variable'].includes(rateType)) throw new RangeError('rateType must be fixed or variable');
  const termDays = input.termDays ?? oldLoan.term_days;
  if (!Number.isSafeInteger(termDays) || !DEFAULT_TERM_DAYS.includes(termDays)) {
    throw new RangeError('Unsupported repayment period');
  }
  const outstanding = await outstandingPrincipal(db, oldLoan.id);
  if (outstanding <= 0) throw operationError('loan is already repaid', 409, 'loan_not_open');
  const existing = await db.get('SELECT * FROM loans WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.refinance_of_id !== oldLoan.id || existing.principal !== outstanding ||
        existing.rate_type !== rateType || existing.term_days !== termDays) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...loanView(existing), duplicate: true };
  }
  const pending = await db.get("SELECT id FROM loans WHERE refinance_of_id = ? AND status = 'pending'", [oldLoan.id]);
  if (pending) throw operationError('refinance_already_requested', 409, 'refinance_already_requested');
  const day = await clockDay(db, seasonId);
  const loanIdNew = `loan:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  await db.batch([{
    sql: `INSERT INTO loans
            (id, season_id, borrower_type, borrower_id, principal, rate_apr_bps, rate_type,
             term_days, payment_interval_days, next_payment_day, last_payment_day, status,
             idempotency_key, refinance_of_id, created_at)
          VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    params: [loanIdNew, seasonId, oldLoan.borrower_type, oldLoan.borrower_id, outstanding,
      rateType, termDays, DEFAULT_PAYMENT_INTERVAL_DAYS, day + DEFAULT_PAYMENT_INTERVAL_DAYS,
      day, scoped, oldLoan.id, timestamp]
  }]);
  return loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loanIdNew]));
}

async function postRefinancing({ db, oldLoan, newLoan, actorId, policy, day, occurredAt }) {
  const outstanding = await outstandingPrincipal(db, oldLoan.id);
  if (outstanding <= 0 || outstanding !== newLoan.principal) {
    throw operationError('refinance_terms_changed', 409, 'refinance_terms_changed');
  }
  if (!['active', 'overdue', 'defaulted'].includes(oldLoan.status)) {
    throw operationError('loan is not eligible for refinancing', 409, 'loan_not_open');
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
  const result = await postJournalEntry(db, entry, {
    additionalStatements: [
      {
        sql: `UPDATE loans
                 SET status = 'active', approved_by = ?, approved_at = ?, rejected_at = NULL,
                     rate_apr_bps = ?, last_payment_day = ?, next_payment_day = ?
               WHERE id = ? AND status = 'pending'`,
        params: [actorId, occurredAt, policy.config.loanAprBps ?? newLoan.rate_apr_bps,
          day, day + newLoan.payment_interval_days, newLoan.id]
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
  await borrowerContext(db, actor, seasonId, input?.borrowerType ?? 'resident', input?.borrowerType === 'business' ? input?.ventureId : actor.id);
  const borrowerType = input?.borrowerType ?? 'resident';
  const borrowerId = borrowerType === 'business' ? input.ventureId : actor.id;
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  const moneyScale = await getMoneyScale(db, seasonId);
  const principal = orbAmountToStorage(input?.principal, moneyScale, { inputMoneyScale, allowZero: false });
  const rateType = input?.rateType ?? 'fixed';
  if (!['fixed', 'variable'].includes(rateType)) throw new RangeError('rateType must be fixed or variable');
  const termDays = input?.termDays ?? 90;
  if (!Number.isSafeInteger(termDays) || !DEFAULT_TERM_DAYS.includes(termDays)) throw new RangeError('Unsupported repayment period');
  const scoped = scopedKey(seasonId, borrowerId, actor.id, 'loan-application', key);
  const existing = await db.get('SELECT * FROM loans WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.borrower_id !== borrowerId || existing.principal !== principal || existing.rate_type !== rateType || existing.term_days !== termDays) {
      throw operationError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...loanView(existing), duplicate: true };
  }
  const day = await clockDay(db, seasonId);
  const loanId = `loan:${crypto.randomUUID()}`;
  const timestamp = validTimestamp(occurredAt);
  await db.batch([{
    sql: `INSERT INTO loans
            (id, season_id, borrower_type, borrower_id, principal, rate_apr_bps, rate_type,
             term_days, payment_interval_days, next_payment_day, last_payment_day, status,
             idempotency_key, created_at)
          VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    params: [loanId, seasonId, borrowerType, borrowerId, principal, rateType, termDays,
      DEFAULT_PAYMENT_INTERVAL_DAYS, day + DEFAULT_PAYMENT_INTERVAL_DAYS, day, scoped, timestamp]
  }]);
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
    rows = rows.filter((row) => row.borrower_id === actor.id || (row.borrower_type === 'business' && ventureIds.has(row.borrower_id)));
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
  const timestamp = validTimestamp(occurredAt);
  if (decision === 'reject') {
    await db.batch([
      {
        sql: `UPDATE loans SET status = 'rejected', rejection_note = ?, rejected_at = ? WHERE id = ? AND status = 'pending'`,
        params: [reviewNote, timestamp, loan.id]
      },
      {
        sql: `INSERT INTO loan_events
                (id, loan_id, season_id, event_type, from_status, to_status, note, actor_id, created_at)
              VALUES (?, ?, ?, 'rejected', 'pending', 'rejected', ?, ?, ?)`,
        params: [`event:${loan.id}:rejected`, loan.id, seasonId, reviewNote ?? '', actor.id, timestamp]
      }
    ]);
    return loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loan.id]));
  }
  const policy = await currentPolicy(db, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);
  const configuredLimit = loan.borrower_type === 'business'
    ? policy.config.maxBusinessLoan
    : policy.config.maxResidentLoan;
  const limit = configuredLimit === undefined || configuredLimit === null
    ? orbAmountToStorage(loan.borrower_type === 'business' ? DEFAULT_BUSINESS_LIMIT_ORBS : DEFAULT_RESIDENT_LIMIT_ORBS, moneyScale, { inputMoneyScale: 'orbs', allowZero: false })
    : orbAmountToStorage(configuredLimit, moneyScale, { inputMoneyScale: 'storage', allowZero: false });
  const active = await db.all(
    "SELECT id, principal FROM loans WHERE season_id = ? AND borrower_type = ? AND borrower_id = ? AND status IN ('active', 'overdue', 'defaulted') AND id <> ?",
    [seasonId, loan.borrower_type, loan.borrower_id, loan.refinance_of_id ?? '']
  );
  let committed = 0;
  for (const activeLoan of active) committed += await outstandingPrincipal(db, activeLoan.id);
  if (committed + loan.principal > limit) throw operationError('borrowing_limit_exceeded', 409, 'borrowing_limit_exceeded');
  const approvalDay = await clockDay(db, seasonId);
  if (loan.refinance_of_id) {
    const oldLoan = await db.get('SELECT * FROM loans WHERE id = ? AND season_id = ?', [loan.refinance_of_id, seasonId]);
    if (!oldLoan) throw operationError('Unknown loan', 404, 'not_found');
    const funded = await postRefinancing({
      db, oldLoan, newLoan: loan, actorId: membership.member_id, policy,
      day: approvalDay, occurredAt: timestamp
    });
    return {
      ...loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loan.id])),
      oldLoan: loanView(await db.get('SELECT * FROM loans WHERE id = ?', [oldLoan.id])),
      operationStatus: funded.status,
      entryId: funded.entryId
    };
  }
  const rate = policy.config.loanAprBps ?? 500;
  const funded = await postOrigination({
    db,
    loan: {
      ...loan,
      rate_apr_bps: rate,
      last_payment_day: approvalDay,
      next_payment_day: approvalDay + loan.payment_interval_days
    },
    actorId: membership.member_id,
    policy,
    occurredAt: timestamp
  });
  return {
    ...loanView(await db.get('SELECT * FROM loans WHERE id = ?', [loan.id])),
    operationStatus: funded.status,
    entryId: funded.entryId
  };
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
  const outstanding = await outstandingPrincipal(db, loan.id);
  if (outstanding <= 0) return { status: 'skipped' };
  const terms = await effectiveAdjustmentTerms(db, loan, day);
  if (terms.pauseUntilDay >= day) return { status: 'skipped' };
  const scheduledPrincipal = scheduledPrincipalForLoan(
    loan, outstanding, terms.termDays, terms.scheduledPrincipal
  );
  const interest = interestForDays(outstanding, rateForLoan(loan, policy), Math.max(0, day - loan.last_payment_day));
  const payment = {
    idempotencyKey: `loan-scheduled:${loan.id}:${day}`,
    day,
    kind: 'scheduled',
    amount: scheduledPrincipal + interest,
    principalAmount: scheduledPrincipal,
    interestAmount: interest,
    intervalDays: loan.payment_interval_days
  };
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
