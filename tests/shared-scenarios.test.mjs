import assert from 'node:assert/strict';
import { test } from 'node:test';

const moduleUrl = new URL('../src/sim/shared-scenarios.js', import.meta.url);

async function loadSharedScenarios() {
  try {
    return await import(moduleUrl.href);
  } catch (error) {
    assert.fail(`The shared-scenario behavior should be available from its simulation module: ${error.message}`);
  }
}

function createStorage(entries = []) {
  const values = new Map(entries);
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    entries() { return [...values.entries()]; }
  };
}

test('the common scenario has a stable prompt and three distinct planning choices', async () => {
  const { SHARED_SCENARIO } = await loadSharedScenarios();

  assert.equal(SHARED_SCENARIO.id, 'school-pop-up-planning');
  assert.ok(SHARED_SCENARIO.prompt.length > 40);
  assert.deepEqual(
    SHARED_SCENARIO.choices.map(({ id }) => id),
    ['survey-first', 'budget-first', 'small-test']
  );
  assert.equal(new Set(SHARED_SCENARIO.choices.map(({ id }) => id)).size, 3);
});

test('each student plan choice has a distinct non-empty trade-off', async () => {
  const { SHARED_SCENARIO } = await loadSharedScenarios();

  const tradeoffs = SHARED_SCENARIO.choices.map(({ tradeoff }) => tradeoff);
  assert.ok(tradeoffs.every((tradeoff) => typeof tradeoff === 'string' && tradeoff.trim().length > 0));
  assert.equal(new Set(tradeoffs).size, SHARED_SCENARIO.choices.length);
});

test('student opportunities and outcome twists are repeatable but vary by student and choice', async () => {
  const { getStudentOpportunity, resolveStudentTwist } = await loadSharedScenarios();

  const firstOpportunity = getStudentOpportunity('student-0');
  const secondOpportunity = getStudentOpportunity('student-1');
  assert.deepEqual(firstOpportunity, getStudentOpportunity('student-0'));
  assert.notEqual(firstOpportunity.id, secondOpportunity.id);

  const firstTwist = resolveStudentTwist('student-0', 'survey-first', true);
  assert.deepEqual(firstTwist, resolveStudentTwist('student-0', 'survey-first', true));
  assert.notEqual(firstTwist.id, resolveStudentTwist('student-1', 'survey-first', true).id);
  assert.notEqual(firstTwist.id, resolveStudentTwist('student-0', 'budget-first', true).id);
  assert.notEqual(firstTwist.id, resolveStudentTwist('student-0', 'survey-first', false).id);
});

test('outcome reflection connects the saved choice and opportunity response to the twist', async () => {
  const { buildScenarioReflectionPrompt } = await loadSharedScenarios();

  assert.equal(
    buildScenarioReflectionPrompt?.('budget-first', false, 'early-demand'),
    'You chose “Check the costs first” and skipped the opportunity. How would you adjust after “One item becomes popular early” while staying within the fictional $75 practice budget?'
  );
  assert.equal(
    buildScenarioReflectionPrompt?.('survey-first', true, 'rainy-location'),
    'You chose “Ask classmates first” and used the opportunity. How would you adjust after “The table moves indoors” while staying within the fictional $75 practice budget?'
  );
});

test('outcome reflection is unavailable when the saved choice, response, or twist is invalid', async () => {
  const { buildScenarioReflectionPrompt } = await loadSharedScenarios();

  assert.equal(buildScenarioReflectionPrompt?.('not-a-choice', false, 'early-demand'), null);
  assert.equal(buildScenarioReflectionPrompt?.('budget-first', 'skip', 'early-demand'), null);
  assert.equal(buildScenarioReflectionPrompt?.('budget-first', false, 'not-a-twist'), null);
});

test('the built-in local profiles receive a spread across the available opportunities', async () => {
  const { getStudentOpportunity } = await loadSharedScenarios();
  const profileIds = ['test-student', 'test-admin', 'sample-jordan', 'sample-riley', 'sample-casey'];
  const assignments = profileIds.map((profileId) => getStudentOpportunity(profileId));

  assert.ok(assignments.every(Boolean));
  assert.equal(new Set(assignments.map(({ id }) => id)).size, 3);
});

