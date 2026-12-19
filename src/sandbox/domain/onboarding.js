// Required onboarding gate. Normal sandbox navigation stays locked until all
// three stages complete: alias/path preview, recorded starting-Orb allocation
// explanation, and guided simulated-day review. Direct URL selection cannot
// bypass the gate.

export const ONBOARDING_STAGES = ['alias-path', 'starting-allocation', 'day-review'];

export function canAccessSandbox(onboarding) {
  if (!onboarding || !Array.isArray(onboarding.completedStages)) return false;
  return ONBOARDING_STAGES.every((stage) => onboarding.completedStages.includes(stage));
}

export function nextOnboardingStage(onboarding) {
  const completed = onboarding?.completedStages ?? [];
  return ONBOARDING_STAGES.find((stage) => !completed.includes(stage)) ?? null;
}

// Auth pages must stay reachable while onboarding is locked; every other
// destination remains gated.
export const PUBLIC_AUTH_ROUTES = ['login', 'register', 'verify-email', 'forgot-password', 'reset-password'];

export function resolveSandboxRoute({ route, onboarding }) {
  if (route === 'onboarding') return { route: 'onboarding', locked: false };
  if (PUBLIC_AUTH_ROUTES.includes(route)) return { route, locked: false };
  if (!canAccessSandbox(onboarding)) return { route: 'onboarding', locked: true };
  return { route, locked: false };
}
