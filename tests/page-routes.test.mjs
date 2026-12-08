import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as routes from '../src/lib/page-routes.js';

const validPages = ['overview', 'cash-flow', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio'];

test('pageFromUrl accepts each known portal page from a refreshed project-site URL', () => {
  for (const page of validPages) {
    assert.equal(routes.pageFromUrl?.(`https://club.test/Business-and-Finance-Club/?page=${page}`), page);
  }
  assert.equal(routes.pageFromUrl?.(new URL('https://club.test/Business-and-Finance-Club/?page=profile')), 'profile');
});

test('pageFromUrl defaults missing, unknown, case-mismatched, or duplicate routes to overview', () => {
  for (const input of [
    'https://club.test/Business-and-Finance-Club/',
    'https://club.test/Business-and-Finance-Club/?campaign=club',
    'https://club.test/Business-and-Finance-Club/?page=not-a-page',
    'https://club.test/Business-and-Finance-Club/?page=Admin',
    'https://club.test/Business-and-Finance-Club/?page=admin&page=savings'
  ]) {
    assert.equal(routes.pageFromUrl?.(input), 'overview', input);
  }
});

test('urlWithPage preserves auth callback parameters and token fragments while changing only the route', () => {
  const input = 'https://club.test/Business-and-Finance-Club/?page=overview&type=recovery&campaign=club#access_token=abc&refresh_token=xyz';
  assert.equal(
    routes.urlWithPage?.(input, 'savings'),
    '/Business-and-Finance-Club/?page=savings&type=recovery&campaign=club#access_token=abc&refresh_token=xyz'
  );
});

test('urlWithPage collapses duplicate page parameters and falls back to overview for unknown targets', () => {
  assert.equal(routes.urlWithPage?.('https://club.test/?page=admin&page=savings&campaign=club', 'activity'), '/?page=activity&campaign=club');
  assert.equal(routes.urlWithPage?.('https://club.test/?campaign=club', 'not-a-page'), '/?campaign=club&page=overview');
});

test('mountPageRouter initializes from the current URL, tracks nav and popstate, and cleans up listeners', () => {
  const initialHref = 'https://club.test/Business-and-Finance-Club/?page=overview&type=recovery#access_token=abc';
  let href = initialHref;
  const pushed = [];
  const listeners = new Map();
  const fakeWindow = {
    location: {
      get href() { return href; },
      set href(value) { href = value; }
    },
    history: {
      pushState(_state, _title, url) {
        pushed.push(String(url));
        href = new URL(String(url), href).href;
      }
    },
    addEventListener(type, listener) {
      const entries = listeners.get(type) ?? new Set();
      entries.add(listener);
      listeners.set(type, entries);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type) {
      for (const listener of listeners.get(type) ?? []) listener(new Event(type));
    }
  };
  const previousWindow = globalThis.window;
  globalThis.window = fakeWindow;

  try {
    const root = new EventTarget();
    const navButton = { hidden: false, disabled: false, dataset: { portalTarget: 'savings' } };
    root.closest = (selector) => selector === 'button[data-portal-target]' ? navButton : null;
    const changedRoutes = [];
    const cleanup = routes.mountPageRouter?.({
      root,
      onPageChange: (page, context) => changedRoutes.push({ page, source: context?.source })
    });

    assert.equal(typeof cleanup, 'function');
    assert.deepEqual(changedRoutes, [{ page: 'overview', source: 'initial' }]);

    root.dispatchEvent(new Event('click'));
    assert.equal(href, 'https://club.test/Business-and-Finance-Club/?page=savings&type=recovery#access_token=abc');
    assert.equal(pushed.length, 1);
    assert.deepEqual(changedRoutes, [
      { page: 'overview', source: 'initial' },
      { page: 'savings', source: 'navigation' }
    ]);

    fakeWindow.location.href = 'https://club.test/Business-and-Finance-Club/?page=business&type=recovery#access_token=abc';
    fakeWindow.dispatch('popstate');
    assert.deepEqual(changedRoutes, [
      { page: 'overview', source: 'initial' },
      { page: 'savings', source: 'navigation' },
      { page: 'business', source: 'history' }
    ]);
    assert.equal(pushed.length, 1, 'handling popstate must not create a new history entry');

    cleanup();
    root.dispatchEvent(new Event('click'));
    fakeWindow.location.href = 'https://club.test/Business-and-Finance-Club/?page=activity';
    fakeWindow.dispatch('popstate');
    assert.equal(pushed.length, 1);
    assert.deepEqual(changedRoutes, [
      { page: 'overview', source: 'initial' },
      { page: 'savings', source: 'navigation' },
      { page: 'business', source: 'history' }
    ]);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('re-selecting the active route reaches the shell without pushing duplicate history', () => {
  const initialHref = 'https://club.test/Business-and-Finance-Club/?page=overview&from=fixture';
  let href = initialHref;
  let pushes = 0;
  const fakeWindow = {
    location: {
      get href() { return href; },
      set href(value) { href = value; }
    },
    history: {
      pushState(_state, _title, url) {
        pushes += 1;
        href = new URL(String(url), href).href;
      }
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const previousWindow = globalThis.window;
  globalThis.window = fakeWindow;

  try {
    const root = new EventTarget();
    const navButton = { hidden: false, disabled: false, dataset: { portalTarget: 'overview' } };
    root.closest = (selector) => selector === 'button[data-portal-target]' ? navButton : null;
    const changedRoutes = [];
    const cleanup = routes.mountPageRouter?.({
      root,
      onPageChange: (page, context) => changedRoutes.push({ page, source: context?.source })
    });

    root.dispatchEvent(new Event('click'));
    assert.equal(pushes, 0, 'the active route does not create a duplicate history entry');
    assert.equal(href, initialHref, 'the active route leaves the URL unchanged');
    assert.deepEqual(changedRoutes, [
      { page: 'overview', source: 'initial' },
      { page: 'overview', source: 'navigation' }
    ], 'the shell still receives the same-page navigation so it can close the drawer');

    cleanup();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
