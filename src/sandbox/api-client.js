// Browser-side API client for the sandbox. In the development runtime the
// synthetic test identity header is attached; production builds never send
// it (the Worker fails closed without a verified identity anyway).

export function sandboxFetch(path, identity, { method = 'GET', body } = {}) {
  const headers = {};
  if (import.meta.env.DEV && identity?.synthetic) {
    headers['x-sandbox-test-user'] = identity.id;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(path, {
    method,
    headers,
    credentials: 'same-origin', // send the HttpOnly sb_session cookie
    body: body !== undefined ? JSON.stringify(body) : undefined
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
    return responseBody;
  });
}

export function formatOrbs(amount) {
  const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
  return `${sign}${Math.abs(amount).toLocaleString('en-US')} Orbs`;
}
