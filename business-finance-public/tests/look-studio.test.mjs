import assert from 'node:assert/strict';
import { test } from 'node:test';

let studioApi = {};
try {
  studioApi = await import('../look-studio.js');
} catch {
  // A missing module is reported by the behavior assertions below, not as an import error.
}

const { createLookStore, normalizeLook, mountLookStudio } = studioApi;
const DEFAULT_LOOK = { palette: 'orbital', light: 'night', art: 'aurora' };
const STORAGE_KEY = 'mh-orbs-demo-look-studio:v1';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

test('look choices accept the curated combination and normalize unknown values safely', () => {
  assert.equal(typeof normalizeLook, 'function', 'look-studio.js must export normalizeLook');
  assert.deepEqual(normalizeLook({ palette: 'cobalt', light: 'day', art: 'orbit' }), {
    palette: 'cobalt', light: 'day', art: 'orbit'
  });
  assert.deepEqual(normalizeLook({ palette: 'injected', light: 'invalid', art: 'missing' }), DEFAULT_LOOK);
});

test('current look and named gallery entries persist in browser storage only', () => {
  assert.equal(typeof createLookStore, 'function', 'look-studio.js must export createLookStore');
  const storage = new MemoryStorage();
  const store = createLookStore(storage);
  const current = { palette: 'iris', light: 'dusk', art: 'wash' };
  assert.equal(store.setCurrent(current).persisted, true);
  assert.equal(store.save('After-school glow', current).persisted, true);
  const restored = createLookStore(storage).getState();
  assert.deepEqual(restored.current, current);
  assert.equal(restored.gallery.length, 1);
  assert.equal(restored.gallery[0].name, 'After-school glow');
  assert.deepEqual(restored.gallery[0].look, current);
  assert.deepEqual([...storage.values.keys()], [STORAGE_KEY]);
});

test('malformed local data falls back to the default look without throwing', () => {
  assert.equal(typeof createLookStore, 'function', 'look-studio.js must export createLookStore');
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, '{not-json');
  assert.deepEqual(createLookStore(storage).getState(), { current: DEFAULT_LOOK, gallery: [] });
});

test('gallery labels are trimmed, safely bounded, and removable by saved entry id', () => {
  assert.equal(typeof createLookStore, 'function', 'look-studio.js must export createLookStore');
  const storage = new MemoryStorage();
  const store = createLookStore(storage);
  const saveResult = store.save(`  ${'Calm '.repeat(12)}  `, DEFAULT_LOOK);
  assert.equal(saveResult.ok, true);
  const entry = saveResult.state.gallery[0];
  assert.ok(entry.name.length <= 36);
  assert.equal(entry.name, entry.name.trim());
  assert.equal(store.remove(entry.id).state.gallery.length, 0);
});

test('Look Studio exposes an activation-isolated controller for the demo UI', () => {
  assert.equal(typeof mountLookStudio, 'function', 'look-studio.js must export mountLookStudio');
});

test('Look Studio restores the neutral default outside demo mode without discarding saved preferences', () => {
  const storage = new MemoryStorage();
  const store = createLookStore(storage);
  const savedLook = { palette: 'iris', light: 'day', art: 'orbit' };
  store.setCurrent(savedLook);
  const message = { textContent: '', className: '' };
  const gallery = { addEventListener() {}, replaceChildren(...children) { this.children = children; } };
  const fakeDocument = {
    documentElement: { dataset: {} },
    getElementById(id) { return id === 'look-message' ? message : id === 'look-gallery-list' ? gallery : null; },
    querySelectorAll() { return []; },
    createElement() { return { className: '', textContent: '' }; }
  };

  const controller = mountLookStudio(store, fakeDocument);
  assert.equal(controller.getActive(), false);
  assert.deepEqual(fakeDocument.documentElement.dataset, { lookPalette: 'orbital', lookLight: 'night', lookArt: 'aurora' });
  controller.setActive(true);
  assert.equal(controller.getActive(), true);
  assert.deepEqual(fakeDocument.documentElement.dataset, { lookPalette: 'iris', lookLight: 'day', lookArt: 'orbit' });
  controller.setActive(false);
  assert.deepEqual(fakeDocument.documentElement.dataset, { lookPalette: 'orbital', lookLight: 'night', lookArt: 'aurora' });
  assert.deepEqual(store.getState().current, savedLook);
  assert.match(message.textContent, /fictional demo only/i);
});
