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

export function formatOrbs(amount) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return `${String(amount)} Orbs`;
  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '';
  const formatted = Math.abs(numeric).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${sign}${formatted} Orbs`;
}
