import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';

import { STYLE_CATALOG, STYLE_IDS, DEFAULT_STYLE_ID } from '../src/features/look-studio/catalog.js';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_SCHEMA_VERSION,
  PREFERENCES_STORAGE_KEY,
  applyPreset,
  duplicatePreset,
  loadPreferences,
  removePreset,
  resolvePagePreferences,
  savePreset,
  savePreferences
} from '../src/features/look-studio/store.js';
import { applyPreferences } from '../src/features/look-studio/apply.js';
import { mountLookStudio } from '../src/features/look-studio/controller.js';
import { lookPreferencesForOnboarding } from '../src/features/onboarding/store.js';

const PREVIEW_STORAGE_KEY = 'mh-orbs-demo-look-studio:v1';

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

function luminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((part) => Number.parseInt(part, 16) / 255);
  const linear = (value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const [red, green, blue] = channels.map(linear);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function mediaQuery(initialMatches) {
  return {
    matches: initialMatches,
    listener: null,
    addEventListener(type, listener) {
      if (type === 'change') this.listener = listener;
    },
    removeEventListener(type, listener) {
      if (type === 'change' && this.listener === listener) this.listener = null;
    },
    update(matches) {
      this.matches = matches;
      this.listener?.({ matches });
    }
  };
}

test('STYLE_CATALOG exposes the exact 14 named styles with unique ids', () => {
  assert.deepEqual(STYLE_CATALOG.map(({ name }) => name), [
    'Minimalism',
    'Flat Design',
    'Material Design',
    'Fluent Design',
    'Glassmorphism',
    'Liquid Glass',
    'Neumorphism',
    'Claymorphism',
    'Neo-Brutalism',
    'Night Circuit',
    'Retro Chrome',
    'Bento Grid',
    'Aurora UI',
    'Isometric / Soft 3D'
  ]);
  assert.equal(new Set(STYLE_CATALOG.map(({ id }) => id)).size, 14);
});

test('empty storage starts with the solid-first Minimalism default and keeps color mode independent', () => {
  const preferences = loadPreferences(memoryStorage());
  assert.deepEqual(preferences, DEFAULT_PREFERENCES);
  assert.equal(DEFAULT_STYLE_ID, 'minimalism', 'the approved solid-first preset is the fresh-install default');
  assert.equal(preferences.global.style, 'minimalism');
  assert.equal(preferences.global.mode, 'dark');
  assert.equal(preferences.global.art, 'aurora');
  assert.equal(preferences.schemaVersion, PREFERENCES_SCHEMA_VERSION, 'the preference schema version is unchanged');
  assert.equal(PREFERENCES_STORAGE_KEY, 'mh-orbs-product-look-studio:v1', 'the preference storage key is unchanged');
  assert.deepEqual(preferences.pageOverrides, {});
  assert.deepEqual(preferences.presets, []);
});

test('existing Liquid Glass preferences and page overrides remain effective after the new default', () => {
  const stored = {
    schemaVersion: 1,
    global: {
      style: 'liquid-glass',
      mode: 'light',
      colors: { primary: '#123456', accent: '#abcdef' }
    },
    pageOverrides: { overview: { style: 'liquid-glass', colors: { accent: '#fedcba' } } },
    presets: []
  };
  const storage = memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify(stored) });

  const preferences = loadPreferences(storage);
  assert.equal(preferences.global.style, 'liquid-glass', 'saved preferences load unchanged');
  assert.equal(preferences.global.colors.primary, '#123456');
  assert.equal(resolvePagePreferences(preferences, 'overview').style, 'liquid-glass');
  assert.equal(resolvePagePreferences(preferences, 'overview').colors.accent, '#fedcba');
  assert.deepEqual(storage.writes, [], 'loading saved preferences must not rewrite or migrate storage');
});

