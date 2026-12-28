// Dedicated Cloudflare resources for the NYC Economy Sandbox.
// Development keeps its existing non-production resources. Production is a
// separate, environment-driven configuration: no production credential or
// production D1 identifier is hardcoded here, and no deployment is performed
// by this file.

const developmentAccountId = 'f25150f3dcbb3d8d5507672e8f0694e1';
const developmentDatabaseId = 'db10f037-4ee4-4c5d-ab01-18fea657e3a5';
const developmentDatabaseName = 'nyc-economy-sandbox-dev';

function text(value) {
  return { type: 'text', value: String(value ?? '') };
}

function secret() {
  // Secret values are managed outside source control (for example with the
  // Cloudflare CLI). Declaring the binding does not put a secret in this file.
  return { type: 'secret' };
}

function developmentConfig(mode) {
  return {
    accountId: developmentAccountId,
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
          id: developmentDatabaseId,
          name: developmentDatabaseName,
          // Local Vite development uses the dedicated remote development D1 by
          // default. Set SANDBOX_REMOTE_D1=false for a persistent local-only D1.
          dev: { remote: process.env.SANDBOX_REMOTE_D1 !== 'false' }
        },
        ENVIRONMENT: text('development'),
        SANDBOX_RUNTIME: text('development'),
        SANDBOX_SEASON_ID: text('season-dev-1'),
        SANDBOX_MAX_CATCH_UP_DAYS: text('30'),
        ...(mode === 'development'
          ? { SANDBOX_ALLOW_SYNTHETIC: text('true') }
          : {})
      }
    }
  };
}

function productionConfig() {
  const databaseId = String(process.env.SANDBOX_PRODUCTION_DATABASE_ID ?? '').trim();
  const databaseName = String(process.env.SANDBOX_PRODUCTION_DATABASE_NAME ?? 'nyc-economy-sandbox-production').trim();
  const seasonId = String(process.env.SANDBOX_SEASON_ID ?? '').trim();

  return {
    // Empty values deliberately do not fall back to the development account or
    // database. A production deployment must supply its own resource IDs; an
    // incomplete binding fails closed in the Worker instead of writing to dev.
    accountId: String(process.env.SANDBOX_PRODUCTION_ACCOUNT_ID ?? '').trim(),
    worker: {
      name: String(process.env.SANDBOX_PRODUCTION_WORKER_NAME ?? 'nyc-economy-sandbox-production').trim(),
      compatibilityDate: String(process.env.SANDBOX_COMPATIBILITY_DATE ?? '2026-12-16').trim(),
      entrypoint: './src/sandbox/worker.js',
      assets: {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: ['/api/sandbox/*']
      },
      triggers: [
        { type: 'scheduled', schedule: String(process.env.SANDBOX_CRON_SCHEDULE ?? '0 * * * *').trim() }
      ],
      env: {
        ...(databaseId
          ? { DB: { type: 'd1', id: databaseId, name: databaseName } }
          : {}),
        ENVIRONMENT: text('production'),
        SANDBOX_RUNTIME: text('production'),
        ...(seasonId ? { SANDBOX_SEASON_ID: text(seasonId) } : {}),
        SANDBOX_MAX_CATCH_UP_DAYS: text(process.env.SANDBOX_MAX_CATCH_UP_DAYS ?? '30'),
        APP_BASE_URL: text(process.env.APP_BASE_URL),
        // test/console providers are never valid production configuration;
        // production email is intentionally restricted to the Resend path.
        EMAIL_PROVIDER: text('resend'),
        EMAIL_FROM: text(process.env.EMAIL_FROM),
        TURNSTILE_SITE_KEY: text(process.env.TURNSTILE_SITE_KEY),
        TURNSTILE_REQUIRED: text('true'),
        // These are external secret bindings, not source-controlled values.
        TURNSTILE_SECRET_KEY: secret(),
        RESEND_API_KEY: secret(),
        // Optional reflection provider. The rules-based fallback remains
        // active when these bindings are not configured.
        AI_REFLECTION_API_KEY: secret(),
        AI_REFLECTION_PROVIDER: text(process.env.AI_REFLECTION_PROVIDER),
        AI_REFLECTION_BASE_URL: text(process.env.AI_REFLECTION_BASE_URL),
        AI_REFLECTION_MODEL: text(process.env.AI_REFLECTION_MODEL),
        AI_REFLECTION_PROVIDER_NAME: text(process.env.AI_REFLECTION_PROVIDER_NAME)
      }
    }
  };
}

