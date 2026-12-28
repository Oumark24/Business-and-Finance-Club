// Deployment-only configuration checks. These deliberately return variable
// names, never values or secrets. Local development and test runtimes retain
// their existing health behavior; a deployed runtime must fail closed when
// authentication or email delivery cannot be configured safely.

import { betaLinkVerificationEnabled, isDeployedRuntime } from './runtime.js';

export function requiresDeploymentConfiguration(env) {
  return isDeployedRuntime(env);
}

function hasHttpsAppBaseUrl(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function deploymentConfigurationIssues(env = {}) {
  if (!requiresDeploymentConfiguration(env)) return [];
  const issues = [];
  if (!env.DB) issues.push('database_binding');
  if (!hasHttpsAppBaseUrl(env.APP_BASE_URL)) issues.push('app_base_url');
  // Beta link verification intentionally skips an email provider until one is
  // configured; production and staging still require Resend.
  if (!betaLinkVerificationEnabled(env)) {
    if (env.EMAIL_PROVIDER !== 'resend') issues.push('email_provider');
    if (typeof env.EMAIL_FROM !== 'string' || env.EMAIL_FROM.trim().length === 0) issues.push('email_from');
    if (typeof env.RESEND_API_KEY !== 'string' || env.RESEND_API_KEY.trim().length === 0) issues.push('resend_api_key');
  }
  const turnstileSecret = String(env.TURNSTILE_SECRET_KEY ?? env.TURNSTILE_SECRET ?? '').trim();
  if (!turnstileSecret) issues.push('turnstile_secret_key');
  if (typeof env.TURNSTILE_SITE_KEY !== 'string' || env.TURNSTILE_SITE_KEY.trim().length === 0) {
    issues.push('turnstile_site_key');
  }
  return issues;
}
