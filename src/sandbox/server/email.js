// Email delivery abstraction for verification and password recovery.
//
// Providers (selected with env.EMAIL_PROVIDER):
//   test      - test-only: appends messages to env.EMAIL_OUTBOX (an array).
//               Never usable when ENVIRONMENT=production.
//   console   - development only: logs the message (including the link) to
//               the console. Requires env.ALLOW_CONSOLE_EMAIL === 'true' and
//               is hard-disabled when ENVIRONMENT=production.
//   resend    - production provider via the Resend HTTPS API using fetch.
//               Requires env.RESEND_API_KEY and env.EMAIL_FROM.
//
// If no provider is configured, delivery fails closed with
// 'email_not_configured'. The application never pretends an email was sent:
// callers receive an explicit delivery status and setup instructions.
//
// Required environment variables for production email delivery:
//   EMAIL_PROVIDER=resend
//   RESEND_API_KEY=<provider API key, stored as a Cloudflare secret>
//   EMAIL_FROM=<verified sender, e.g. sandbox@example.club>
//   APP_BASE_URL=<public base URL used to build verification/recovery links>

export class EmailNotConfiguredError extends Error {
  constructor() {
    super('email_not_configured');
    this.name = 'EmailNotConfiguredError';
  }
}

function isProduction(env) {
  return env?.ENVIRONMENT === 'production';
}

export async function sendEmail(env, { to, subject, text }) {
  const provider = env?.EMAIL_PROVIDER;

  if (provider === 'test') {
    if (isProduction(env)) throw new EmailNotConfiguredError();
    if (!Array.isArray(env.EMAIL_OUTBOX)) throw new EmailNotConfiguredError();
    env.EMAIL_OUTBOX.push({ to, subject, text });
    return { delivery: 'test-outbox' };
  }

  if (provider === 'console') {
    if (isProduction(env) || env.ALLOW_CONSOLE_EMAIL !== 'true') throw new EmailNotConfiguredError();
    // Development only: printing the link is the documented local workflow.
    console.info(`[sandbox-email:${to}] ${subject}\n${text}`);
    return { delivery: 'console-log' };
  }

  if (provider === 'resend') {
    if (isProduction(env) && !env.RESEND_API_KEY) throw new EmailNotConfiguredError();
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new EmailNotConfiguredError();
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text })
    });
    if (!response.ok) throw new Error(`email_delivery_failed:${response.status}`);
    return { delivery: 'resend' };
  }

  throw new EmailNotConfiguredError();
}

export function emailSetupInstructions() {
  return (
    'Email delivery is not configured. Set EMAIL_PROVIDER=resend, RESEND_API_KEY, ' +
    'EMAIL_FROM, and APP_BASE_URL as Cloudflare secrets/variables. ' +
    'For local development only, set EMAIL_PROVIDER=console and ALLOW_CONSOLE_EMAIL=true.'
  );
}