function stagingConfig() {
  const databaseId = String(process.env.SANDBOX_STAGING_DATABASE_ID ?? '').trim();
  const databaseName = String(process.env.SANDBOX_STAGING_DATABASE_NAME ?? 'nyc-economy-sandbox-staging').trim();
  const seasonId = String(process.env.SANDBOX_STAGING_SEASON_ID ?? '').trim();

  // Staging has its own resource identifiers and never falls back to the
  // development or production account/database. Synthetic identities are
  // omitted, Turnstile is mandatory, and email uses the real Resend adapter.
  return {
    accountId: String(process.env.SANDBOX_STAGING_ACCOUNT_ID ?? '').trim(),
    worker: {
      name: String(process.env.SANDBOX_STAGING_WORKER_NAME ?? 'nyc-economy-sandbox-staging').trim(),
      compatibilityDate: String(process.env.SANDBOX_STAGING_COMPATIBILITY_DATE ?? '2026-12-16').trim(),
      entrypoint: './src/sandbox/worker.js',
      assets: {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: ['/api/sandbox/*']
      },
      triggers: [
        { type: 'scheduled', schedule: String(process.env.SANDBOX_STAGING_CRON_SCHEDULE ?? '0 * * * *').trim() }
      ],
      env: {
        ...(databaseId
          ? { DB: { type: 'd1', id: databaseId, name: databaseName } }
          : {}),
        ENVIRONMENT: text('staging'),
        SANDBOX_RUNTIME: text('staging'),
        ...(seasonId ? { SANDBOX_SEASON_ID: text(seasonId) } : {}),
        SANDBOX_MAX_CATCH_UP_DAYS: text(process.env.SANDBOX_STAGING_MAX_CATCH_UP_DAYS ?? '30'),
        APP_BASE_URL: text(process.env.SANDBOX_STAGING_APP_BASE_URL),
        EMAIL_PROVIDER: text('resend'),
        EMAIL_FROM: text(process.env.SANDBOX_STAGING_EMAIL_FROM),
        TURNSTILE_SITE_KEY: text(process.env.SANDBOX_STAGING_TURNSTILE_SITE_KEY),
        TURNSTILE_REQUIRED: text('true'),
        TURNSTILE_SECRET_KEY: secret(),
        RESEND_API_KEY: secret(),
        AI_REFLECTION_API_KEY: secret(),
        AI_REFLECTION_PROVIDER: text(process.env.SANDBOX_STAGING_AI_REFLECTION_PROVIDER),
        AI_REFLECTION_BASE_URL: text(process.env.SANDBOX_STAGING_AI_REFLECTION_BASE_URL),
        AI_REFLECTION_MODEL: text(process.env.SANDBOX_STAGING_AI_REFLECTION_MODEL),
        AI_REFLECTION_PROVIDER_NAME: text(process.env.SANDBOX_STAGING_AI_REFLECTION_PROVIDER_NAME)
      }
    }
  };
}

// Public beta: one Worker + one D1 database on the existing account. These are
// beta-only identifiers (not secrets); the Turnstile secret stays outside source
// control and is uploaded at deploy time.
const betaConfig = {
  accountId: String(process.env.SANDBOX_BETA_ACCOUNT_ID ?? developmentAccountId).trim(),
  worker: {
    name: String(process.env.SANDBOX_BETA_WORKER_NAME ?? 'mhs-orbs-beta').trim(),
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
        id: String(process.env.SANDBOX_BETA_DATABASE_ID ?? '96e13d1b-c405-49cf-9a17-dbf54571a2ca').trim(),
        name: String(process.env.SANDBOX_BETA_DATABASE_NAME ?? 'mhs-orbs-beta').trim()
      },
      ENVIRONMENT: text('beta'),
      SANDBOX_RUNTIME: text('beta'),
      SANDBOX_SEASON_ID: text('season-beta-1'),
      SANDBOX_MAX_CATCH_UP_DAYS: text('30'),
      APP_BASE_URL: text(process.env.SANDBOX_BETA_APP_BASE_URL ?? 'https://mhs-orbs-beta.thecodeglobe2.workers.dev'),
      TURNSTILE_SITE_KEY: text(process.env.SANDBOX_BETA_TURNSTILE_SITE_KEY ?? '0x4AAAAAAHE_26URQGAd7OWO'),
      TURNSTILE_REQUIRED: text('true'),
      // Beta-only flags: show the verification link in the browser instead of
      // sending email, and auto-join verified accounts to the beta economy.
      BETA_LINK_VERIFICATION: text('true'),
      SANDBOX_BETA_AUTO_JOIN: text('true'),
      TURNSTILE_SECRET_KEY: secret()
    }
  }
};
export default ({ mode }) => {
  if (mode === 'production') return productionConfig();
  if (mode === 'staging') return stagingConfig();
  if (mode === 'beta') return betaConfig;
  return developmentConfig(mode);
};
