// Browser-side API client for the sandbox. In the development runtime the
// synthetic test identity header is attached; production builds never send
// it (the Worker fails closed without a verified identity anyway).

export function sandboxFetch(path, identity) {
  const headers = {};
  if (import.meta.env.DEV && identity?.synthetic) {
    headers['x-sandbox-test-user'] = identity.id;
  }
  return fetch(path, { headers }).then(async (response) => {
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(body?.error ?? `Request failed with status ${response.status}`);
    }
    return body;
  });
}

export function formatOrbs(amount) {
  const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
  return `${sign}${Math.abs(amount).toLocaleString('en-US')} Orbs`;
}
