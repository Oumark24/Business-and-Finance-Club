// NYC Economy Sandbox Worker entry.
// fetch: routes /api/sandbox/* through the authenticated private API.
// Static assets are served by the Cloudflare assets binding when deployed.
// scheduled: hourly Cron Trigger checks for due simulated days and runs the
// idempotent economy tick (catch-up processes each missed day once, in order).

import { handleSandboxApi } from './server/api.js';
import { createD1Db } from './server/d1.js';
import { deploymentConfigurationIssues } from './server/environment.js';
import { runScheduledTick } from './server/scheduled.js';

const HEALTH_TABLES = ['journal_entries', 'sessions', 'seasons'];
export const WORKER_SECURITY_HEADERS = Object.freeze({
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin'
});

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(WORKER_SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function healthJson(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

function safeLogLabel(value) {
  return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_.:-]{0,79}$/.test(value)
    ? value
    : null;
}

async function healthCheck(env) {
  if (!env.DB) return healthJson({ status: 'unavailable', error: 'database_unavailable' }, 503);
  try {
    const db = createD1Db(env.DB);
    const rows = await db.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('journal_entries', 'sessions', 'seasons')"
    );
    const tables = new Set(rows.map((row) => row.name));
    const missing = HEALTH_TABLES.filter((table) => !tables.has(table));
    if (missing.length > 0) {
      return healthJson({ status: 'degraded', error: 'database_not_ready' }, 503);
    }
    const configurationIssues = deploymentConfigurationIssues(env);
    if (configurationIssues.length > 0) {
      return healthJson({ status: 'degraded', error: 'environment_not_ready', missing: configurationIssues }, 503);
    }
    return healthJson({ status: 'ok', database: 'connected', ledger: 'available' }, 200);
  } catch {
    return healthJson({ status: 'unavailable', error: 'database_unavailable' }, 503);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/sandbox/health') return withSecurityHeaders(await healthCheck(env));
    if (url.pathname.startsWith('/api/sandbox/')) {
      if (!env.DB) {
        return withSecurityHeaders(new Response(JSON.stringify({ error: 'database_unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
        }));
      }
      // A Cloudflare D1 binding exposes prepare/batch, not the application
      // db port's get/all methods. Adapt once at the Worker boundary and pass
      // the adapted port through env so every API service (including identity
      // resolution) receives the same contract. createD1Db is idempotent for
      // tests and for an already adapted binding.
      const db = createD1Db(env.DB);
      return withSecurityHeaders(await handleSandboxApi(request, { ...env, DB: db }, ctx));
    }
    // The app lives under /sandbox/. Send the bare root there so a shared link
    // to the workers.dev hostname lands on MHS ORBS instead of a bare 404.
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return withSecurityHeaders(Response.redirect(new URL('/sandbox/', url).toString(), 302));
    }
    return withSecurityHeaders(new Response('Not found', { status: 404 }));
  },

  async scheduled(event, env, ctx) {
    if (!env.DB) {
      const error = new Error('database_unavailable');
      error.code = 'database_unavailable';
      throw error;
    }
    const maxDaysPerTick = env.SANDBOX_MAX_CATCH_UP_DAYS === undefined
      ? 30
      : Number(env.SANDBOX_MAX_CATCH_UP_DAYS);

    // scheduled handlers must extend the event lifetime explicitly. Keep the
    // promise returned as well for local/test runtimes, and log then rethrow
    // failures so neither the platform nor operators can mistake a failed tick
    // for a successful no-op.
    const task = Promise.resolve().then(() => runScheduledTick({
      db: createD1Db(env.DB),
      nowUtc: new Date().toISOString(),
      maxDaysPerTick
    })).then((result) => {
      if (result?.reason === 'season_processing_failed' || result?.failure) {
        throw result.failure instanceof Error
          ? result.failure
          : new Error('season_processing_failed');
      }
      return result;
    }).catch((error) => {
      // D1 errors can contain SQL text and bound account identifiers. Log only
      // bounded error labels; the original rejection remains observable through
      // waitUntil without copying sensitive parameters into application logs.
      console.error('[sandbox-scheduled] tick failed', {
        name: safeLogLabel(error?.name) ?? 'Error',
        code: safeLogLabel(error?.code)
      });
      throw error;
    });
    // Attach a handler for runtimes that do not consume the returned promise;
    // the original promise still rejects for callers that await it.
    task.catch(() => {});
    ctx?.waitUntil?.(task);
    return task;
  }
};
