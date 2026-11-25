const freezeRecords = (records) => Object.freeze(records.map((record) => Object.freeze(record)));

export const SHARED_SCENARIO_STORAGE_KEY = 'mh-orbs-shared-scenario-progress:v1';

const SCHOOL_POP_UP_SCENARIO = Object.freeze({
  id: 'school-pop-up-planning',
  title: 'Plan a school pop-up',
  prompt: 'Your student club is planning a one-day snack pop-up with a fictional $75 practice budget. Choose a first step that helps the team meet likely demand, cover costs, and leave room for a surprise. This is a learning simulation; no real money is involved.',
  lesson: 'Compare demand, costs, and a backup plan before deciding how to use a limited budget.',
  reflectionConstraint: 'the fictional $75 practice budget',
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
  ]),
  opportunities: freezeRecords([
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
  ]),
  twists: freezeRecords([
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
  ])
});

const FIRST_PAYCHECK_SCENARIO = Object.freeze({
  id: 'first-paycheck-plan',
  title: 'Plan a first paycheck in NYC',
  prompt: 'You earn a fictional $180 paycheck from a weekend job in NYC. Before the next payday, you need to cover travel between home, school, and work, save toward a goal, and keep some flexible money. Choose a plan. This is a learning simulation; no real money is involved.',
  lesson: 'Give upcoming needs first claim on income, then compare savings and flexible spending. A plan may need to change when life does.',
  reflectionConstraint: 'the fictional $180 paycheck',
  choices: freezeRecords([
    {
      id: 'cover-the-commute',
      label: 'Set aside travel and essentials first',
      description: 'Protect the costs you expect before deciding what is left for savings or flexible spending.',
      tradeoff: 'You protect must-pay costs, but you may have less room to save or respond to a surprise.'
    },
    {
      id: 'save-first',
      label: 'Save $25 toward one goal',
      description: 'Move a small fixed amount toward a goal before using the rest of the paycheck.',
      tradeoff: 'Your goal gets a clear head start, but less cash stays flexible until the next payday.'
    },
    {
      id: 'split-the-pay',
      label: 'Split the paycheck across needs, saving, and spending',
      description: 'Make a simple plan for travel and essentials, a goal, and some flexible money.',
      tradeoff: 'You make room for each priority, but every part of the plan has a tighter limit.'
    }
  ]),
  opportunities: freezeRecords([
    {
      id: 'extra-shift',
      title: 'Your manager offers an extra shift',
      description: 'It could add fictional pay, but it also takes time from rest or schoolwork.'
    },
    {
      id: 'shared-ride',
      title: 'A family member offers one ride this week',
      description: 'It could free up some travel money for one trip, but you still need a backup commute plan.'
    },
    {
      id: 'free-lunch',
      title: 'A school event offers lunch one weekday',
      description: 'It can ease one food cost if the event fits your schedule, but it will not cover every meal.'
    }
  ]),
  twists: freezeRecords([
    {
      id: 'shift-cancelled',
      title: 'One weekend shift is canceled',
      description: 'Your next paycheck will be smaller than expected, so choose what to protect and what can wait.'
    },
    {
      id: 'school-supplies',
      title: 'A class project needs supplies before payday',
      description: 'An unplanned school cost arrives. Revisit flexible spending or savings without assuming extra money.'
    },
    {
      id: 'transit-delay',
      title: 'A train disruption lengthens one trip',
      description: 'Your commute takes longer and a backup ride may cost more. Decide which part of your plan can adjust.'
    }
  ])
});

const CAMPUS_JOB_STUDY_SCENARIO = Object.freeze({
  id: 'campus-job-study-plan',
  title: 'Balance a campus job and classes in NYC',
  prompt: 'A fictional part-time job near your NYC campus offers a few weekly shifts. Build a learning plan that protects class time, tests what fits, and leaves room for rest and commuting. This is a learning simulation; no real money is involved.',
  lesson: 'Compare time, learning, and flexibility before accepting a part-time work plan; a schedule can be revised when circumstances change.',
  reflectionConstraint: 'the fictional weekly work-and-study schedule',
  choices: freezeRecords([
    {
      id: 'protect-class-time',
      label: 'Protect class and study blocks first',
      description: 'Mark classes, study time, and commute windows before considering available work shifts.',
      tradeoff: 'You protect academic commitments, but fewer shifts may fit and the job may offer less scheduling flexibility.'
    },
    {
      id: 'take-more-shifts',
      label: 'Take the most workable shifts now',
      description: 'Accept the shifts that appear to fit, then adjust your study routine around the work schedule.',
      tradeoff: 'You get more work practice and structure, but a packed week can make rest or unexpected schoolwork harder to handle.'
    },
    {
      id: 'trial-schedule',
      label: 'Try a small schedule for one week',
      description: 'Start with a limited set of shifts and track how the plan affects classes, study, rest, and commuting.',
      tradeoff: 'A trial gives you evidence before committing, but you may have less work time and still need to renegotiate later.'
    }
  ]),
  opportunities: freezeRecords([
    {
      id: 'flexible-shift-window',
      title: 'The supervisor offers one flexible shift window',
      description: 'You can choose between two fictional shift windows, but the choice may change when you are free for study or rest.'
    },
    {
      id: 'campus-study-group',
      title: 'A campus study group invites you to join',
      description: 'The group can help you plan around classes, but its meeting time may overlap with one possible work shift.'
    },
    {
      id: 'career-center-worksheet',
      title: 'A campus adviser shares a schedule worksheet',
      description: 'The worksheet helps compare work, class, study, and commute blocks without predicting income or making a financial promise.'
    }
  ]),
  twists: freezeRecords([
    {
      id: 'exam-date-moves',
      title: 'An exam date moves earlier',
      description: 'Your study plan needs a protected block sooner than expected, so revisit which shift or activity can move.'
    },
    {
      id: 'shift-coverage-request',
      title: 'A coworker asks you to cover a shift',
      description: 'The request could add work practice, but it conflicts with a class, study block, or needed rest.'
    },
    {
      id: 'subway-delay',
      title: 'A subway delay lengthens your commute',
      description: 'One trip takes longer than planned. Adjust the schedule without assuming extra time, money, or guaranteed transit service.'
    }
  ])
});

