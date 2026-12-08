import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

import { formatCents, signedCents } from '../src/lib/format.js';
import { readUiPrefs, rememberLastPage, clearUiPrefs } from '../src/lib/ui-prefs.js';

const readProjectFile = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('mobile simulation reset button cannot shrink below a 44px touch target', () => {
  const responsive = readProjectFile('src/styles/responsive.css');
  const resetRule = responsive.match(/#reset-demo-button\s*\{([^}]*)\}/)?.[1] ?? '';
  // The floor comes from the --touch-min token (44px), like the rest of the
  // design system's touch-target guarantees.
  assert.match(resetRule, /(?:^|[;\s])min-width\s*:\s*var\(--touch-min\)\s*;/);
  assert.match(resetRule, /(?:^|[;\s])min-height\s*:\s*var\(--touch-min\)\s*;/);
});

test('budget stress sliders retain a 44px minimum touch target', () => {
  const overviewPage = readProjectFile('src/pages/OverviewPage.svelte');
  const rangeRule = overviewPage.match(/\.budget-stress-range\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rangeRule, /(?:^|[;\s])min-height\s*:\s*44px\s*;/);
});

test('mobile fallback storage warning uses compact vertical spacing when it must be shown', () => {
  const responsive = readProjectFile('src/styles/responsive.css');
  const statusRule = responsive.match(/\.demo-storage-status\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(statusRule, /(?:^|[;\s])margin-block\s*:\s*4px\s+0\s*;/);
});

test('formatCents renders dollars, negatives, and fallbacks consistently', () => {
  assert.equal(formatCents(123456), '$1,234.56');
  assert.equal(formatCents(-999), '-$9.99');
  assert.equal(formatCents(0), '$0.00');
  assert.equal(formatCents('not-a-number'), '$0.00');
  assert.equal(formatCents(500), '$5.00');
});

test('signedCents prefixes positive values and keeps negatives signed', () => {
  assert.equal(signedCents(2500), '+$25.00');
  assert.equal(signedCents(-2500), '-$25.00');
  assert.equal(signedCents(0), '$0.00');
});

test('ui prefs round-trip the last visited page through localStorage', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  try {
    assert.deepEqual(readUiPrefs(), {});
    rememberLastPage('savings');
    assert.equal(readUiPrefs().lastPage, 'savings');
    rememberLastPage('activity');
    assert.equal(readUiPrefs().lastPage, 'activity');
    clearUiPrefs();
    assert.deepEqual(readUiPrefs(), {});
  } finally {
    delete globalThis.localStorage;
  }
});

test('shell mounts the connectivity banner behind service worker events', () => {
  const shell = readProjectFile('src/AuthenticatedApp.svelte');
  assert.ok(shell.includes('<ConnectivityBanner />'), 'banner is mounted in the shell');
  const banner = readProjectFile('src/components/ConnectivityBanner.svelte');
  for (const hook of ['offline', 'online', 'mh-orbs:sw-update-ready', 'mh-orbs:sw-controller-changed']) {
    assert.ok(banner.includes(hook), `banner should listen for ${hook}`);
  }
  assert.match(banner, /window\.location\.reload/);
});

test('entry script dispatches service worker update events and resumes last page', () => {
  const mainJs = readProjectFile('src/main.js');
  assert.match(mainJs, /mh-orbs:sw-update-ready/);
  assert.match(mainJs, /controllerchange/);
  const shell = readProjectFile('src/AuthenticatedApp.svelte');
  assert.ok(shell.includes('rememberLastPage'), 'shell remembers the last page');
  assert.ok(shell.includes('replaceState'), 'shell can resume the saved page without pushing history');
});

test('brand home link explicitly opens Overview instead of restoring the previous page', () => {
  const topBar = readProjectFile('src/components/TopBar.svelte');
  assert.ok(topBar.includes('const homeUrl = `${import.meta.env.BASE_URL}?page=overview`;'));
});
