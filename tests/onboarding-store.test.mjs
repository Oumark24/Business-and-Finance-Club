import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GOALS,
  LEARNING_INTERESTS,
  ONBOARDING_STORAGE_KEY,
  ONBOARDING_LAST_PROFILE_KEY,
  ACCENTS,
  activeMemberIdFromDemo,
  createPracticeProfile,
  lookPreferencesForOnboarding,
  normalizeOnboardingState,
  loadOnboardingState,
  saveOnboardingState
} from '../src/features/onboarding/store.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

function completeProfile(overrides = {}) {
  return createPracticeProfile({
    id: 'practice-one', alias: 'Sky',
    goals: ['positive-cash-flow', 'one-month-reserve'], interests: ['investing'],
    boroughs: ['brooklyn'], neighborhoods: ['bushwick'], careers: ['tech'],
    mode: 'light', accent: 'mint', step: 5, completed: true, ...overrides
  });
}

test('onboarding offers exactly the three approved finance goals', () => {
  assert.deepEqual(GOALS.map(({ id }) => id), ['positive-cash-flow', 'one-month-reserve', 'stress-test']);
  assert.deepEqual(LEARNING_INTERESTS.map(({ id }) => id), ['investing', 'business', 'career', 'explore']);
  for (const { label } of GOALS) {
    assert.ok(label.length > 10, `goal ${label} states its meaning, not just a topic name`);
  }
});

test('an empty browser has no pre-seeded practice profiles or last profile', () => {
  const loaded = loadOnboardingState(new MemoryStorage());
  assert.deepEqual(loaded.state, { profiles: [], lastProfileId: null });
  assert.equal(loaded.status, 'empty');
});

test('profile normalization caps goals, interests and careers and filters non-NYC choices', () => {
  const state = normalizeOnboardingState({
    profiles: [{
      id: 'practice-one', alias: '  A very long nickname that should be capped  ',
      goals: ['positive-cash-flow', 'one-month-reserve', 'stress-test', 'saving'],
      interests: ['investing', 'business', 'career', 'explore', 'unknown'],
      boroughs: ['brooklyn', 'manhattan', 'brooklyn', 'los-angeles'],
      neighborhoods: ['bushwick', 'astoria', 'unknown'],
      careers: ['finance', 'tech', 'creative'], mode: 'system', accent: 'neon',
      step: 99, completed: true
    }],
    lastProfileId: 'missing-id'
  });
  assert.equal(state.profiles[0].alias.length, 24);
  assert.deepEqual(state.profiles[0].goals, ['positive-cash-flow', 'one-month-reserve', 'stress-test'],
    'all three approved goals are accepted and generic topics are not goals');
  assert.deepEqual(state.profiles[0].interests, ['investing', 'business', 'career'],
    'broader interests are separate and capped');
  assert.deepEqual(state.profiles[0].boroughs, ['brooklyn', 'manhattan']);
  assert.deepEqual(state.profiles[0].neighborhoods, ['bushwick']);
  assert.deepEqual(state.profiles[0].careers, ['finance', 'tech']);
  assert.equal(state.profiles[0].mode, 'dark');
  assert.equal(state.profiles[0].accent, 'gold');
  assert.equal(state.profiles[0].step, 5);
  assert.equal(state.profiles[0].completed, true);
  assert.equal(state.lastProfileId, null);
});

test('an alias-only profile keeps empty goal and interest selections', () => {
  const profile = createPracticeProfile({ id: 'practice-alias-only', alias: 'Ray' });
  assert.deepEqual(profile.goals, []);
  assert.deepEqual(profile.interests, []);
  assert.equal(profile.completed, false);
});

test('open-to-anywhere is exclusive and has no neighborhood selections', () => {
  const profile = createPracticeProfile({
    id: 'practice-anywhere', alias: 'Ari', boroughs: ['anywhere', 'queens'],
    neighborhoods: ['astoria']
  });
  assert.deepEqual(profile.boroughs, ['anywhere']);
  assert.deepEqual(profile.neighborhoods, []);
});

test('an incomplete profile keeps its current step and the selected profile survives reload', () => {
  const storage = new MemoryStorage();
  const profile = createPracticeProfile({ id: 'practice-saved', alias: 'Nova', step: 4, careers: ['finance'] });
  const saved = saveOnboardingState({ profiles: [profile], lastProfileId: profile.id }, storage);
  assert.equal(saved.ok, true);
  assert.equal(storage.getItem(ONBOARDING_LAST_PROFILE_KEY), profile.id);
  const loaded = loadOnboardingState(storage);
  assert.equal(loaded.status, 'loaded');
  assert.equal(loaded.state.lastProfileId, profile.id);
  assert.equal(loaded.state.profiles[0].step, 4);
  assert.equal(loaded.state.profiles[0].completed, false);
});

test('the profile record is stored separately from the last-selected ID', () => {
  const storage = new MemoryStorage();
  const profile = completeProfile();
  saveOnboardingState({ profiles: [profile], lastProfileId: profile.id }, storage);
  assert.deepEqual(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY)).profiles[0], profile);
});

test('malformed storage is ignored without inventing a tester profile', () => {
  const storage = new MemoryStorage();
  storage.setItem(ONBOARDING_STORAGE_KEY, '{bad json');
  storage.setItem(ONBOARDING_LAST_PROFILE_KEY, 'test-student');
  const loaded = loadOnboardingState(storage);
  assert.equal(loaded.status, 'invalid');
  assert.deepEqual(loaded.state, { profiles: [], lastProfileId: null });
});

test('unavailable browser storage returns an explicit non-persistence result', () => {
  const saved = saveOnboardingState({ profiles: [completeProfile()], lastProfileId: 'practice-one' }, {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  });
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'storage-unavailable');
  const loaded = loadOnboardingState(null);
  assert.equal(loaded.status, 'unavailable');
  assert.deepEqual(loaded.state, { profiles: [], lastProfileId: null });
});

