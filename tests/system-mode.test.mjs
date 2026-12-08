import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';

import {
  applyResolvedMode,
  resolveSystemMode,
  syncThemeColor,
  themeColorForMode,
  watchSystemMode
} from '../src/features/look-studio/system-mode.js';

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
    addListener(listener) {
      this.listener = listener;
    },
    removeListener(listener) {
      if (this.listener === listener) this.listener = null;
    },
    update(matches) {
      this.matches = matches;
      this.listener?.();
    }
  };
}

function windowWithScheme(dark, withThemeMeta = true) {
  const window = new Window();
  const scheme = mediaQuery(dark);
  window.matchMedia = (media) => (media === '(prefers-color-scheme: dark)' ? scheme : mediaQuery(false));
  if (withThemeMeta) {
    const meta = window.document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#000000');
    window.document.head.appendChild(meta);
  }
  return window;
}

test('resolveSystemMode follows the OS scheme and falls back to dark without matchMedia', () => {
  const lightWindow = windowWithScheme(false);
  const darkWindow = windowWithScheme(true);
  try {
    assert.equal(resolveSystemMode(lightWindow.document), 'light');
    assert.equal(resolveSystemMode(darkWindow.document), 'dark');
  } finally {
    lightWindow.happyDOM.abort();
    darkWindow.happyDOM.abort();
  }

  assert.equal(resolveSystemMode(null), 'dark');
  assert.equal(resolveSystemMode({ defaultView: {} }), 'dark', 'a view without matchMedia resolves dark');
});

test('themeColorForMode maps only light and dark values', () => {
  assert.equal(themeColorForMode('light'), '#f2f2f7');
  // Dark chrome follows the deep-navy canvas (#080d18) like the static tags in
  // index.html; it must not flip to pure black once JavaScript resolves the mode.
  assert.equal(themeColorForMode('dark'), '#080d18');
  assert.equal(themeColorForMode('system'), '#080d18', 'callers must resolve system mode first; unknown values stay dark');
});

test('syncThemeColor updates the meta content and tolerates a missing meta', () => {
  const window = windowWithScheme(false);
  try {
    assert.equal(syncThemeColor(window.document, 'light'), '#f2f2f7');
    assert.equal(window.document.querySelector('meta[name="theme-color"]').getAttribute('content'), '#f2f2f7');
    assert.equal(syncThemeColor(window.document, 'dark'), '#080d18');
    assert.equal(window.document.querySelector('meta[name="theme-color"]').getAttribute('content'), '#080d18');

    window.document.querySelector('meta[name="theme-color"]').remove();
    assert.equal(syncThemeColor(window.document, 'light'), null);
    assert.equal(syncThemeColor(null, 'light'), null);
  } finally {
    window.happyDOM.abort();
  }
});

test('syncThemeColor keeps both scheme-specific tags aligned without changing other metadata', () => {
  const window = windowWithScheme(false);
  try {
    window.document.querySelector('meta[name="theme-color"]').remove();
    const addMeta = (name, content, media) => {
      const meta = window.document.createElement('meta');
      meta.setAttribute('name', name);
      meta.setAttribute('content', content);
      if (media) meta.setAttribute('media', media);
      window.document.head.appendChild(meta);
      return meta;
    };
    addMeta('theme-color', '#080d18', '(prefers-color-scheme: dark)');
    addMeta('theme-color', '#f2f2f7', '(prefers-color-scheme: light)');
    const description = addMeta('description', 'unchanged description');

    assert.equal(syncThemeColor(window.document, 'light'), '#f2f2f7');
    assert.deepEqual(
      [...window.document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute('content')),
      ['#f2f2f7', '#f2f2f7']
    );
    assert.equal(syncThemeColor(window.document, 'dark'), '#080d18');
    assert.deepEqual(
      [...window.document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.getAttribute('content')),
      ['#080d18', '#080d18']
    );
    assert.equal(description.getAttribute('content'), 'unchanged description');
  } finally {
    window.happyDOM.abort();
  }
});

test('applyResolvedMode sets the resolved dataset pair and the browser chrome color', () => {
  const window = windowWithScheme(false);
  try {
    const root = window.document.documentElement;
    assert.equal(applyResolvedMode(root, 'light'), 'light');
    assert.equal(root.dataset.lookResolvedMode, 'light');
    assert.equal(root.dataset.lookLight, 'day');
    assert.equal(window.document.querySelector('meta[name="theme-color"]').getAttribute('content'), '#f2f2f7');

    assert.equal(applyResolvedMode(root, 'dark'), 'dark');
    assert.equal(root.dataset.lookResolvedMode, 'dark');
    assert.equal(root.dataset.lookLight, 'night');
    assert.equal(window.document.querySelector('meta[name="theme-color"]').getAttribute('content'), '#080d18');

    assert.equal(applyResolvedMode(null, 'light'), null);
  } finally {
    window.happyDOM.abort();
  }
});

test('watchSystemMode fires on OS scheme changes and removes its listener on cleanup', () => {
  const window = windowWithScheme(false);
  try {
    const seen = [];
    const stop = watchSystemMode(window.document, (mode) => seen.push(mode));
    assert.equal(typeof stop, 'function');

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.update(true);
    media.update(false);
    assert.deepEqual(seen, ['dark', 'light']);

    stop();
    assert.equal(media.listener, null, 'cleanup removes the scheme listener');
    media.update(true);
    assert.equal(seen.length, 2, 'no updates after cleanup');
  } finally {
    window.happyDOM.abort();
  }
});

test('watchSystemMode tolerates missing matchMedia and non-function handlers', () => {
  const window = new Window();
  try {
    delete window.matchMedia;
    assert.equal(typeof watchSystemMode(window.document, () => {}), 'function');
    assert.equal(typeof watchSystemMode(window.document, null), 'function');
  } finally {
    window.happyDOM.abort();
  }
});
