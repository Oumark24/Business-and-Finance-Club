// NYC Economy Sandbox Worker entry.
// fetch: routes /api/sandbox/* through the authenticated private API.
// Static assets are served by the Cloudflare assets binding when deployed.
// scheduled: Task 4 wires the idempotent economy clock here; until then the
// scheduled handler performs no financial writes.

import { handleSandboxApi } from './server/api.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/sandbox/')) {
      return handleSandboxApi(request, env, ctx);
    }
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    // Intentionally a no-op until the economy clock task lands.
  }
};
