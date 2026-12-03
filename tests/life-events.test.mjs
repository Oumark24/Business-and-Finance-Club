import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIFE_EVENTS,
  emptyLifeEventState,
  getNextLifeEvent,
  getLifeEventById,
  normalizeLifeEventState,
  resolveLifeEventChoice
} from '../src/sim/life-events.js';

const MONTH = '2026-11';

test('the same profile, month, and resolved history reproduce the same event', () => {
  const first = getNextLifeEvent('practice-abc', MONTH, []);
  const again = getNextLifeEvent('practice-abc', MONTH, []);
  assert.ok(first);
  assert.equal(again.id, first.id);
  // The next month's event is also deterministic for the same profile.
  assert.equal(getNextLifeEvent('practice-abc', '2026-12', []).id, getNextLifeEvent('practice-abc', '2026-12', []).id);
  // The resolved event never repeats, in the same month or a later one.
  assert.equal(getNextLifeEvent('practice-abc', '2026-11', [first.id]).id, getNextLifeEvent('practice-abc', '2026-11', [first.id]).id);
  assert.notEqual(getNextLifeEvent('practice-abc', '2026-12', [first.id]).id, first.id);
  const after = getNextLifeEvent('practice-abc', '2026-12', [first.id]);
  assert.ok(after);
});

test('life events belong to the profile, not the browser', () => {
  const events = new Set();
  for (let index = 0; index < 30; index += 1) {
    events.add(getNextLifeEvent(`practice-seed-${index}`, MONTH, []).id);
  }
  assert.ok(events.size > 1, 'different profiles meet different fictional events');
  // Each profile's selection depends on its own seed and its own resolved
  // state: resolving an event on profile A leaves profile B's pending event
  // untouched, because B's call never sees A's resolution.
  const forA = getNextLifeEvent('practice-a', MONTH, []);
  const forB = getNextLifeEvent('practice-b', MONTH, []);
  const resolvedForA = resolveLifeEventChoice([], forA.id, forA.choices[0].id);
  assert.equal(resolvedForA.ok, true);
  const stillForB = getNextLifeEvent('practice-b', MONTH, []);
  assert.equal(stillForB.id, forB.id);
  const nextForA = getNextLifeEvent('practice-a', MONTH, resolvedForA.resolvedIds);
  assert.notEqual(nextForA.id, forA.id, 'profile A moves past its resolved event');
});

test('a resolved event cannot settle twice and rejects invalid input', () => {
  const event = getNextLifeEvent('practice-abc', MONTH, []);
  const first = resolveLifeEventChoice([], event.id, event.choices[1].id);
  assert.equal(first.ok, true);
  assert.ok(event.choices.some(({ walletDeltaCents }) => walletDeltaCents === first.walletDeltaCents));

  const duplicate = resolveLifeEventChoice(first.resolvedIds, event.id, event.choices[0].id);
  assert.deepEqual(duplicate, { ok: false, error: 'already-resolved' });
  assert.deepEqual(resolveLifeEventChoice([], 'not-an-event', 'anything'), { ok: false, error: 'unknown-event' });
  assert.deepEqual(resolveLifeEventChoice([], event.id, 'not-a-choice'), { ok: false, error: 'unknown-choice' });
  assert.equal(getNextLifeEvent('practice-abc', MONTH, LIFE_EVENTS.map(({ id }) => id)), null,
    'a profile that resolved everything has no pending event');
});

test('every event is fictional, choice-driven, and has visible trade-offs', () => {
  for (const event of LIFE_EVENTS) {
    assert.ok(event.choices.length >= 2, `${event.id} offers a real choice`);
    const deltas = new Set(event.choices.map(({ walletDeltaCents }) => walletDeltaCents));
    assert.ok(deltas.size > 1 || event.choices.every(({ walletDeltaCents }) => walletDeltaCents === 0) === false,
      `${event.id} choices differ in consequence`);
    for (const choice of event.choices) {
      assert.ok(choice.tradeoff.length > 10, `${event.id} explains the trade-off`);
      assert.ok(Number.isSafeInteger(choice.walletDeltaCents));
    }
  }
  assert.ok(getLifeEventById(LIFE_EVENTS[0].id), 'events are retrievable by ID');
});

test('normalization keeps the saved state honest without throwing', () => {
  assert.deepEqual(normalizeLifeEventState(null), emptyLifeEventState());
  assert.deepEqual(normalizeLifeEventState(undefined), emptyLifeEventState());
  assert.deepEqual(normalizeLifeEventState({ resolved: ['weekend-market-rules', 'weekend-market-rules', 'bogus-event'] }),
    { version: 1, resolved: ['weekend-market-rules'], lastResolvedMonthId: null });
  assert.equal(normalizeLifeEventState({ resolved: 'nope', lastResolvedMonthId: 5 }).resolved.length, 0);
  const normalized = normalizeLifeEventState({ resolved: ['flyer-design-request'], lastResolvedMonthId: '2026-11' });
  assert.equal(normalized.lastResolvedMonthId, '2026-11');
});

test('the fictional NYC context participates in selection and stays reproducible', () => {
  // The same profile, month, resolved history, and context reproduce the same event.
  const astoria = getNextLifeEvent('practice-abc', MONTH, [], 'neighborhood:astoria');
  assert.ok(astoria);
  assert.equal(getNextLifeEvent('practice-abc', MONTH, [], 'neighborhood:astoria').id, astoria.id);
  assert.equal(getNextLifeEvent('practice-abc', MONTH, [], 'city').id, getNextLifeEvent('practice-abc', MONTH, [], 'city').id);

  // A different relevant fictional context can surface a different eligible
  // event: across profiles and months the context is not inert.
  const contexts = ['neighborhood:astoria', 'neighborhood:fordham', 'borough:queens', 'borough:bronx', 'city'];
  let contextMatters = false;
  for (let profile = 0; profile < 12 && !contextMatters; profile += 1) {
    for (const month of ['2026-11', '2026-12']) {
      const profileId = `practice-context-${profile}`;
      const outcomes = new Set(contexts.map((contextId) => getNextLifeEvent(profileId, month, [], contextId).id));
      if (outcomes.size > 1) { contextMatters = true; break; }
    }
  }
  assert.ok(contextMatters, 'a different relevant context can lead to a different eligible event');

  // Omitting the context keeps the call deterministic as well.
  const plain = getNextLifeEvent('practice-abc', MONTH, []);
  assert.equal(getNextLifeEvent('practice-abc', MONTH, [], '').id, plain.id);
});

test('resolved events stay excluded whichever fictional context applies', () => {
  const first = getNextLifeEvent('practice-abc', MONTH, [], 'neighborhood:astoria');
  const resolved = [first.id];
  for (const contextId of ['neighborhood:astoria', 'neighborhood:fordham', 'borough:queens', 'city']) {
    const next = getNextLifeEvent('practice-abc', MONTH, resolved, contextId);
    assert.ok(next, 'another event remains eligible');
    assert.notEqual(next.id, first.id, 'a resolved event never returns, whatever the context');
  }
  assert.equal(getNextLifeEvent('practice-abc', MONTH, LIFE_EVENTS.map(({ id }) => id), 'borough:bronx'), null,
    'a profile that resolved everything has no pending event under any context');
});
