import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createLifeBackground,
  describeLifeBackground,
  normalizeLifeBackground,
  FAMILY_CIRCUMSTANCES,
  LIFE_ORIGINS,
  STARTING_RESOURCES
} from '../src/sim/life-background.js';

test('a profile seed deterministically produces the same fictional life background', () => {
  const first = createLifeBackground('practice-abc-123');
  const second = createLifeBackground('practice-abc-123');
  assert.deepEqual(second, first);
  assert.notDeepEqual(createLifeBackground('practice-other-seed'), first);
});

test('every background stays inside the fictional life contract', () => {
  const originIds = new Set(LIFE_ORIGINS.map(({ id }) => id));
  const familyIds = new Set(FAMILY_CIRCUMSTANCES.map(({ id }) => id));
  const resourceIds = new Set(STARTING_RESOURCES.map(({ id }) => id));
  const wallets = new Set();
  for (let index = 0; index < 200; index += 1) {
    const background = createLifeBackground(`practice-seed-${index}`);
    assert.ok([19, 20].includes(background.age), 'age is 19 or 20');
    assert.ok(originIds.has(background.originId), 'origin is a listed fictional origin');
    assert.ok(familyIds.has(background.familyCircumstanceId), 'family circumstance is a listed fictional option');
    assert.ok(resourceIds.has(background.startingResourcesId), 'starting resources are a listed fictional class');
    const resources = STARTING_RESOURCES.find(({ id }) => id === background.startingResourcesId);
    const [walletMin, walletMax] = resources.walletCents;
    const [savingsMin, savingsMax] = resources.savingsCents;
    assert.ok(
      background.startingWalletCents >= walletMin * 100 && background.startingWalletCents <= walletMax * 100,
      'starting wallet stays inside its class range'
    );
    assert.ok(
      background.startingSavingsCents >= savingsMin * 100 && background.startingSavingsCents <= savingsMax * 100,
      'starting savings stay inside their class range'
    );
    wallets.add(background.startingWalletCents);
  }
  assert.ok(wallets.size > 20, 'starting wealth actually varies across profiles');
});

test('the full range of fictional starting classes appears across many seeds', () => {
  const seen = new Set();
  for (let index = 0; index < 400; index += 1) {
    seen.add(createLifeBackground(`practice-wide-${index}`).startingResourcesId);
  }
  for (const { id } of STARTING_RESOURCES) {
    assert.ok(seen.has(id), `the ${id} starting class is reachable`);
  }
});

test('normalization keeps valid saved backgrounds and rejects malformed ones without throwing', () => {
  const background = createLifeBackground('practice-persist');
  assert.deepEqual(normalizeLifeBackground(background), background);
  assert.equal(normalizeLifeBackground(null), null);
  assert.equal(normalizeLifeBackground('text'), null);
  assert.equal(normalizeLifeBackground({ ...background, version: 2 }), null);
  assert.equal(normalizeLifeBackground({ ...background, age: 17 }), null);
  assert.equal(normalizeLifeBackground({ ...background, originId: 'born-on-mars' }), null);
  assert.equal(normalizeLifeBackground({ ...background, startingWalletCents: -5 }), null);
  assert.equal(normalizeLifeBackground({ ...background, startingSavingsCents: 1.5 }), null);
});

test('the profile description is plain, clearly fictional text', () => {
  const background = createLifeBackground('practice-describe');
  const description = describeLifeBackground(background);
  assert.match(description, /^Fictional (19|20)-year-old · (Born in NYC|Moved to NYC) · /);
  assert.match(description, /fictional/i);
  assert.equal(describeLifeBackground({ nope: true }), null);
});