test('all 14 style ids stay available and Liquid Glass remains explicitly selectable', () => {
  assert.equal(STYLE_IDS.length, 14);
  assert.deepEqual([...STYLE_IDS].sort(), [
    'aurora-ui',
    'bento-grid',
    'claymorphism',
    'cyberpunk',
    'flat-design',
    'fluent-design',
    'glassmorphism',
    'isometric-soft-3d',
    'liquid-glass',
    'material-design',
    'minimalism',
    'neo-brutalism',
    'neumorphism',
    'y2k-retro-futurism'
  ]);

  const window = new Window();
  window.document.body.innerHTML = `
    <button type="button" data-look-setting="style" data-look-value="liquid-glass" aria-pressed="false">Liquid Glass</button>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = memoryStorage();
  const root = window.document.documentElement;
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  try {
    window.document.querySelector('[data-look-setting="style"]').click();
    const saved = loadPreferences(storage);
    assert.equal(saved.global.style, 'liquid-glass', 'Liquid Glass saves as an explicit choice');
    assert.equal(root.dataset.lookStyle, 'liquid-glass', 'Liquid Glass applies when explicitly selected');
  } finally {
    cleanup();
    window.happyDOM.abort();
  }
});

test('corrupt JSON and unsupported schema versions fall back to safe defaults', () => {
  const corrupt = memoryStorage({ [PREFERENCES_STORAGE_KEY]: '{not-json' });
  const unsupported = memoryStorage({
    [PREFERENCES_STORAGE_KEY]: JSON.stringify({ schemaVersion: 99, global: { style: 'cyberpunk' } })
  });
  assert.deepEqual(loadPreferences(corrupt), DEFAULT_PREFERENCES);
  assert.deepEqual(loadPreferences(unsupported), DEFAULT_PREFERENCES);
});

test('storage read exceptions return defaults rather than escaping', () => {
  const storage = { getItem() { throw new Error('storage blocked'); } };
  assert.doesNotThrow(() => loadPreferences(storage));
  assert.deepEqual(loadPreferences(storage), DEFAULT_PREFERENCES);
});

test('a page change adopts preferences saved outside the controller', () => {
  const window = new Window();
  window.document.body.innerHTML = '<p id="look-message" role="status" aria-live="polite">Appearance settings are stored in this browser.</p>';
  const root = window.document.documentElement;
  const storage = memoryStorage();
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  try {
    assert.equal(root.dataset.lookMode, 'dark', 'the mount snapshot starts with the saved dark look');

    // Onboarding saves through the shared preference store without going
    // through this controller, then the next navigation re-applies the page.
    const onboardingLook = lookPreferencesForOnboarding(loadPreferences(storage), { accent: 'violet', mode: 'light' });
    const saved = savePreferences(onboardingLook, storage);
    assert.ok(saved.ok);
    window.dispatchEvent(new window.CustomEvent('mh-orbs:page-change', { detail: { page: 'overview' } }));

    assert.equal(root.dataset.lookMode, 'light', 'the page change adopts the externally saved mode');
    assert.equal(root.style.getPropertyValue('--look-color-primary'), '#b9a8ec', 'the page change adopts the externally saved accent color');
  } finally {
    cleanup();
    window.happyDOM.abort();
  }
});

test('mount warns when browser storage is unavailable and keeps safe defaults active', () => {
  const window = new Window();
  window.document.body.innerHTML = '<p id="look-message" role="status" aria-live="polite">Appearance settings are stored in this browser.</p>';
  const root = window.document.documentElement;
  const cleanup = mountLookStudio({
    root,
    storage: { getItem() { throw new Error('storage blocked'); } },
    matchMedia: () => mediaQuery(false)
  });

  assert.equal(root.dataset.lookStyle, 'minimalism');
  assert.match(window.document.getElementById('look-message').textContent, /storage is unavailable/i);
  assert.match(window.document.getElementById('look-message').className, /error/);

  cleanup();
  window.happyDOM.abort();
});

test('mount warns when stored preferences are malformed or unsupported and uses safe defaults', () => {
  const cases = [
    '{broken-json',
    JSON.stringify({ schemaVersion: 99, global: { style: 'cyberpunk' } })
  ];

  for (const raw of cases) {
    const window = new Window();
    window.document.body.innerHTML = '<p id="look-message" role="status" aria-live="polite">Appearance settings are stored in this browser.</p>';
    const root = window.document.documentElement;
    const cleanup = mountLookStudio({
      root,
      storage: memoryStorage({ [PREFERENCES_STORAGE_KEY]: raw }),
      matchMedia: () => mediaQuery(false)
    });

    assert.equal(root.dataset.lookStyle, 'minimalism');
    assert.match(window.document.getElementById('look-message').textContent, /could not be read/i);

    cleanup();
    window.happyDOM.abort();
  }
});

test('the product preference store never reads or overwrites the public preview key', () => {
  const previewValue = JSON.stringify({ current: { palette: 'iris', light: 'day', art: 'orbit' }, gallery: [] });
  const storage = memoryStorage({ [PREVIEW_STORAGE_KEY]: previewValue });
  assert.notEqual(PREFERENCES_STORAGE_KEY, PREVIEW_STORAGE_KEY);

  const preferences = loadPreferences(storage);
  savePreferences(preferences, storage);

  assert.deepEqual(storage.reads, [PREFERENCES_STORAGE_KEY]);
  assert.deepEqual(storage.writes, [PREFERENCES_STORAGE_KEY]);
  assert.equal(storage.values.get(PREVIEW_STORAGE_KEY), previewValue);
});

test('a page override deep-merges over global settings without mutating preferences', () => {
  const defaults = loadPreferences(memoryStorage());
  const preferences = {
    ...defaults,
    global: {
      ...defaults.global,
      style: 'cyberpunk',
      mode: 'dark',
      colors: { ...defaults.global.colors, primary: '#112233', accent: '#445566' }
    },
    pageOverrides: {
      overview: { style: 'minimalism', colors: { accent: '#ffeedd' } }
    }
  };
  const before = structuredClone(preferences);

  const overview = resolvePagePreferences(preferences, 'overview');
  assert.equal(overview.style, 'minimalism');
  assert.equal(overview.mode, 'dark');
  assert.equal(overview.colors.primary, '#112233');
  assert.equal(overview.colors.accent, '#ffeedd');
  assert.equal(resolvePagePreferences(preferences, 'activity').style, 'cyberpunk');
  assert.deepEqual(preferences, before);
});

test('changing light/dark/system mode does not replace the chosen visual style', () => {
  const defaults = loadPreferences(memoryStorage());
  const darkCyberpunk = {
    ...defaults,
    global: { ...defaults.global, style: 'cyberpunk', mode: 'dark' }
  };
  const lightCyberpunk = {
    ...darkCyberpunk,
    global: { ...darkCyberpunk.global, mode: 'light' }
  };
  assert.equal(resolvePagePreferences(darkCyberpunk, 'overview').style, 'cyberpunk');
  assert.equal(resolvePagePreferences(lightCyberpunk, 'overview').style, 'cyberpunk');
  assert.equal(resolvePagePreferences(lightCyberpunk, 'overview').mode, 'light');
});

test('invalid custom color input is discarded before applying CSS tokens', () => {
  const window = new Window();
  const preferences = {
    ...DEFAULT_PREFERENCES,
    global: {
      ...DEFAULT_PREFERENCES.global,
      colors: { ...DEFAULT_PREFERENCES.global.colors, primary: 'url(javascript:alert(1))' }
    }
  };
  applyPreferences(window.document.documentElement, preferences, 'overview');
  assert.equal(
    window.document.documentElement.style.getPropertyValue('--look-color-primary'),
    DEFAULT_PREFERENCES.global.colors.primary
  );
  window.happyDOM.abort();
});

test('custom colors receive an automatically chosen text color with WCAG AA contrast', () => {
  const window = new Window();
  const root = window.document.documentElement;
  const preferences = {
    ...DEFAULT_PREFERENCES,
    global: {
      ...DEFAULT_PREFERENCES.global,
      colors: { primary: '#7c3aed', secondary: '#eab308', accent: '#111827' }
    }
  };

  applyPreferences(root, preferences, 'overview');

  for (const token of ['primary', 'secondary', 'accent']) {
    const background = root.style.getPropertyValue(`--look-color-${token}`);
    const foreground = root.style.getPropertyValue(`--look-color-on-${token}`);
    assert.ok(contrastRatio(background, foreground) >= 4.5, `${token} foreground must meet 4.5:1 contrast`);
  }
  assert.equal(root.dataset.lookStyle, 'minimalism');
  assert.equal(root.dataset.lookMode, 'dark');
  window.happyDOM.abort();
});

test('savePreferences reports storage failure without throwing away normalized settings', () => {
  const storage = { setItem() { throw new Error('quota exceeded'); } };
  const result = savePreferences(DEFAULT_PREFERENCES, storage);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'storage-unavailable');
  assert.equal(result.preferences.global.style, 'minimalism');
});

test('saving a preset trims its name and stores an immutable settings snapshot', () => {
  const defaults = loadPreferences(memoryStorage());
  const preferences = {
    ...defaults,
    global: { ...defaults.global, style: 'neo-brutalism' }
  };
  const saved = savePreset(preferences, '  Bold Orbit  ');

  assert.notStrictEqual(saved, preferences);
  assert.equal(saved.presets[0].name, 'Bold Orbit');
  assert.equal(saved.presets[0].settings.global.style, 'neo-brutalism');
  assert.deepEqual(preferences.presets, []);
});

test('duplicating a preset gives it a new id and a separate settings snapshot', () => {
  const saved = savePreset(loadPreferences(memoryStorage()), 'Night look');
  const original = saved.presets[0];
  const duplicated = duplicatePreset(saved, original.id, 'Night look copy');
  const copy = duplicated.presets.find((preset) => preset.name === 'Night look copy');

  assert.equal(duplicated.presets.length, 2);
  assert.ok(copy);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.settings, original.settings);
  assert.equal(saved.presets.length, 1);
});

test('removing a preset returns a new preference value and preserves the input', () => {
  const saved = savePreset(loadPreferences(memoryStorage()), 'Night look');
  const removed = removePreset(saved, saved.presets[0].id);
  assert.notStrictEqual(removed, saved);
  assert.deepEqual(removed.presets, []);
  assert.equal(saved.presets.length, 1);
});

test('applying a preset restores its saved global and page settings', () => {
  const defaults = loadPreferences(memoryStorage());
  const source = {
    ...defaults,
    global: { ...defaults.global, style: 'aurora-ui', mode: 'dark' },
    pageOverrides: { overview: { style: 'minimalism' } }
  };
  const saved = savePreset(source, 'Aurora setup');
  const changed = {
    ...saved,
    global: { ...saved.global, style: 'flat-design', mode: 'light' },
    pageOverrides: {}
  };

  const applied = applyPreset(changed, saved.presets[0].id);
  assert.equal(applied.global.style, 'aurora-ui');
  assert.equal(applied.global.mode, 'dark');
  assert.equal(applied.pageOverrides.overview.style, 'minimalism');
  assert.equal(changed.global.style, 'flat-design');
});

test('saved looks render as labelled list items and preset names remain text', () => {
  const window = new Window();
  const maliciousName = '<img src=x onerror=alert(1)>';
  const stored = {
    schemaVersion: 1,
    global: { style: 'liquid-glass' },
    pageOverrides: {},
    presets: [{
      id: 'preset-safe-render',
      name: maliciousName,
      settings: { global: { style: 'cyberpunk' }, pageOverrides: {} },
      createdAt: '2026-11-01T00:00:00.000Z'
    }]
  };
  window.document.body.innerHTML = `
    <ul class="look-gallery-list" id="look-gallery-list" aria-label="Saved looks"></ul>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const cleanup = mountLookStudio({
    root: window.document.documentElement,
    storage: memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify(stored) }),
    matchMedia: () => mediaQuery(false)
  });

  const list = window.document.getElementById('look-gallery-list');
  assert.equal(list.firstElementChild.tagName, 'LI');
  assert.equal(list.querySelector('img'), null);
  assert.equal(list.querySelector('li h3').textContent, maliciousName);
  assert.equal(list.querySelectorAll('button[data-look-action]').length, 3);

  cleanup();
  window.happyDOM.abort();
});