test('scenario progress remains isolated by student and can be loaded again', async () => {
  const {
    SHARED_SCENARIO_STORAGE_KEY,
    loadStudentScenarioProgress,
    saveStudentScenarioProgress
  } = await loadSharedScenarios();
  const storage = createStorage();

  const first = saveStudentScenarioProgress(storage, 'student-0', 'survey-first', true);
  const second = saveStudentScenarioProgress(storage, 'student-1', 'small-test', false);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(storage.getItem(SHARED_SCENARIO_STORAGE_KEY) !== null, true);

  assert.equal(loadStudentScenarioProgress(storage, 'student-0').choiceId, 'survey-first');
  assert.equal(loadStudentScenarioProgress(storage, 'student-0').opportunityAccepted, true);
  assert.equal(loadStudentScenarioProgress(storage, 'student-1').choiceId, 'small-test');
  assert.equal(loadStudentScenarioProgress(storage, 'student-1').opportunityAccepted, false);

  const reloadedStorage = createStorage(storage.entries());
  assert.equal(loadStudentScenarioProgress(reloadedStorage, 'student-0').twistId, first.progress.twistId);
  assert.equal(loadStudentScenarioProgress(reloadedStorage, 'student-1').twistId, second.progress.twistId);
});

test('malformed saved progress is ignored and not silently overwritten', async () => {
  const {
    SHARED_SCENARIO_STORAGE_KEY,
    loadStudentScenarioProgress,
    saveStudentScenarioProgress
  } = await loadSharedScenarios();
  const malformed = '{not valid json';
  const storage = createStorage([[SHARED_SCENARIO_STORAGE_KEY, malformed]]);

  assert.equal(loadStudentScenarioProgress(storage, 'student-0'), null);
  const result = saveStudentScenarioProgress(storage, 'student-0', 'survey-first', true);
  assert.equal(result.ok, false);
  assert.equal(storage.getItem(SHARED_SCENARIO_STORAGE_KEY), malformed);
});

test('invalid choices do not overwrite an existing student decision', async () => {
  const {
    SHARED_SCENARIO_STORAGE_KEY,
    loadStudentScenarioProgress,
    saveStudentScenarioProgress
  } = await loadSharedScenarios();
  const storage = createStorage();
  assert.equal(saveStudentScenarioProgress(storage, 'student-0', 'survey-first', true).ok, true);
  const before = storage.getItem(SHARED_SCENARIO_STORAGE_KEY);

  const invalid = saveStudentScenarioProgress(storage, 'student-0', 'buy-real-shares', true);
  assert.equal(invalid.ok, false);
  assert.equal(storage.getItem(SHARED_SCENARIO_STORAGE_KEY), before);
  assert.equal(loadStudentScenarioProgress(storage, 'student-0').choiceId, 'survey-first');
});

test('recording scenario progress changes only its dedicated key, not wallet, ledger, or Look Studio data', async () => {
  const { SHARED_SCENARIO_STORAGE_KEY, saveStudentScenarioProgress } = await loadSharedScenarios();
  const walletAndLedger = JSON.stringify({ wallet_cents: 150000, savings_cents: 4000, activity: [{ kind: 'opening', amount_cents: 150000 }] });
  const lookStudio = JSON.stringify({ version: 1, style: 'liquid-glass', savedLooks: [] });
  const storage = createStorage([
    ['mh-orbs-local-demo-v1', walletAndLedger],
    ['mh-orbs-product-look-studio:v1', lookStudio]
  ]);

  const result = saveStudentScenarioProgress(storage, 'student-0', 'budget-first', true);

  assert.equal(result.ok, true);
  assert.equal(storage.getItem('mh-orbs-local-demo-v1'), walletAndLedger);
  assert.equal(storage.getItem('mh-orbs-product-look-studio:v1'), lookStudio);
  assert.notEqual(storage.getItem(SHARED_SCENARIO_STORAGE_KEY), null);
  assert.deepEqual(
    storage.entries().map(([key]) => key).sort(),
    ['mh-orbs-local-demo-v1', 'mh-orbs-product-look-studio:v1', SHARED_SCENARIO_STORAGE_KEY].sort()
  );
});

test('unavailable browser storage returns a save error instead of throwing', async () => {
  const { saveStudentScenarioProgress } = await loadSharedScenarios();
  const unavailable = {
    getItem() { throw new Error('storage blocked'); },
    setItem() { throw new Error('storage blocked'); }
  };

  assert.equal(saveStudentScenarioProgress(unavailable, 'student-0', 'survey-first', true).ok, false);
});
