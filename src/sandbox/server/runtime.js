// Runtime markers shared by authentication and other security boundaries.
// Keep this module dependency-free so sessions and identity can import it
// without creating a circular module graph.

export function isProductionRuntime(env) {
  return env?.ENVIRONMENT === 'production' || env?.SANDBOX_RUNTIME === 'production';
}

// The public beta is deployed infrastructure with a reduced email setup: it
// still enforces secure cookies, Turnstile, and fail-closed rate limits, but
// verification links are returned to the registering browser instead of being
// emailed until an email provider is configured.
export function isBetaRuntime(env) {
  return env?.ENVIRONMENT === 'beta' || env?.SANDBOX_RUNTIME === 'beta';
}

export function betaLinkVerificationEnabled(env) {
  return isBetaRuntime(env) && env?.BETA_LINK_VERIFICATION === 'true';
}

export function betaAutoJoinEnabled(env) {
  return isBetaRuntime(env) && env?.SANDBOX_BETA_AUTO_JOIN === 'true';
}

// Staging is deployed infrastructure too. Callers that specifically need the
// production/production-like distinction can use isProductionRuntime; all
// security-sensitive boundaries use isDeployedRuntime so conflicting
// development markers cannot weaken staging or beta.
export function isDeployedRuntime(env) {
  return isProductionRuntime(env)
    || env?.ENVIRONMENT === 'staging' || env?.SANDBOX_RUNTIME === 'staging'
    || isBetaRuntime(env);
}
