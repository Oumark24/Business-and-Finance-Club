// Email delivery abstraction for verification and password recovery.
//
// Providers (selected with env.EMAIL_PROVIDER):
//   test      - test-only: appends messages to env.EMAIL_OUTBOX (an array).
//               Never usable in a deployed runtime.
//   console   - development only: logs metadata, never the message body or
//               token-bearing link. Requires ALLOW_CONSOLE_EMAIL=true and is
//               hard-disabled in deployed runtimes.
//   resend    - production provider via the Resend HTTPS API using fetch.
//               Requires env.RESEND_API_KEY and env.EMAIL_FROM.
//
// Every message currently carries a verification/recovery link. A valid
// APP_BASE_URL is therefore required before any provider accepts the message;
// otherwise delivery fails closed rather than sending a nonfunctional link.
// Raw tokens are never written to server logs (the test outbox is test data,
// not a log). Deployed runtime markers disable test/console delivery and HTTP
// application URLs through the shared runtime predicate.
//
// Required environment variables for deployed email delivery:
//   EMAIL_PROVIDER=resend
//   RESEND_API_KEY=<provider API key, stored as a Cloudflare secret>
//   EMAIL_FROM=<verified sender, e.g. sandbox@example.club>
//   APP_BASE_URL=<public base URL used to build verification/recovery links>

import { isDeployedRuntime } from './runtime.js';

export { isDeployedRuntime, isProductionRuntime } from './runtime.js';

export class EmailNotConfiguredError extends Error {
  constructor() {
    super('email_not_configured');
    this.name = 'EmailNotConfiguredError';
  }
}

export function requireAppBaseUrl(env) {
  const raw = String(env?.APP_BASE_URL ?? '').trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new EmailNotConfiguredError();
  }
  const requireHttps = isDeployedRuntime(env) || env?.EMAIL_PROVIDER === 'resend';
  const allowedProtocol = requireHttps ? url.protocol === 'https:' : url.protocol === 'https:' || url.protocol === 'http:';
  if (
    !allowedProtocol ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new EmailNotConfiguredError();
  }
  // Keep an optional path for subpath deployments, but never retain a query,
  // fragment, or credentials in a link base.
  return url.toString().replace(/\/+$/, '');
}

export function assertEmailDeliveryConfigured(env) {
  requireAppBaseUrl(env);
  const provider = env?.EMAIL_PROVIDER;
  if (provider === 'test') {
    if (isDeployedRuntime(env) || !Array.isArray(env.EMAIL_OUTBOX)) throw new EmailNotConfiguredError();
    return;
  }
  if (provider === 'console') {
    if (isDeployedRuntime(env) || env.ALLOW_CONSOLE_EMAIL !== 'true') throw new EmailNotConfiguredError();
    return;
  }
  if (provider === 'resend') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new EmailNotConfiguredError();
    return;
  }
  throw new EmailNotConfiguredError();
}

export async function sendEmail(env, { to, subject, text }) {
  // All current messages contain a token-bearing link. Validate before the
  // provider can persist or transmit the message.
  assertEmailDeliveryConfigured(env);
  const provider = env?.EMAIL_PROVIDER;

  if (provider === 'test') {
    if (isDeployedRuntime(env)) throw new EmailNotConfiguredError();
    if (!Array.isArray(env.EMAIL_OUTBOX)) throw new EmailNotConfiguredError();
    env.EMAIL_OUTBOX.push({ to, subject, text });
    return { delivery: 'test-outbox' };
  }

  if (provider === 'console') {
    if (isDeployedRuntime(env) || env.ALLOW_CONSOLE_EMAIL !== 'true') throw new EmailNotConfiguredError();
    // Do not print `text`: it contains the raw verification/reset token.
    // Never log recipient, subject, body, or token-bearing link metadata.
    console.info('[sandbox-email] development console delivery; sensitive fields omitted');
    return { delivery: 'console-log' };
  }

  if (provider === 'resend') {
    if (isDeployedRuntime(env) && !env.RESEND_API_KEY) throw new EmailNotConfiguredError();
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new EmailNotConfiguredError();
    // EMAIL_FETCH is a test-only injection point. Production uses the
    // Worker's global fetch and always calls Resend's documented HTTPS API.
    const fetcher = env?.EMAIL_FETCH ?? globalThis.fetch;
    if (typeof fetcher !== 'function') throw new Error('email_delivery_failed:unavailable');
    let response;
    try {
      response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text })
      });
    } catch {
      // Do not include response bodies or message text in errors: both can
      // contain verification/recovery tokens.
      throw new Error('email_delivery_failed:network');
    }
    if (!response?.ok) throw new Error(`email_delivery_failed:${response?.status ?? 'unknown'}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('email_delivery_failed:invalid_response');
    }
    // Resend's successful POST /emails response is a JSON object with a
    // provider message id. A bare HTTP 200 is not evidence of acceptance.
    if (!payload || typeof payload.id !== 'string' || payload.id.length === 0) {
      throw new Error('email_delivery_failed:invalid_response');
    }
    return { delivery: 'resend', providerId: payload.id };
  }

  throw new EmailNotConfiguredError();
}

export function emailSetupInstructions() {
  return (
    'Email delivery is not configured. Set EMAIL_PROVIDER=resend, RESEND_API_KEY, ' +
    'EMAIL_FROM, and a valid APP_BASE_URL as Cloudflare secrets/variables. ' +
    'For local development only, set EMAIL_PROVIDER=console and ALLOW_CONSOLE_EMAIL=true; ' +
    'console logs intentionally omit message bodies and tokens.'
  );
}
