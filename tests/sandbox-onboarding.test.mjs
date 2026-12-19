import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ONBOARDING_STAGES,
  canAccessSandbox,
  nextOnboardingStage,
  resolveSandboxRoute
} from '../src/sandbox/domain/onboarding.js';

const incomplete = { completedStages: [] };
const partial = { completedStages: ['alias-path'] };
const complete = { completedStages: [...ONBOARDING_STAGES] };

test('navigation remains locked until three onboarding stages complete', () => {
  assert.equal(ONBOARDING_STAGES.length, 3);
  assert.deepEqual(ONBOARDING_STAGES, ['alias-path', 'starting-allocation', 'day-review']);

  assert.equal(canAccessSandbox(incomplete), false);
  assert.equal(canAccessSandbox(partial), false);
  assert.equal(canAccessSandbox(null), false);
  assert.equal(canAccessSandbox(undefined), false);
  assert.equal(canAccessSandbox(complete), true);
});

test('onboarding stages complete in order with a next-stage pointer', () => {
  assert.equal(nextOnboardingStage(incomplete), 'alias-path');
  assert.equal(nextOnboardingStage(partial), 'starting-allocation');
  assert.equal(nextOnboardingStage({ completedStages: ['alias-path', 'starting-allocation'] }), 'day-review');
  assert.equal(nextOnboardingStage(complete), null);
});

test('onboarding cannot be bypassed by direct URL selection', () => {
  // Direct navigation to any member destination while onboarding is
  // incomplete resolves to the onboarding gate, never the target route.
  for (const route of ['overview', 'finances', 'market', 'economy', 'research']) {
    const locked = resolveSandboxRoute({ route, onboarding: incomplete });
    assert.equal(locked.route, 'onboarding');
    assert.equal(locked.locked, true);
  }
  const partialLocked = resolveSandboxRoute({ route: 'finances', onboarding: partial });
  assert.equal(partialLocked.route, 'onboarding');
  assert.equal(partialLocked.locked, true);

  // Once all three stages are complete, normal navigation is allowed.
  for (const route of ['overview', 'finances', 'market', 'economy', 'research']) {
    const allowed = resolveSandboxRoute({ route, onboarding: complete });
    assert.equal(allowed.route, route);
    assert.equal(allowed.locked, false);
  }
  const onboardingRoute = resolveSandboxRoute({ route: 'onboarding', onboarding: incomplete });
  assert.equal(onboardingRoute.route, 'onboarding', 'the onboarding route itself stays reachable');
  assert.equal(onboardingRoute.locked, false);
});

test('completing a stage unlocks exactly the next stage', () => {
  let state = { completedStages: [] };
  for (const stage of ONBOARDING_STAGES) {
    assert.equal(nextOnboardingStage(state), stage);
    state = { completedStages: [...state.completedStages, stage] };
  }
  assert.equal(canAccessSandbox(state), true);
  assert.equal(nextOnboardingStage(state), null);
});
