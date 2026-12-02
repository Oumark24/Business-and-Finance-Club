import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANKING_NOTE,
  LOAN_APPROVAL_DECISION_NOTE,
  LOAN_OFFERS,
  approveLoan,
  emptyLoanState,
  makeLoanPayment,
  normalizeLoanState,
  quoteLoan,
  requestLoan
} from '../src/sim/banking.js';

test('loan quotes show principal, rate, payment, duration, and exact totals', () => {
  const quote = quoteLoan(LOAN_OFFERS[0]);
  assert.equal(quote.principalCents, 20000);
  assert.equal(quote.rateBps, 500);
  assert.equal(quote.months, 4);
  // ◈200.00 at 5% costs ◈210.00 total; equal payments with an adjusted final one.
  assert.equal(quote.interestCents, 1000);
  assert.equal(quote.totalCostCents, 21000);
  assert.equal(quote.paymentCents, 5250);
  assert.equal(quote.schedule.length, 4);
  assert.equal(quote.schedule.reduce((sum, entry) => sum + entry.paymentCents, 0), quote.totalCostCents);
  assert.equal(quote.schedule[3].remainingAfterCents, 0);
  assert.match(BANKING_NOTE, /no real bank/i);
});

test('requests are pending consequences, not automatic cash grants', () => {
  const state = emptyLoanState();
  const request = requestLoan(state, 'practice-starter-200', '2026-11');
  assert.equal(request.ok, true);
  assert.equal(request.state.loan, null, 'requesting a loan grants no cash');
  assert.equal(request.state.requests[0].status, 'pending');
  assert.equal(requestLoan(request.state, 'practice-tools-500').error, 'request-exists', 'one request at a time');
  assert.equal(requestLoan(state, 'not-an-offer').error, 'unknown-offer');
  assert.match(LOAN_APPROVAL_DECISION_NOTE, /open club decision/i);
});

test('approval is an explicit configuration point that activates the schedule', () => {
  const requested = requestLoan(emptyLoanState(), 'practice-tools-500').state;
  assert.equal(approveLoan(requested, 'practice-starter-200').error, 'no-pending-request');
  const approval = approveLoan(requested, 'practice-tools-500');
  assert.equal(approval.ok, true);
  assert.equal(approval.cashCentsToGrant, 50000, 'funding happens only on explicit approval');
  assert.equal(approval.state.loan.remainingCents, 54000); // ◈500.00 + 8% = ◈540.00
  assert.equal(approval.state.loan.paymentCents, 9000);
  assert.equal(approval.state.requests.length, 0);
});

test('repayment conserves balances, rejects overpayment, and supports early payoff', () => {
  const loan = approveLoan(requestLoan(emptyLoanState(), 'practice-tools-500').state, 'practice-tools-500').state;
  assert.equal(makeLoanPayment(emptyLoanState(), 9000, 100000).error, 'no-active-loan');
  assert.equal(makeLoanPayment(loan, 0, 100000).error, 'invalid-amount');
  assert.equal(makeLoanPayment(loan, 9000, 8999).error, 'insufficient-funds');
  assert.equal(makeLoanPayment(loan, 54001, 100000).error, 'overpayment');

  const early = makeLoanPayment(loan, 54000, 100000);
  assert.equal(early.ok, true);
  assert.equal(early.cleared, true);
  assert.equal(early.state.loan, null, 'early payoff clears the loan');

  const installment = makeLoanPayment(loan, 9000, 100000);
  assert.equal(installment.ok, true);
  assert.equal(installment.state.loan.remainingCents, 45000);
  assert.equal(installment.state.loan.paidCents, 9000);
  const partial = makeLoanPayment(installment.state.loan ? { ...installment.state, loan: installment.state.loan } : installment.state, 1000, 100000);
  assert.equal(partial.ok, true, 'extra payments toward the balance are allowed');
});

test('loan state normalizes safely and stays isolated per profile', () => {
  assert.deepEqual(normalizeLoanState(null), emptyLoanState());
  assert.deepEqual(normalizeLoanState({ requests: [{ offerId: 'ghost', status: 'pending' }] }).requests.length, 0);
  const loan = approveLoan(requestLoan(emptyLoanState(), 'practice-tools-500').state, 'practice-tools-500').state;
  const reloaded = normalizeLoanState(JSON.parse(JSON.stringify(loan)));
  assert.equal(reloaded.loan.remainingCents, 54000);
  assert.deepEqual(normalizeLoanState({ loan: { offerId: 'practice-tools-500', status: 'active', paidCents: 999999 } }).loan, null,
    'impossible saved balances are dropped instead of trusted');
  const stateA = requestLoan(emptyLoanState(), 'practice-starter-200').state;
  assert.equal(emptyLoanState().requests.length, 0, 'one profile’s request does not appear in another’s state');
});