export const SHARED_SCENARIOS = Object.freeze([
  SCHOOL_POP_UP_SCENARIO,
  FIRST_PAYCHECK_SCENARIO,
  CAMPUS_JOB_STUDY_SCENARIO
]);
export const SHARED_SCENARIO = SHARED_SCENARIOS[0];

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isValidStudentId = (studentId) => (
  typeof studentId === 'string'
  && studentId.trim().length > 0
  && studentId.length <= 128
);
const getScenario = (scenarioId = SHARED_SCENARIO.id) => (
  SHARED_SCENARIOS.find(({ id }) => id === scenarioId) ?? null
);
const getChoiceIndex = (choiceId, scenario = SHARED_SCENARIO) => (
  scenario.choices.findIndex(({ id }) => id === choiceId)
);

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

function buildProgress(studentId, scenario, choiceId, opportunityAccepted) {
  return {
    scenarioId: scenario.id,
    choiceId,
    opportunityAccepted,
    opportunityId: getStudentOpportunity(studentId, scenario.id).id,
    twistId: resolveStudentTwist(studentId, choiceId, opportunityAccepted, scenario.id).id
  };
}

export function getStudentOpportunity(studentId, scenarioId = SHARED_SCENARIO.id) {
  const scenario = getScenario(scenarioId);
  if (!isValidStudentId(studentId) || !scenario) return null;

  const assignmentKey = scenario.id === SHARED_SCENARIO.id
    ? studentId
    : `${studentId}:${scenario.id}`;
  return scenario.opportunities[stableIndex(assignmentKey, scenario.opportunities.length)];
}

export function resolveStudentTwist(studentId, choiceId, opportunityAccepted, scenarioId = SHARED_SCENARIO.id) {
  const scenario = getScenario(scenarioId);
  if (!scenario || !isValidStudentId(studentId) || getChoiceIndex(choiceId, scenario) < 0 || typeof opportunityAccepted !== 'boolean') {
    return null;
  }

  const studentIndex = stableIndex(`${studentId}:${scenario.id}`, scenario.twists.length);
  const opportunityShift = opportunityAccepted ? 1 : 0;
  return scenario.twists[(studentIndex + getChoiceIndex(choiceId, scenario) + opportunityShift) % scenario.twists.length];
}

export function buildScenarioReflectionPrompt(choiceId, opportunityAccepted, twistId, scenarioId = SHARED_SCENARIO.id) {
  const scenario = getScenario(scenarioId);
  if (!scenario || getChoiceIndex(choiceId, scenario) < 0 || typeof opportunityAccepted !== 'boolean') return null;

  const twist = scenario.twists.find(({ id }) => id === twistId);
  if (!twist) return null;

  const choice = scenario.choices[getChoiceIndex(choiceId, scenario)];
  const opportunityResponse = opportunityAccepted ? 'used' : 'skipped';
  return `You chose “${choice.label}” and ${opportunityResponse} the opportunity. How would you adjust after “${twist.title}” while staying within ${scenario.reflectionConstraint}?`;
}

export function loadStudentScenarioProgress(storage, studentId, scenarioId = SHARED_SCENARIO.id) {
  const scenario = getScenario(scenarioId);
  if (!isValidStudentId(studentId) || !scenario) return null;

  const result = readStore(storage);
  if (!result.ok) return null;
  const students = result.value.students;
  if (!hasOwn(students, studentId) || !isRecord(students[studentId])) return null;

  const scenarios = students[studentId];
  if (!hasOwn(scenarios, scenario.id)) return null;
  const saved = scenarios[scenario.id];
  if (!isRecord(saved) || getChoiceIndex(saved.choiceId, scenario) < 0 || typeof saved.opportunityAccepted !== 'boolean') return null;

  return buildProgress(studentId, scenario, saved.choiceId, saved.opportunityAccepted);
}

export function saveStudentScenarioProgress(storage, studentId, choiceId, opportunityAccepted, scenarioId = SHARED_SCENARIO.id) {
  const scenario = getScenario(scenarioId);
  if (!scenario || !isValidStudentId(studentId) || getChoiceIndex(choiceId, scenario) < 0 || typeof opportunityAccepted !== 'boolean') {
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
  if (hasOwn(scenarios, scenario.id)) {
    const previousScenario = scenarios[scenario.id];
    if (
      !isRecord(previousScenario)
      || getChoiceIndex(previousScenario.choiceId, scenario) < 0
      || typeof previousScenario.opportunityAccepted !== 'boolean'
    ) {
      return { ok: false, error: 'Saved progress for this scenario could not be read; it was left unchanged.' };
    }
  }

  scenarios[scenario.id] = { choiceId, opportunityAccepted };
  students[studentId] = scenarios;

  try {
    storage.setItem(SHARED_SCENARIO_STORAGE_KEY, JSON.stringify({ version: 1, students }));
  } catch {
    return { ok: false, error: 'Scenario progress could not be saved in this browser.' };
  }

  return { ok: true, progress: buildProgress(studentId, scenario, choiceId, opportunityAccepted) };
}
