import assert from 'node:assert/strict';
import { test } from 'node:test';

const imported = await import('../src/features/public-roster/store.js')
  .then((module) => ({ module }))
  .catch((error) => ({ error }));
const store = imported.module;
const rosterTest = (name, body) => test(name, { skip: !store }, body);

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  const reads = [];
  const writes = [];
  return {
    values,
    reads,
    writes,
    getItem(key) {
      reads.push(key);
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      writes.push(key);
      values.set(key, String(value));
    }
  };
}

test('the public roster store exposes its isolated versioned persistence API', () => {
  assert.ok(store, `The public roster store is not implemented yet (${imported.error?.code ?? 'module unavailable'}).`);
  for (const name of [
    'PUBLIC_ROSTER_STORAGE_KEY',
    'addPublicRosterEntry',
    'createEmptyPublicRoster',
    'loadPublicRosterState',
    'normalizePublicRoster',
    'removePublicRosterEntry',
    'savePublicRoster'
  ]) {
    assert.ok(name in store, `Missing public-roster export: ${name}`);
  }
});

rosterTest('a missing roster key loads an empty versioned roster without touching other app stores', () => {
  const { PUBLIC_ROSTER_STORAGE_KEY, createEmptyPublicRoster, loadPublicRosterState } = store;
  const storage = memoryStorage({
    'mh-orbs-local-demo-v1': 'demo-data',
    'mh-orbs-shared-scenario-progress:v1': 'scenario-progress',
    'mh-orbs-product-look-studio:v1': 'appearance-preferences'
  });

  assert.deepEqual(createEmptyPublicRoster(), { version: 1, entries: [] });
  assert.deepEqual(loadPublicRosterState(storage), {
    roster: { version: 1, entries: [] },
    status: 'empty'
  });
  assert.deepEqual(storage.reads, [PUBLIC_ROSTER_STORAGE_KEY]);
  assert.deepEqual([...storage.values.entries()], [
    ['mh-orbs-local-demo-v1', 'demo-data'],
    ['mh-orbs-shared-scenario-progress:v1', 'scenario-progress'],
    ['mh-orbs-product-look-studio:v1', 'appearance-preferences']
  ]);
});

rosterTest('saving writes only the versioned roster key and preserves demo, scenario, and appearance stores', () => {
  const { PUBLIC_ROSTER_STORAGE_KEY, savePublicRoster } = store;
  const storage = memoryStorage({
    'mh-orbs-local-demo-v1': 'demo-data',
    'mh-orbs-shared-scenario-progress:v1': 'scenario-progress',
    'mh-orbs-product-look-studio:v1': 'appearance-preferences'
  });

  const result = savePublicRoster({
    version: 1,
    entries: [{ id: 'club-1', alias: 'Skyline', role: 'officer' }]
  }, storage);

  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(storage.values.get(PUBLIC_ROSTER_STORAGE_KEY)), {
    version: 1,
    entries: [{ id: 'club-1', alias: 'Skyline', role: 'officer' }]
  });
  assert.deepEqual(storage.writes, [PUBLIC_ROSTER_STORAGE_KEY]);
  assert.equal(storage.values.get('mh-orbs-local-demo-v1'), 'demo-data');
  assert.equal(storage.values.get('mh-orbs-shared-scenario-progress:v1'), 'scenario-progress');
  assert.equal(storage.values.get('mh-orbs-product-look-studio:v1'), 'appearance-preferences');
});

rosterTest('loading an invalid version-one roster preserves the raw value rather than dropping entries', () => {
  const { PUBLIC_ROSTER_STORAGE_KEY, loadPublicRosterState } = store;
  const validEntry = { id: 'club-1', alias: 'Skyline', role: 'member' };
  const invalidPayloads = [
    { version: 1, entries: [validEntry, { id: 'bad-role', alias: 'Not allowed', role: 'admin' }] },
    { version: 1, entries: [validEntry, { id: 'club-1', alias: 'Duplicate ID', role: 'officer' }] },
    {
      version: 1,
      entries: Array.from({ length: 251 }, (_, index) => ({ id: `club-${index}`, alias: `Alias ${index}`, role: 'member' }))
    }
  ];

  for (const payload of invalidPayloads) {
    const raw = JSON.stringify(payload);
    const storage = memoryStorage({ [PUBLIC_ROSTER_STORAGE_KEY]: raw });
    assert.deepEqual(loadPublicRosterState(storage), {
      roster: { version: 1, entries: [] },
      status: 'invalid'
    });
    assert.equal(storage.values.get(PUBLIC_ROSTER_STORAGE_KEY), raw);
    assert.deepEqual(storage.writes, []);
  }
});

rosterTest('saving a semantically invalid roster fails without overwriting its existing value', () => {
  const { PUBLIC_ROSTER_STORAGE_KEY, savePublicRoster } = store;
  const existing = JSON.stringify({ version: 1, entries: [{ id: 'keep', alias: 'Existing', role: 'member' }] });
  const storage = memoryStorage({ [PUBLIC_ROSTER_STORAGE_KEY]: existing });

  const result = savePublicRoster({
    version: 1,
    entries: [{ id: 'keep', alias: 'Existing', role: 'member' }, { id: 'bad', alias: 'Invalid role', role: 'admin' }]
  }, storage);

  assert.deepEqual(result, { ok: false, error: 'invalid-roster', roster: null });
  assert.equal(storage.values.get(PUBLIC_ROSTER_STORAGE_KEY), existing);
  assert.deepEqual(storage.writes, []);
});

