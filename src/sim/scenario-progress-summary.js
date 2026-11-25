import { loadStudentScenarioProgress, SHARED_SCENARIOS } from './shared-scenarios.js';

/** Return only plans that can be loaded for this profile, in catalog order. */
export function getSavedScenarioIds(storage, studentId) {
  return SHARED_SCENARIOS
    .filter(({ id }) => loadStudentScenarioProgress(storage, studentId, id) !== null)
    .map(({ id }) => id);
}
