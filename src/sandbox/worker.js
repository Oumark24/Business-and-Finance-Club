// NYC Economy Sandbox Worker entry.
// fetch: routes /api/sandbox/* through the authenticated private API.
// Static assets are served by the Cloudflare assets binding when deployed.
// scheduled: hourly Cron Trigger checks for due simulated days and runs the
// idempotent economy tick (catch-up processes each missed day once, in order).

import { handleSandboxApi } from './server/api.js';
import { createD1Db } from './server/d1.js';
import { runScheduledTick } from './server/scheduled.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/sandbox/')) {
      if (!env.DB) {
        return new Response(JSON.stringify({ error: 'database_unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
        });
      }
      // A Cloudflare D1 binding exposes prepare/batch, not the application
      // db port's get/all methods. Adapt once at the Worker boundary and pass
      // the adapted port through env so every API service (including identity
      // resolution) receives the same contract. createD1Db is idempotent for
      // tests and for an already adapted binding.
      const db = createD1Db(env.DB);
      return handleSandboxApi(request, { ...env, DB: db }, ctx);
    }
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    if (!env.DB) return; // fail closed: no database binding, no financial writes
    const maxDaysPerTick = env.SANDBOX_MAX_CATCH_UP_DAYS === undefined
      ? 30
      : Number(env.SANDBOX_MAX_CATCH_UP_DAYS);
    return runScheduledTick({
      db: createD1Db(env.DB),
      nowUtc: new Date().toISOString(),
      maxDaysPerTick
    });
  }
};
