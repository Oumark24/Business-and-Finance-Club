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

export function resolveSandboxRoute({ route, onboarding }) {
  if (route === 'onboarding') return { route: 'onboarding', locked: false };
  if (!canAccessSandbox(onboarding)) return { route: 'onboarding', locked: true };
  return { route, locked: false };
}
