const freezeRecords = (records) => Object.freeze(records.map((record) => Object.freeze(record)));

export const SHARED_SCENARIO_STORAGE_KEY = 'mh-orbs-shared-scenario-progress:v1';

export const SHARED_SCENARIO = Object.freeze({
  id: 'school-pop-up-planning',
  title: 'Plan a school pop-up',
  prompt: 'Your student club is planning a one-day snack pop-up with a fictional $75 practice budget. Choose a first step that helps the team meet likely demand, cover costs, and leave room for a surprise. This is a learning simulation; no real money is involved.',
  lesson: 'Compare demand, costs, and a backup plan before deciding how to use a limited budget.',
  choices: freezeRecords([
    {
      id: 'survey-first',
      label: 'Ask classmates first',
      description: 'Collect a few quick preferences before choosing what to prepare.',
      tradeoff: 'A quick poll can reveal likely demand, but classmates may not buy what they say they want.'
    },
    {
      id: 'budget-first',
      label: 'Check the costs first',
      description: 'Estimate supplies and the number of sales needed to cover them.',
      tradeoff: 'Checking costs protects the budget, but unclear demand can still leave you with leftovers.'
    },
    {
      id: 'small-test',
      label: 'Try a small test batch',
      description: 'Start with a limited sample, then adjust using what you learn.',
      tradeoff: 'A small batch limits what you spend, but it may sell out before everyone gets a chance.'
    }
  ])
});

const OPPORTUNITIES = freezeRecords([
  {
    id: 'shared-flyer',
    title: 'A partner club offers to share your flyer',
    description: 'A school club can help reach more classmates if your team includes one lower-cost option.'
  },
  {
    id: 'bulk-window',
    title: 'A short bulk-price window opens',
    description: 'A fictional supplier offers a small discount today, but the extra supplies would need storage.'
  },
  {
    id: 'community-match',
    title: 'A community group offers a match',
    description: 'A school group can match a small part of your fictional proceeds if you share a simple plan for leftovers.'
  }
]);

const TWISTS = freezeRecords([
  {
    id: 'rainy-location',
    title: 'The table moves indoors',
    description: 'Rain changes the setup: there is less space, but more people pass by between classes.'
  },
  {
    id: 'early-demand',
    title: 'One item becomes popular early',
    description: 'Your first pick sells faster than expected, so the team must decide whether to use its backup option.'
  },
  {
    id: 'late-supplies',
    title: 'A supply arrives late',
    description: 'One planned item is delayed. A smaller menu keeps the plan moving without assuming extra funds.'
  }
]);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isValidStudentId = (studentId) => (
  typeof studentId === 'string'
  && studentId.trim().length > 0
  && studentId.length <= 128
);
const getChoiceIndex = (choiceId) => SHARED_SCENARIO.choices.findIndex(({ id }) => id === choiceId);

function stableIndex(value, length) {
  let hash = 5381;
  for (const character of value) {
    hash = ((hash * 33) ^ character.codePointAt(0)) >>> 0;
  }
  return hash % length;
}

function readStore(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { ok: false, error: 'Browser storage is not available.' };
  }

  try {
    const raw = storage.getItem(SHARED_SCENARIO_STORAGE_KEY);
    if (raw === null) return { ok: true, value: { version: 1, students: Object.create(null) } };

    const parsed = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.students)) {
      return { ok: false, error: 'Saved scenario progress could not be read; it was left unchanged.' };
    }

    return { ok: true, value: parsed };
  } catch {
    return { ok: false, error: 'Saved scenario progress could not be read; it was left unchanged.' };
  }
}

function buildProgress(studentId, choiceId, opportunityAccepted) {
  return {
    scenarioId: SHARED_SCENARIO.id,
    choiceId,
    opportunityAccepted,
    opportunityId: getStudentOpportunity(studentId).id,
    twistId: resolveStudentTwist(studentId, choiceId, opportunityAccepted).id
  };
}

