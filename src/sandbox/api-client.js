// Browser-side API client for the sandbox. Requests carry decimal Orbs; the
// server converts them to authoritative integer storage units exactly once.
// Responses carry a moneyScale marker for the small presentation-only
// conversion back to Orbs. Opaque JSON evidence is already Orb-denominated
// and is explicitly excluded from that conversion.

import { orbInputToStorage, storageToOrbOutput } from './domain/money-conversion.js';

export { orbInputToStorage, storageToOrbOutput };

export function sandboxFetch(path, identity, { method = 'GET', body } = {}) {
  const headers = {};
  if (import.meta.env?.DEV && identity?.synthetic) {
    headers['x-sandbox-test-user'] = identity.id;
  }
  const scale = identity?.moneyScale ?? 1;
  // Do not convert requests here. Conversion at both ends causes 100x
  // overcharges on fractional seasons. The Worker is the sole request-scale
  // boundary and resolves the scale from the server-side season row.
  const requestBody = body;
  if (requestBody !== undefined) headers['content-type'] = 'application/json';
  return fetch(path, {
    method,
    headers,
    credentials: 'same-origin', // send the HttpOnly sb_session cookie
    body: requestBody !== undefined ? JSON.stringify(requestBody) : undefined
  }).then(async (response) => {
    const responseBody = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(responseBody?.error ?? `Request failed with status ${response.status}`);
      error.status = response.status;
      error.code = responseBody?.error ?? 'request_failed';
      if (response.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sandbox:unauthorized', { detail: { path } }));
      }
      throw error;
    }
    const responseScale = responseBody?.moneyScale ?? scale;
    return storageToOrbOutput(responseBody, responseScale);
  });
}

export function errorMessage(cause) {
  const code = cause?.code ?? cause?.message;
  const messages = {
    resident_assignment_required: 'Your next resident assignment is pending. Home and finances will be available after the school-session assignment.',
    owner_required: 'The server could not determine your active financial subject. Please reload and try again.',
    forbidden: 'You do not have permission to access this record.',
    onboarding_incomplete: 'Complete the required onboarding before continuing.',
    database_unavailable: 'The financial service is temporarily unavailable. Please retry.',
    request_failed: 'The request could not be completed. Please retry.',
    insufficient_cash: 'There are not enough available Orbs for this operation.',
    insufficient_funds: 'There are not enough available funds for this operation.',
    repayment_unaffordable: 'The borrower’s current income, expenses, cash, and existing debt do not support this payment. Leadership must review a new assessment.',
    borrowing_limit_exceeded: 'This loan would exceed the borrower’s approved borrowing limit.',
    idempotency_conflict: 'This operation was already submitted with different details. Review it before retrying.',
    schema_not_available: 'This feature requires a database update. Please contact club leadership.',
    rate_limited: 'Too many attempts. Please wait and try again.'
  };
  return messages[code] ?? cause?.message ?? 'The request could not be completed.';
}

export function formatOrbs(amount) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return `${String(amount)} Orbs`;
  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '';
  const formatted = Math.abs(numeric).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${sign}${formatted} Orbs`;
}