test('mounted preset actions apply, duplicate, remove, reset, and reject stale ids', () => {
  const window = new Window();
  const stored = {
    schemaVersion: 1,
    global: { style: 'flat-design', mode: 'light' },
    pageOverrides: {},
    presets: [{
      id: 'preset-night-galaxy',
      name: 'Night Galaxy',
      settings: {
        global: { style: 'cyberpunk', mode: 'dark' },
        pageOverrides: { overview: { style: 'minimalism' } }
      },
      createdAt: '2026-11-01T00:00:00.000Z'
    }]
  };
  window.document.body.innerHTML = `
    <select data-look-scope>
      <option value="global">All pages</option>
      <option value="overview">Overview</option>
    </select>
    <button type="button" data-look-reset-page>Reset this page</button>
    <button type="button" data-look-reset-all>Reset appearance</button>
    <ul id="look-gallery-list" aria-label="Saved looks"></ul>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify(stored) });
  const root = window.document.documentElement;
  root.dataset.currentPage = 'overview';
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  const list = window.document.getElementById('look-gallery-list');

  list.querySelector('[data-look-action="apply"]').click();
  let preferences = loadPreferences(storage);
  assert.equal(preferences.global.style, 'cyberpunk');
  assert.equal(preferences.global.mode, 'dark');
  assert.equal(preferences.pageOverrides.overview.style, 'minimalism');

  list.querySelector('[data-look-action="duplicate"]').click();
  assert.equal(loadPreferences(storage).presets.length, 2);
  list.querySelector('[data-look-action="delete"]').click();
  assert.equal(loadPreferences(storage).presets.length, 1);

  const scope = window.document.querySelector('[data-look-scope]');
  scope.value = 'overview';
  scope.dispatchEvent(new window.Event('change', { bubbles: true }));
  window.document.querySelector('[data-look-reset-page]').click();
  assert.equal(Object.hasOwn(loadPreferences(storage).pageOverrides, 'overview'), false);

  window.document.querySelector('[data-look-reset-all]').click();
  preferences = loadPreferences(storage);
  assert.equal(preferences.global.style, 'minimalism', 'resetting all appearance restores the solid-first default');
  assert.equal(preferences.global.mode, 'dark');
  assert.deepEqual(preferences.pageOverrides, {});
  assert.equal(preferences.presets.length, 1);

  const writesBeforeStaleActions = storage.writes.length;
  for (const action of ['apply', 'duplicate', 'delete']) {
    const stale = window.document.createElement('button');
    stale.type = 'button';
    stale.dataset.lookAction = action;
    stale.dataset.lookId = 'missing-preset';
    root.append(stale);
    stale.click();
    assert.equal(storage.writes.length, writesBeforeStaleActions);
    assert.match(window.document.getElementById('look-message').textContent, /no longer available/i);
    stale.remove();
  }

  cleanup();
  window.happyDOM.abort();
});

test('every delegated appearance setting persists changes and supports an individual reset', () => {
  const window = new Window();
  const changes = [
    { path: 'colors.primary', type: 'color', value: '#123456' },
    { path: 'colors.secondary', type: 'color', value: '#654321' },
    { path: 'colors.accent', type: 'color', value: '#abcdef' },
    { path: 'mode', type: 'select', value: 'light' },
    { path: 'lighting', type: 'select', value: 'day' },
    { path: 'art', type: 'select', value: 'none' },
    { path: 'radius', type: 'range', value: 24, min: 8, max: 28, step: 1, output: ' px' },
    { path: 'border', type: 'select', value: 'bold' },
    { path: 'shadow', type: 'select', value: 'lifted' },
    { path: 'icons.size', type: 'range', value: 24, min: 14, max: 28, step: 1, output: ' px' },
    { path: 'icons.strokeWidth', type: 'range', value: 2.3, min: 1, max: 2.5, step: 0.1, output: ' px' },
    { path: 'typography', type: 'select', value: 'system' },
    { path: 'density', type: 'select', value: 'compact' },
    { path: 'motion', type: 'select', value: 'reduced' }
  ];
  const styleButtons = STYLE_CATALOG.map(({ id, name }) =>
    `<button type="button" data-look-setting="style" data-look-value="${id}" aria-pressed="false">${name}</button>`
  ).join('');
  const controls = changes.map((setting) => {
    const initial = setting.type === 'color'
      ? DEFAULT_PREFERENCES.global.colors[setting.path.split('.')[1]]
      : setting.path.split('.').reduce((value, key) => value[key], DEFAULT_PREFERENCES.global);
    const control = setting.type === 'color'
      ? `<input type="color" data-look-setting="${setting.path}" value="${initial}">`
      : setting.type === 'range'
        ? `<input type="range" data-look-setting="${setting.path}" min="${setting.min}" max="${setting.max}" step="${setting.step}" value="${initial}">`
        : `<select data-look-setting="${setting.path}"><option value="${initial}">Default</option><option value="${setting.value}">Changed</option></select>`;
    const output = setting.output
      ? `<output data-look-output-for="${setting.path}" data-look-output-suffix="${setting.output}"></output>`
      : '';
    return `${control}${output}<button type="button" data-look-reset-setting="${setting.path}" hidden>Reset</button>`;
  }).join('');
  window.document.body.innerHTML = `
    <div>${styleButtons}</div>
    <button type="button" data-look-reset-setting="style" hidden>Reset style</button>
    ${controls}
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = memoryStorage();
  const root = window.document.documentElement;
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  const readPath = (source, path) => path.split('.').reduce((value, key) => value[key], source);
  const styleChoices = [...root.querySelectorAll('[data-look-setting="style"]')];

  assert.equal(styleChoices.length, 14);
  for (const style of STYLE_CATALOG) {
    const choice = styleChoices.find((button) => button.dataset.lookValue === style.id);
    choice.click();
    assert.equal(loadPreferences(storage).global.style, style.id, `${style.name} saves through the delegated click handler`);
    assert.equal(root.dataset.lookStyle, style.id);
    assert.equal(styleChoices.filter((button) => button.getAttribute('aria-pressed') === 'true').length, 1);
  }
  const resetStyle = root.querySelector('[data-look-reset-setting="style"]');
  assert.equal(resetStyle.hidden, false);
  resetStyle.click();
  assert.equal(loadPreferences(storage).global.style, DEFAULT_PREFERENCES.global.style);
  assert.equal(resetStyle.hidden, true);

  for (const setting of changes) {
    const control = root.querySelector(`[data-look-setting="${setting.path}"]`);
    control.value = String(setting.value);
    control.dispatchEvent(new window.Event(setting.type === 'select' ? 'change' : 'input', { bubbles: true }));
    let preferences = loadPreferences(storage);
    assert.equal(readPath(preferences.global, setting.path), setting.value, `${setting.path} persists through its delegated event`);
    const reset = root.querySelector(`[data-look-reset-setting="${setting.path}"]`);
    assert.equal(reset.hidden, false, `${setting.path} exposes its reset only after changing`);
    if (setting.output) {
      assert.equal(root.querySelector(`[data-look-output-for="${setting.path}"]`).textContent, `${setting.value}${setting.output}`);
    }
    reset.click();
    preferences = loadPreferences(storage);
    assert.equal(readPath(preferences.global, setting.path), readPath(DEFAULT_PREFERENCES.global, setting.path), `${setting.path} resets to its default`);
    assert.equal(reset.hidden, true, `${setting.path} hides its reset after returning to default`);
  }

  cleanup();
  window.happyDOM.abort();
});

