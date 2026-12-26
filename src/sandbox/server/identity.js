// Identity resolution.
//
// Priority:
//   1. Real session cookie (`sb_session`) backed by the `sessions` table —
//      used for real accounts in every runtime.
//   2. Synthetic test identities (`x-sandbox-test-user` header) — strictly
//      isolated to tests and opt-in local development:
//        - SANDBOX_RUNTIME=test  -> allowed (existing test suites)
//        - SANDBOX_RUNTIME=development AND SANDBOX_ALLOW_SYNTHETIC=true -> allowed
//      Synthetic identities are hard-disabled whenever either production
//      marker is set, and are never enabled by default.
//
// Client-supplied identity headers are never trusted outside the synthetic
// test runtimes above; production identity always comes from the verified
// server-side session.
//
// Season resolution is delegated to authorization.resolveSeasonId so every
// request uses the same season semantics (env var, then DB active season).
// There is no silent fallback season.

import { SESSION_COOKIE, parseCookies, getActorFromSession } from './sessions.js';
import { resolveSeasonId } from './authorization.js';
import { getMoneyScale } from './money-scale.js';

export const SYNTHETIC_HEADER = 'x-sandbox-test-user';

// Production is a property of either deployment marker. Keeping this predicate
// in one place prevents a test/console provider or an HTTP link base from
// being enabled merely because only one of the two markers was set.
export function isProductionRuntime(env) {
  return env?.ENVIRONMENT === 'production' || env?.SANDBOX_RUNTIME === 'production';
}

const SYNTHETIC_IDENTITIES = {
  'test-member-ada': {
    id: 'test-member-ada',
    alias: 'Ada Lovelace',
    role: 'member',
    membershipStatus: 'active',
    emailVerified: true,
    synthetic: true
  },
  'test-member-grace': {
    id: 'test-member-grace',
    alias: 'Grace Hopper',
    role: 'member',
    membershipStatus: 'active',
    emailVerified: true,
    synthetic: true
  },
  'test-steward-line': {
    id: 'test-steward-line',
    alias: 'Line Steward',
    role: 'steward',
    membershipStatus: 'active',
    emailVerified: true,
    synthetic: true
  }
};

export function syntheticIdentitiesAllowed(env) {
  if (isProductionRuntime(env)) return false;
  const runtime = env?.SANDBOX_RUNTIME;
  if (runtime === 'test') return true;
  if (runtime === 'development' && env?.SANDBOX_ALLOW_SYNTHETIC === 'true') return true;
  return false;
}

async function syntheticActor(request, env) {
  if (!syntheticIdentitiesAllowed(env)) return null;
  const header = request.headers.get(SYNTHETIC_HEADER);
  if (!header) return null;
  const identity = SYNTHETIC_IDENTITIES[header];
  if (!identity) return null;
  // Resolve the season consistently; no hardcoded fallback.
  const seasonId = await resolveSeasonId(env?.DB, env);
  if (!seasonId) return null;
  const moneyScale = await getMoneyScale(env?.DB, seasonId);
  return {
    ...identity,
    seasonId,
    moneyScale
  };
}

export async function resolveActor(request, env) {
  // 1. Real session cookie (database-backed). Takes precedence whenever a
  //    valid session exists.
  const token = parseCookies(request)[SESSION_COOKIE];
  if (token && env?.DB) {
    const actor = await getActorFromSession(env.DB, env, token);
    if (actor) return actor;
    // A presented but invalid/expired/revoked session must never silently
    // fall back to another identity in production.
    if (isProductionRuntime(env)) return null;
  }

  // 2. Synthetic test identity (tests and opt-in local development only).
  return syntheticActor(request, env);
}