test('a silent no-op write is not reported as persisted', () => {
  const storage = { getItem() { return null; }, setItem() {} };
  const saved = saveOnboardingState({ profiles: [completeProfile()], lastProfileId: 'practice-one' }, storage);

  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'storage-unconfirmed');
  assert.equal(loadOnboardingState(storage).status, 'empty');
});

test('a profile without a nickname cannot be marked complete', () => {
  assert.equal(createPracticeProfile({ id: 'practice-empty', completed: true }).completed, false);
});

test('incomplete progress saves, resumes with its selections, and stays separate per profile', () => {
  const storage = new MemoryStorage();
  const partial = createPracticeProfile({
    id: 'practice-one', alias: 'Nova', goals: ['one-month-reserve'],
    boroughs: ['brooklyn'], step: 4, completed: false
  });
  const other = createPracticeProfile({
    id: 'practice-two', alias: 'Kai', goals: ['positive-cash-flow', 'stress-test'], interests: ['career'],
    boroughs: ['queens'], step: 5, completed: true
  });
  const saved = saveOnboardingState({ profiles: [partial, other], lastProfileId: partial.id }, storage);
  assert.equal(saved.ok, true);
  assert.equal(saved.state.profiles[0].completed, false, 'progress saves as incomplete');
  assert.equal(saved.state.lastProfileId, 'practice-one', 'the in-progress profile is the one to resume');

  const resumed = loadOnboardingState(storage);
  assert.equal(resumed.status, 'loaded');
  assert.equal(resumed.state.profiles[0].alias, 'Nova');
  assert.deepEqual(resumed.state.profiles[0].goals, ['one-month-reserve']);
  assert.deepEqual(resumed.state.profiles[0].interests, []);
  assert.deepEqual(resumed.state.profiles[0].boroughs, ['brooklyn']);
  assert.equal(resumed.state.profiles[0].completed, false, 'an in-progress setup does not present itself as complete');
  assert.equal(resumed.state.lastProfileId, 'practice-one', 'the last local profile is offered for resume');
  assert.deepEqual(resumed.state.profiles.find((profile) => profile.id === 'practice-two').goals,
    ['positive-cash-flow', 'stress-test'], 'the finished profile keeps its own goal selections');

  const completed = createPracticeProfile({ ...resumed.state.profiles[0], step: 5, completed: true });
  const finished = saveOnboardingState({ profiles: [completed, other], lastProfileId: completed.id }, storage);
  assert.equal(finished.ok, true);
  assert.equal(finished.state.profiles[0].completed, true, 'resuming and finishing completes the setup');
  assert.equal(finished.state.profiles.find((profile) => profile.id === 'practice-two').alias, 'Kai', 'other profiles stay untouched');
});

test('onboarding appearance maps onto the existing Look Studio preferences', () => {
  const base = {
    schemaVersion: 1,
    global: { mode: 'dark', colors: { primary: '#e8c477', secondary: '#8bb4cf', accent: '#8ed0cb' }, radius: 16 },
    pageOverrides: {},
    presets: []
  };
  const mapped = lookPreferencesForOnboarding(base, { accent: 'violet', mode: 'light' });
  assert.equal(mapped.global.mode, 'light', 'the chosen mode applies device-wide');
  assert.equal(mapped.global.colors.primary, ACCENTS.find((item) => item.id === 'violet').color);
  assert.equal(mapped.global.colors.secondary, '#8bb4cf', 'colors the student did not choose stay as they were');
  assert.equal(mapped.global.radius, 16, 'the rest of the Look Studio settings stay untouched');
  assert.equal(base.global.mode, 'dark', 'the mapping never mutates the saved preferences');
});

test('unrecognized onboarding appearance values leave the Look Studio preferences as they are', () => {
  const base = {
    schemaVersion: 1,
    global: { mode: 'dark', colors: { primary: '#e8c477', secondary: '#8bb4cf', accent: '#8ed0cb' } },
    pageOverrides: {},
    presets: []
  };
  const mapped = lookPreferencesForOnboarding(base, { accent: 'neon', mode: 'system' });
  assert.deepEqual(mapped, base);
});

test('activeMemberIdFromDemo resolves the saved active member for onboarding saves', () => {
  const demoState = (activeMemberId, memberIds) => JSON.stringify({
    version: 1,
    active_member_id: activeMemberId,
    members: memberIds.map((id) => ({ id }))
  });
  const storage = (raw) => {
    const backend = new MemoryStorage();
    if (raw !== undefined) backend.setItem('mh-orbs-local-demo-v1', raw);
    return backend;
  };

  // A programmatic profile switch writes active_member_id before the DOM
  // select catches up; onboarding must follow the saved canonical value.
  assert.equal(activeMemberIdFromDemo(storage(demoState('practice-abc', ['test-student', 'practice-abc']))), 'practice-abc');
  assert.equal(activeMemberIdFromDemo(storage(demoState('test-admin', ['test-student', 'test-admin']))), 'test-admin');
  assert.equal(activeMemberIdFromDemo(storage(demoState('ghost-id', ['test-student']))), null, 'an active id without a member is rejected');
  assert.equal(activeMemberIdFromDemo(storage(demoState('', ['test-student']))), null);
  assert.equal(activeMemberIdFromDemo(storage('{broken-json')), null, 'an unreadable simulation save resolves to nothing');
  assert.equal(activeMemberIdFromDemo(storage()), null, 'a missing simulation save resolves to nothing');
  assert.equal(activeMemberIdFromDemo(new MemoryStorage()), null);
  assert.equal(activeMemberIdFromDemo(null), null);
});
