// Token generation and hashing for sessions, email verification, and
// password recovery. Raw tokens are cryptographically random 32-byte values;
// only their SHA-256 hashes are ever stored in the database. The raw token
// exists transiently in emails and the HttpOnly session cookie.

export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export function newId(prefix) {
  return `${prefix}:${randomToken()}`;
}
