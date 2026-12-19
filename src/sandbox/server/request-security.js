// Request-origin / CSRF protection for the sandbox API.
//
// SameSite=Lax and HttpOnly cookies are useful defenses, but they are not a
// substitute for checking the request's origin on state-changing requests.
// Browsers normally send Origin on cross-origin POSTs; Sec-Fetch-Site and
// Referer provide additional signals when Origin is absent.
//
// Policy:
//   - POST/PUT/PATCH/DELETE with a cross-site fetch marker or an untrusted
//     Origin/Referer is rejected for public and authenticated routes alike.
//   - A request carrying the sb_session cookie must have a trusted Origin,
//     or an explicit Sec-Fetch-Site: same-origin/none marker. This prevents a
//     cross-site request from relying on a missing Origin header.
//   - Public auth requests without a session cookie may omit Origin for
//     non-browser clients and local tests.
//   - Trusted origins are the request's own origin plus APP_BASE_URL and
//     optional SANDBOX_ALLOWED_ORIGINS (comma-separated). No production
//     domain is hardcoded.

import { SESSION_COOKIE } from './sessions.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function originOf(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function configuredOrigins(env) {
  const values = [env?.APP_BASE_URL, ...(String(env?.SANDBOX_ALLOWED_ORIGINS ?? '').split(','))];
  return new Set(values.map(originOf).filter(Boolean));
}

export function isTrustedOrigin(origin, request, env) {
  const candidate = originOf(origin);
  if (!candidate || candidate === 'null') return false;
  const requestOrigin = new URL(request.url).origin;
  return candidate === requestOrigin || configuredOrigins(env).has(candidate);
}

function hasSessionCookie(request) {
  const cookie = request.headers.get('cookie') ?? '';
  return cookie.split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`));
}

// Returns null when allowed, otherwise an API error code.
export function validateStateChangingRequest(request, env) {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) return null;
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite === 'cross-site') return 'cross_origin_request';

  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    return isTrustedOrigin(origin, request, env) ? null : 'cross_origin_request';
  }

  const referer = request.headers.get('referer')?.trim();
  if (referer && !isTrustedOrigin(referer, request, env)) return 'cross_origin_request';

  if (hasSessionCookie(request) && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return 'origin_required';
  }
  return null;
}