test('quick and named looks persist across a Look Studio controller remount', () => {
  const window = new Window();
  window.document.body.innerHTML = `
    <button type="button" data-look-quick-look="minimal" aria-pressed="false">Minimal</button>
    <form id="look-save-form"><input id="look-name"></form>
    <ul id="look-gallery-list" aria-label="Saved looks"></ul>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = memoryStorage();
  const root = window.document.documentElement;
  let cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });

  root.querySelector('[data-look-quick-look="minimal"]').click();
  assert.equal(loadPreferences(storage).global.style, 'minimalism');
  const name = window.document.getElementById('look-name');
  name.value = 'Phone comfort';
  window.document.getElementById('look-save-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(loadPreferences(storage).presets[0].name, 'Phone comfort');
  cleanup();

  cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  assert.equal(root.querySelector('[data-look-quick-look="minimal"]').getAttribute('aria-pressed'), 'true');
  assert.equal(loadPreferences(storage).global.style, 'minimalism');
  assert.equal(root.querySelector('#look-gallery-list li h3').textContent, 'Phone comfort');
  assert.equal(root.querySelectorAll('#look-gallery-list [data-look-action]').length, 3);

  cleanup();
  window.happyDOM.abort();
});

test('quick looks persist globally, preserve page overrides, update markers, and support per-setting reset', () => {
  const window = new Window();
  window.document.body.innerHTML = `
    <select data-look-scope aria-label="Apply appearance to">
      <option value="global">All pages</option>
      <option value="overview">Overview</option>
    </select>
    <button type="button" data-look-setting="style" data-look-value="cyberpunk" aria-pressed="false">Cyberpunk</button>
    <div data-look-preview-canvas></div>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = memoryStorage();
  const root = window.document.documentElement;
  const media = mediaQuery(true);
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => media });

  assert.equal(root.dataset.lookStyle, 'minimalism');
  const scope = window.document.querySelector('[data-look-scope]');
  scope.value = 'overview';
  scope.dispatchEvent(new window.Event('change', { bubbles: true }));
  window.document.querySelector('[data-look-setting="style"]').click();

  const saved = loadPreferences(storage);
  assert.equal(saved.global.style, 'minimalism');
  assert.equal(saved.pageOverrides.overview.style, 'cyberpunk');
  assert.equal(root.dataset.lookStyle, 'minimalism', 'the current Look Studio page keeps its own resolved appearance');
  assert.equal(window.document.querySelector('[data-look-preview-canvas]').dataset.lookStyle, 'cyberpunk');
  assert.equal(window.document.querySelector('[data-look-setting="style"]').getAttribute('aria-pressed'), 'true');

  cleanup();
  window.happyDOM.abort();
});