export function getStudentOpportunity(studentId) {
  if (!isValidStudentId(studentId)) return null;
  return OPPORTUNITIES[stableIndex(studentId, OPPORTUNITIES.length)];
}

export function resolveStudentTwist(studentId, choiceId, opportunityAccepted) {
  const choiceIndex = getChoiceIndex(choiceId);
  if (!isValidStudentId(studentId) || choiceIndex < 0 || typeof opportunityAccepted !== 'boolean') return null;

  const studentIndex = stableIndex(`${studentId}:${SHARED_SCENARIO.id}`, TWISTS.length);
  const opportunityShift = opportunityAccepted ? 1 : 0;
  return TWISTS[(studentIndex + choiceIndex + opportunityShift) % TWISTS.length];
}

export function buildScenarioReflectionPrompt(choiceId, opportunityAccepted, twistId) {
  const choiceIndex = getChoiceIndex(choiceId);
  const twist = TWISTS.find(({ id }) => id === twistId);
  if (choiceIndex < 0 || typeof opportunityAccepted !== 'boolean' || !twist) return null;

  const choice = SHARED_SCENARIO.choices[choiceIndex];
  const opportunityResponse = opportunityAccepted ? 'used' : 'skipped';
  return `You chose “${choice.label}” and ${opportunityResponse} the opportunity. How would you adjust after “${twist.title}” while staying within the fictional $75 practice budget?`;
}

export function loadStudentScenarioProgress(storage, studentId) {
  if (!isValidStudentId(studentId)) return null;

  const result = readStore(storage);
  if (!result.ok) return null;
  const students = result.value.students;
  if (!hasOwn(students, studentId) || !isRecord(students[studentId])) return null;

  const scenarios = students[studentId];
  if (!hasOwn(scenarios, SHARED_SCENARIO.id)) return null;
  const saved = scenarios[SHARED_SCENARIO.id];
  if (!isRecord(saved) || getChoiceIndex(saved.choiceId) < 0 || typeof saved.opportunityAccepted !== 'boolean') return null;

  return buildProgress(studentId, saved.choiceId, saved.opportunityAccepted);
}

export function saveStudentScenarioProgress(storage, studentId, choiceId, opportunityAccepted) {
  if (!isValidStudentId(studentId) || getChoiceIndex(choiceId) < 0 || typeof opportunityAccepted !== 'boolean') {
    return { ok: false, error: 'Choose a valid student profile, scenario choice, and opportunity response.' };
  }
  if (!storage || typeof storage.setItem !== 'function') {
    return { ok: false, error: 'Browser storage is not available.' };
  }

  const result = readStore(storage);
  if (!result.ok) return { ok: false, error: result.error };

  const students = Object.assign(Object.create(null), result.value.students);
  const previousProfile = hasOwn(students, studentId) ? students[studentId] : Object.create(null);
  if (!isRecord(previousProfile)) {
    return { ok: false, error: 'Saved progress for this profile could not be read; it was left unchanged.' };
  }

  const scenarios = Object.assign(Object.create(null), previousProfile);
  if (hasOwn(scenarios, SHARED_SCENARIO.id)) {
    const previousScenario = scenarios[SHARED_SCENARIO.id];
    if (
      !isRecord(previousScenario)
      || getChoiceIndex(previousScenario.choiceId) < 0
      || typeof previousScenario.opportunityAccepted !== 'boolean'
    ) {
      return { ok: false, error: 'Saved progress for this scenario could not be read; it was left unchanged.' };
    }
  }

  scenarios[SHARED_SCENARIO.id] = { choiceId, opportunityAccepted };
  students[studentId] = scenarios;

  try {
    storage.setItem(SHARED_SCENARIO_STORAGE_KEY, JSON.stringify({ version: 1, students }));
  } catch {
    return { ok: false, error: 'Scenario progress could not be saved in this browser.' };
  }

  return { ok: true, progress: buildProgress(studentId, choiceId, opportunityAccepted) };
}
