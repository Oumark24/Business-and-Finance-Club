// Fictional banking practice. All figures are invented Orbs with fixed
// in-app rates; there is no real bank, payment, credit check, legal
// agreement, or claim about actual interest rates.
export const BANKING_SCHEMA_VERSION = 1;

export const BANKING_NOTE = 'Fictional practice only: no real bank, payment, credit check, or legal agreement is involved, and these rates are invented for the simulation.';

// Loan approval is a pending consequential action. Who approves, and at what
// thresholds, is an unresolved owner decision (SCOPE.md), so requests stay
// pending in the app; approveLoan exists as the later configuration point.
export const LOAN_APPROVAL_DECISION_NOTE = 'Loan review thresholds and approvers are still an open club decision; requests stay pending and no Orbs are granted automatically.';

export const LOAN_OFFERS = Object.freeze([
  Object.freeze({
    id: 'practice-starter-200',
    label: 'Starter practice loan',
    principalCents: 20000,
    rateBps: 500,
    months: 4,
    description: 'A small fictional loan for practice needs, repaid over 4 months.'
  }),
  Object.freeze({
    id: 'practice-tools-500',
    label: 'Practice tools loan',
    principalCents: 50000,
    rateBps: 800,
    months: 6,
    description: 'A mid-size fictional loan, repaid over 6 months.'
  }),
  Object.freeze({
    id: 'practice-project-1000',
    label: 'Practice project loan',
    principalCents: 100000,
    rateBps: 1000,
    months: 10,
    description: 'The largest fictional practice loan, repaid over 10 months.'
  })
]);

const OFFER_BY_ID = new Map(LOAN_OFFERS.map((offer) => [offer.id, offer]));

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function roundHalfUpCents(amountCents, rateBps) {
  return Math.floor((amountCents * rateBps + 5000) / 10000);
}

export function quoteLoan(offer) {
  if (!isRecord(offer) || !OFFER_BY_ID.has(offer.id)) return null;
  const interestCents = roundHalfUpCents(offer.principalCents, offer.rateBps);
  const totalCostCents = offer.principalCents + interestCents;
  const paymentCents = Math.ceil(totalCostCents / offer.months);
  const schedule = Array.from({ length: offer.months }, (_, index) => {
    const isLast = index === offer.months - 1;
    return {
      monthNumber: index + 1,
      paymentCents: isLast ? totalCostCents - paymentCents * (offer.months - 1) : paymentCents,
      remainingAfterCents: isLast ? 0 : totalCostCents - paymentCents * (index + 1)
    };
  });
  return {
    offerId: offer.id,
    label: offer.label,
    principalCents: offer.principalCents,
    rateBps: offer.rateBps,
    months: offer.months,
    interestCents,
    totalCostCents,
    paymentCents,
    schedule
  };
}

export function emptyLoanState() {
  return { version: BANKING_SCHEMA_VERSION, loan: null, requests: [] };
}

export function normalizeLoanState(value) {
  const source = isRecord(value) ? value : {};
  const requests = [];
  if (Array.isArray(source.requests)) {
    for (const candidate of source.requests) {
      if (isRecord(candidate) && OFFER_BY_ID.has(candidate.offerId) && candidate.status === 'pending') {
        requests.push({ offerId: candidate.offerId, status: 'pending', requestedAtMonthId: typeof candidate.requestedAtMonthId === 'string' ? candidate.requestedAtMonthId : null });
      }
    }
  }
  let loan = null;
  const candidateLoan = source.loan;
  if (isRecord(candidateLoan) && OFFER_BY_ID.has(candidateLoan.offerId) && candidateLoan.status === 'active') {
    const quote = quoteLoan(OFFER_BY_ID.get(candidateLoan.offerId));
    const paidCents = candidateLoan.paidCents;
    if (quote && Number.isSafeInteger(paidCents) && paidCents >= 0 && paidCents <= quote.totalCostCents) {
      loan = {
        offerId: candidateLoan.offerId,
        status: 'active',
        paidCents,
        remainingCents: quote.totalCostCents - paidCents,
        paymentCents: quote.paymentCents,
        totalCostCents: quote.totalCostCents,
        startedAtMonthId: typeof candidateLoan.startedAtMonthId === 'string' ? candidateLoan.startedAtMonthId : null
      };
    }
  }
  return { version: BANKING_SCHEMA_VERSION, loan, requests };
}

export function requestLoan(state, offerId, requestedAtMonthId = null) {
  if (!isRecord(state)) return { ok: false, error: 'invalid-state' };
  if (!OFFER_BY_ID.has(offerId)) return { ok: false, error: 'unknown-offer' };
  if (state.loan || state.requests.length) return { ok: false, error: 'request-exists' };
  return {
    ok: true,
    state: {
      version: BANKING_SCHEMA_VERSION,
      loan: null,
      requests: [{ offerId, status: 'pending', requestedAtMonthId }]
    }
  };
}

// Configuration point for the later owner-decided review workflow: this must
// never be called automatically by the app while the policy is unresolved.
export function approveLoan(state, offerId) {
  if (!isRecord(state)) return { ok: false, error: 'invalid-state' };
  const request = state.requests.find((candidate) => candidate.offerId === offerId && candidate.status === 'pending');
  if (!request) return { ok: false, error: 'no-pending-request' };
  const quote = quoteLoan(OFFER_BY_ID.get(offerId));
  return {
    ok: true,
    cashCentsToGrant: quote.principalCents,
    state: {
      version: BANKING_SCHEMA_VERSION,
      loan: {
        offerId,
        status: 'active',
        paidCents: 0,
        remainingCents: quote.totalCostCents,
        paymentCents: quote.paymentCents,
        totalCostCents: quote.totalCostCents,
        startedAtMonthId: request.requestedAtMonthId
      },
      requests: []
    }
  };
}

export function makeLoanPayment(state, amountCents, walletCents) {
  if (!isRecord(state) || !state.loan) return { ok: false, error: 'no-active-loan' };
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return { ok: false, error: 'invalid-amount' };
  if (!Number.isSafeInteger(walletCents) || walletCents < amountCents) return { ok: false, error: 'insufficient-funds' };
  const remainingCents = state.loan.remainingCents - amountCents;
  if (remainingCents < 0) return { ok: false, error: 'overpayment' };
  const paidCents = state.loan.paidCents + amountCents;
  const cleared = remainingCents === 0;
  return {
    ok: true,
    paidCents: amountCents,
    cleared,
    state: {
      version: BANKING_SCHEMA_VERSION,
      loan: cleared ? null : { ...state.loan, paidCents, remainingCents },
      requests: state.requests
    }
  };
}