test('system mode follows preference changes and removes its listener on cleanup', () => {
  const window = new Window();
  const media = mediaQuery(true);
  const cleanup = mountLookStudio({
    root: window.document.documentElement,
    storage: memoryStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({ schemaVersion: 1, global: { mode: 'system' } })
    }),
    matchMedia: () => media
  });

  assert.equal(window.document.documentElement.dataset.lookResolvedMode, 'dark');
  media.update(false);
  assert.equal(window.document.documentElement.dataset.lookResolvedMode, 'light');
  cleanup();
  assert.equal(media.listener, null);
  window.happyDOM.abort();
});

test('browser theme-color follows the applied document look but never the preview canvas', () => {
  const window = new Window();
  const themeMeta = window.document.createElement('meta');
  themeMeta.setAttribute('name', 'theme-color');
  themeMeta.setAttribute('content', '#000000');
  window.document.head.appendChild(themeMeta);
  window.document.body.innerHTML = `
    <select data-look-scope aria-label="Apply appearance to">
      <option value="global">All pages</option>
      <option value="overview">Overview</option>
    </select>
    <div data-look-preview-canvas></div>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const root = window.document.documentElement;
  const storage = memoryStorage({
    [PREFERENCES_STORAGE_KEY]: JSON.stringify({
      schemaVersion: 1,
      global: { mode: 'dark' },
      pageOverrides: { overview: { mode: 'light' } }
    })
  });
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  try {
    assert.equal(themeMeta.getAttribute('content'), '#000000', 'the dark document look drives dark browser chrome');

    const scope = window.document.querySelector('[data-look-scope]');
    scope.value = 'overview';
    scope.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(root.dataset.lookResolvedMode, 'dark', 'the document keeps its own resolved mode');
    assert.equal(window.document.querySelector('[data-look-preview-canvas]').dataset.lookResolvedMode, 'light',
      'the preview resolves the overview override');
    assert.equal(themeMeta.getAttribute('content'), '#000000', 'the preview canvas must not clobber browser chrome');

    scope.value = 'global';
    scope.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(themeMeta.getAttribute('content'), '#000000');
  } finally {
    cleanup();
    window.happyDOM.abort();
  }
});

test('a light document look syncs light browser chrome from the controller path', () => {
  const window = new Window();
  const themeMeta = window.document.createElement('meta');
  themeMeta.setAttribute('name', 'theme-color');
  themeMeta.setAttribute('content', '#000000');
  window.document.head.appendChild(themeMeta);
  window.document.body.innerHTML = '<p id="look-message" role="status" aria-live="polite"></p>';
  const storage = memoryStorage({
    [PREFERENCES_STORAGE_KEY]: JSON.stringify({ schemaVersion: 1, global: { mode: 'light' } })
  });
  const cleanup = mountLookStudio({
    root: window.document.documentElement,
    storage,
    matchMedia: () => mediaQuery(false)
  });
  try {
    assert.equal(window.document.documentElement.dataset.lookResolvedMode, 'light');
    assert.equal(themeMeta.getAttribute('content'), '#f2f2f7');
  } finally {
    cleanup();
    window.happyDOM.abort();
  }
});

test('storage-unavailable preference changes still apply for the session with a status message', () => {
  const window = new Window();
  window.document.body.innerHTML = `
    <button type="button" data-look-setting="style" data-look-value="cyberpunk">Cyberpunk</button>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const storage = {
    getItem() { return null; },
    setItem() { throw new Error('storage blocked'); }
  };
  const cleanup = mountLookStudio({
    root: window.document.documentElement,
    storage,
    matchMedia: () => mediaQuery(false)
  });

  window.document.querySelector('[data-look-setting="style"]').click();
  assert.equal(window.document.documentElement.dataset.lookStyle, 'cyberpunk');
  assert.match(window.document.getElementById('look-message').textContent, /session|storage/i);
  cleanup();
  window.happyDOM.abort();
});