rosterTest('normalizing keeps only a valid public alias and club role, dropping personal and financial fields', () => {
  const { normalizePublicRoster } = store;
  const roster = normalizePublicRoster({
    version: 1,
    email: 'private@example.com',
    phone: '+1-555-0100',
    wallet_cents: 9800,
    savings_cents: 1200,
    entries: [
      {
        id: ' club-1 ',
        alias: '  Skyline  ',
        role: 'officer',
        legal_name: 'Private Person',
        email: 'private@example.com',
        phone: '+1-555-0100',
        student_id: 'STU-009',
        wallet_cents: 9800,
        savings_goal: { target_cents: 50000 },
        notes: 'private note'
      },
      { id: 'bad-role', alias: 'No Admin Field', role: 'admin' },
      { id: 'blank-alias', alias: '   ', role: 'member' },
      { id: 'long-alias', alias: 'x'.repeat(41), role: 'member' }
    ]
  });

  assert.deepEqual(roster, {
    version: 1,
    entries: [{ id: 'club-1', alias: 'Skyline', role: 'officer' }]
  });
});

rosterTest('adding a valid entry returns a new roster without mutating the blank default', () => {
  const { addPublicRosterEntry, createEmptyPublicRoster } = store;
  const empty = createEmptyPublicRoster();
  const result = addPublicRosterEntry(empty, {
    id: 'club-1',
    alias: '  Future Treasurer  ',
    role: 'treasurer'
  });

  assert.deepEqual(result, {
    ok: true,
    roster: { version: 1, entries: [{ id: 'club-1', alias: 'Future Treasurer', role: 'treasurer' }] }
  });
  assert.deepEqual(empty, { version: 1, entries: [] });
});

rosterTest('adding malformed aliases or an unrecognized role is rejected without changing the roster', () => {
  const { addPublicRosterEntry, createEmptyPublicRoster } = store;
  const empty = createEmptyPublicRoster();
  for (const entry of [
    { id: 'blank', alias: '  ', role: 'member' },
    { id: 'too-long', alias: 'x'.repeat(41), role: 'member' },
    { id: 'admin', alias: 'Club Admin', role: 'admin' },
    { id: '', alias: 'No ID', role: 'member' }
  ]) {
    const result = addPublicRosterEntry(empty, entry);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'invalid-entry');
    assert.deepEqual(result.roster, { version: 1, entries: [] });
  }
});

rosterTest('duplicate IDs cannot be added to the same roster', () => {
  const { addPublicRosterEntry } = store;
  const roster = { version: 1, entries: [{ id: 'club-1', alias: 'Skyline', role: 'member' }] };
  const result = addPublicRosterEntry(roster, { id: 'club-1', alias: 'North Star', role: 'officer' });

  assert.equal(result.ok, false);
  assert.equal(result.error, 'duplicate-id');
  assert.deepEqual(result.roster, roster);
});

rosterTest('removing one draft entry leaves the other entries intact', () => {
  const { removePublicRosterEntry } = store;
  const roster = {
    version: 1,
    entries: [
      { id: 'club-1', alias: 'Skyline', role: 'member' },
      { id: 'club-2', alias: 'North Star', role: 'officer' }
    ]
  };

  assert.deepEqual(removePublicRosterEntry(roster, 'club-1'), {
    version: 1,
    entries: [{ id: 'club-2', alias: 'North Star', role: 'officer' }]
  });
  assert.equal(roster.entries.length, 2);
});

rosterTest('roster mutations reject an invalid starting roster rather than filtering its existing entries', () => {
  const { addPublicRosterEntry, removePublicRosterEntry } = store;
  const invalid = {
    version: 1,
    entries: [
      { id: 'keep', alias: 'Existing', role: 'member' },
      { id: 'bad', alias: 'Invalid role', role: 'admin' }
    ]
  };

  assert.deepEqual(addPublicRosterEntry(invalid, { id: 'new', alias: 'New alias', role: 'officer' }), {
    ok: false,
    error: 'invalid-roster',
    roster: null
  });
  assert.equal(removePublicRosterEntry(invalid, 'keep'), null);
  assert.deepEqual(invalid.entries[0], { id: 'keep', alias: 'Existing', role: 'member' });
  assert.deepEqual(invalid.entries[1], { id: 'bad', alias: 'Invalid role', role: 'admin' });
});

rosterTest('corrupt or unsupported saved data is left untouched instead of silently overwritten', () => {
  const { PUBLIC_ROSTER_STORAGE_KEY, loadPublicRosterState } = store;
  for (const raw of [
    '{not-json',
    JSON.stringify({ version: 9, entries: [{ id: 'old', alias: 'Old draft', role: 'member' }] })
  ]) {
    const storage = memoryStorage({ [PUBLIC_ROSTER_STORAGE_KEY]: raw });
    assert.deepEqual(loadPublicRosterState(storage), {
      roster: { version: 1, entries: [] },
      status: 'invalid'
    });
    assert.equal(storage.values.get(PUBLIC_ROSTER_STORAGE_KEY), raw);
    assert.deepEqual(storage.writes, []);
  }
});

rosterTest('storage exceptions are reported instead of escaping', () => {
  const { loadPublicRosterState, savePublicRoster } = store;
  const unreadable = { getItem() { throw new Error('storage blocked'); } };
  assert.deepEqual(loadPublicRosterState(unreadable), {
    roster: { version: 1, entries: [] },
    status: 'unavailable'
  });

  const unwritable = { setItem() { throw new Error('quota exceeded'); } };
  const saved = savePublicRoster({ version: 1, entries: [] }, unwritable);
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'storage-unavailable');
});
