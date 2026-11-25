import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveStudentScenarioProgress, SHARED_SCENARIOS } from '../src/sim/shared-scenarios.js';

async function loadSummaryModule() {
  try {
    return await import('../src/sim/scenario-progress-summary.js');
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.message.includes('scenario-progress-summary.js')) return {};
    throw error;
  }
}

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); }
  };
}

test('scenario picker summary shows saved plans only for the active student', async () => {
  const { getSavedScenarioIds } = await loadSummaryModule();
  assert.equal(typeof getSavedScenarioIds, 'function', 'saved-scenario summary is available');
  const storage = createStorage();
  assert.equal(saveStudentScenarioProgress(storage, 'alex', 'survey-first', true).ok, true);
  assert.equal(saveStudentScenarioProgress(storage, 'alex', 'save-first', false, 'first-paycheck-plan').ok, true);
  assert.equal(saveStudentScenarioProgress(storage, 'riley', 'small-test', false).ok, true);

  assert.deepEqual(getSavedScenarioIds(storage, 'alex'), ['school-pop-up-planning', 'first-paycheck-plan']);
  assert.deepEqual(getSavedScenarioIds(storage, 'riley'), ['school-pop-up-planning']);
  assert.deepEqual(getSavedScenarioIds(storage, 'new-student'), []);
  assert.deepEqual(getSavedScenarioIds(storage, ''), []);
});

test('summary never invents saved plans for unavailable or malformed browser storage', async () => {
  const { getSavedScenarioIds } = await loadSummaryModule();
  assert.equal(typeof getSavedScenarioIds, 'function', 'saved-scenario summary is available');
  const broken = { getItem() { throw new Error('storage blocked'); } };
  const corrupt = { getItem() { return '{invalid'; } };
  assert.deepEqual(getSavedScenarioIds(broken, 'alex'), []);
  assert.deepEqual(getSavedScenarioIds(corrupt, 'alex'), []);
  assert.deepEqual(getSavedScenarioIds(null, 'alex'), []);
  assert.ok(SHARED_SCENARIOS.length >= 2);
});
