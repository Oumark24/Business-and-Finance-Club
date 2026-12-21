// Dedicated non-production Cloudflare resources for the NYC Economy Sandbox.
// This file is intentionally separate from the root GitHub Pages application.
// Synthetic identities are enabled only for a Vite development-mode evaluation;
// deployment and production-mode builds never receive the synthetic bypass.

const accountId = 'f25150f3dcbb3d8d5507672e8f0694e1';
const databaseId = 'db10f037-4ee4-4c5d-ab01-18fea657e3a5';
const databaseName = 'nyc-economy-sandbox-dev';

export default ({ mode }) => ({
  accountId,
  worker: {
    name: 'nyc-economy-sandbox-dev',
    compatibilityDate: '2026-12-16',
    entrypoint: './src/sandbox/worker.js',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/sandbox/*']
    },
    triggers: [
      { type: 'scheduled', schedule: '0 * * * *' }
    ],
    env: {
      DB: {
        type: 'd1',
        id: databaseId,
        name: databaseName,
        // Local Vite development uses the dedicated remote development D1 by
        // default. Set SANDBOX_REMOTE_D1=false for a persistent local-only D1.
        dev: { remote: process.env.SANDBOX_REMOTE_D1 !== 'false' }
      },
      ENVIRONMENT: { type: 'text', value: 'development' },
      SANDBOX_RUNTIME: { type: 'text', value: 'development' },
      SANDBOX_SEASON_ID: { type: 'text', value: 'season-dev-1' },
      SANDBOX_MAX_CATCH_UP_DAYS: { type: 'text', value: '30' },
      ...(mode === 'development'
        ? { SANDBOX_ALLOW_SYNTHETIC: { type: 'text', value: 'true' } }
        : {})
    }
  }
});