test('quick looks persist globally, preserve page overrides, update markers, and support per-setting reset', () => {
  const window = new Window();
  window.document.body.innerHTML = `
    <select data-look-scope aria-label="Apply appearance to">
      <option value="global">Everywhere</option>
      <option value="overview" data-look-page-scope-option="overview">Overview</option>
    </select>
    <button type="button" data-look-quick-look="light" aria-pressed="false">Light</button>
    <button type="button" data-look-reset-setting="mode" hidden>Reset mode</button>
    <button type="button" data-look-reset-setting="colors.primary" hidden>Reset primary</button>
    <button type="button" data-look-reset-setting="radius" hidden>Reset radius</button>
    <input type="color" data-look-setting="colors.primary" value="#e8c477">
    <input type="range" data-look-setting="radius" value="16">
    <output data-look-output-for="radius" data-look-output-suffix=" px">16 px</output>
    <div data-look-preview-canvas></div>
    <p id="look-message" role="status" aria-live="polite"></p>
  `;
  const stored = {
    schemaVersion: 1,
    global: { style: 'liquid-glass', mode: 'dark' },
    pageOverrides: { overview: { style: 'cyberpunk', colors: { primary: '#123456' } } },
    presets: []
  };
  const storage = memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify(stored) });
  const root = window.document.documentElement;
  root.dataset.currentPage = 'overview';
  const cleanup = mountLookStudio({ root, storage, matchMedia: () => mediaQuery(false) });
  const scope = window.document.querySelector('[data-look-scope]');
  const overviewOption = scope.querySelector('[value="overview"]');
  const preview = window.document.querySelector('[data-look-preview-canvas]');

  assert.match(overviewOption.textContent, /• customized/);
  assert.equal(overviewOption.dataset.hasOverride, 'true');
  assert.equal(root.dataset.lookStyle, 'cyberpunk');
  assert.equal(preview.dataset.lookStyle, 'liquid-glass');

  window.document.querySelector('[data-look-quick-look="light"]').click();
  let preferences = loadPreferences(storage);
  assert.equal(preferences.global.mode, 'light');
  assert.equal(preferences.global.style, 'minimalism');
  assert.deepEqual(preferences.pageOverrides.overview, stored.pageOverrides.overview);
  assert.equal(scope.value, 'global', 'quick looks apply to Everywhere');
  assert.equal(preview.dataset.lookStyle, 'minimalism');
  assert.equal(window.document.querySelector('[data-look-quick-look="light"]').getAttribute('aria-pressed'), 'true');
  assert.equal(root.dataset.lookStyle, 'cyberpunk', 'the page override remains in effect on its own page');

  window.document.querySelector('[data-look-reset-setting="mode"]').click();
  preferences = loadPreferences(storage);
  assert.equal(preferences.global.mode, 'dark');
  assert.equal(window.document.querySelector('[data-look-reset-setting="mode"]').hidden, true);

  scope.value = 'overview';
  scope.dispatchEvent(new window.Event('change', { bubbles: true }));
  const resetPrimary = window.document.querySelector('[data-look-reset-setting="colors.primary"]');
  assert.equal(resetPrimary.hidden, false);
  resetPrimary.click();
  preferences = loadPreferences(storage);
  assert.equal(Object.hasOwn(preferences.pageOverrides.overview.colors ?? {}, 'primary'), false);
  assert.equal(preferences.pageOverrides.overview.style, 'cyberpunk');
  assert.match(overviewOption.textContent, /• customized/, 'the dot stays while any page override remains');

  scope.value = 'global';
  scope.dispatchEvent(new window.Event('change', { bubbles: true }));
  const radius = window.document.querySelector('[data-look-setting="radius"]');
  radius.value = '24';
  radius.dispatchEvent(new window.Event('input', { bubbles: true }));
  preferences = loadPreferences(storage);
  assert.equal(preferences.global.radius, 24);
  assert.equal(window.document.querySelector('[data-look-output-for="radius"]').textContent, '24 px');
  assert.equal(window.document.querySelector('[data-look-reset-setting="radius"]').hidden, false);
  window.document.querySelector('[data-look-reset-setting="radius"]').click();
  assert.equal(loadPreferences(storage).global.radius, DEFAULT_PREFERENCES.global.radius);
  assert.equal(window.document.querySelector('[data-look-output-for="radius"]').textContent, `${DEFAULT_PREFERENCES.global.radius} px`);

  cleanup();
  window.happyDOM.abort();
});
