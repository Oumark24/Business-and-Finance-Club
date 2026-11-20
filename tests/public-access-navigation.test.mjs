import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { compile } from 'svelte/compiler';
import { createServer } from 'vite';

import { mountPageRouter } from '../src/lib/page-routes.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const routes = [
  ['overview', 'Overview'],
  ['savings', 'Savings'],
  ['investing', 'Investing'],
  ['business', 'Business'],
  ['activity', 'Activity'],
  ['profile', 'Profile'],
  ['admin', 'Admin'],
  ['look-studio', 'Look Studio']
];
let vite;
let cacheDir;
let render;
let App;

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-public-navigation-vite-'));
  vite = await createServer({
    configFile: viteConfigPath,
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  ({ render } = await vite.ssrLoadModule('svelte/server'));
  ({ default: App } = await vite.ssrLoadModule('/src/App.svelte'));
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

function renderAt(url) {
  const browser = new Window({ url });
  const hadWindow = Object.hasOwn(globalThis, 'window');
  const previousWindow = globalThis.window;
  globalThis.window = browser;
  try {
    return render(App).body;
  } finally {
    if (hadWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
    browser.happyDOM.abort();
  }
}

function parsePage(html, url) {
  const browser = new Window({ url });
  browser.document.body.innerHTML = html;
  return browser;
}

function visible(element) {
  return Boolean(element) && !element.closest('[hidden]');
}

test('public shell compiles without a locally captured route-state warning', async () => {
  const source = await readFile(new URL('../src/PublicAccessShell.svelte', import.meta.url), 'utf8');
  const { warnings } = compile(source, {
    filename: 'src/PublicAccessShell.svelte',
    generate: 'client',
    dev: true
  });
  assert.deepEqual(
    warnings.filter(({ code }) => code === 'state_referenced_locally').map(({ code }) => code),
    []
  );
});

test('every direct public route has the right heading, selected navigation, and honest page state', () => {
  for (const [page, title] of routes) {
    const url = new URL('https://club.test/Business-and-Finance-Club/?campaign=club');
    url.searchParams.set('page', page);
    url.hash = 'access_token=preserved';
    const html = renderAt(url.href);
    const browser = parsePage(html, url.href);

    try {
      const main = browser.document.querySelector('main');
      const heading = [...(main?.querySelectorAll('h1') ?? [])].find(visible);
      assert.ok(heading, `${page} must render a visible page heading`);
      assert.equal(heading.textContent.trim(), title);
      assert.equal(heading.getAttribute('tabindex'), '-1', `${page} heading should receive focus after route changes`);
      assert.ok(
        [...browser.document.querySelectorAll(`button[data-portal-target="${page}"]`)].some((button) => button.getAttribute('aria-current') === 'page'),
        `${page} navigation item must be selected`
      );
      if (page === 'look-studio') {
        const moreToggle = browser.document.querySelector('#public-more-toggle');
        assert.equal(moreToggle?.getAttribute('aria-label'), 'More pages, current page Look Studio');
        assert.equal(moreToggle?.getAttribute('aria-expanded'), 'true');
      }

      const visibleForms = [...browser.document.querySelectorAll('form')].filter(visible);
      if (page === 'look-studio') {
        assert.equal(visibleForms.length, 1, 'Look Studio is the only public route with editable local controls');
        assert.equal(visibleForms[0].id, 'look-save-form');
        assert.ok(browser.document.querySelector('[data-look-setting="style"]'), 'Look Studio keeps the local style controls');
        assert.equal(browser.document.querySelector('section[data-access-state="needed"]'), null, 'local appearance settings do not require account access');
      } else {
        assert.equal(visibleForms.length, 0, `${page} must not show operational or account forms`);
        const accessState = [...browser.document.querySelectorAll('section[data-access-state="needed"]')].find(visible);
        assert.ok(accessState, `${page} must show its truthful access-needed state`);
        assert.match(accessState.textContent, /access needed/i);
        assert.match(accessState.textContent, /does not load|not loaded/i);
      }

      assert.equal(browser.document.querySelector('#auth-view, #login-form, #signup-form, #password-setup-form'), null);
      assert.equal(browser.document.querySelector('.balance-card, .activity-row, .admin-metric, [data-member-record], [data-financial-action], [data-admin-control]'), null);
      assert.match(url.search, /campaign=club/);
      assert.equal(url.hash, '#access_token=preserved');
    } finally {
      browser.happyDOM.abort();
    }
  }
});

test('mobile navigation exposes four primary routes and an accessible secondary disclosure', () => {
  const url = 'https://club.test/Business-and-Finance-Club/';
  const browser = parsePage(renderAt(url), url);
  try {
    const primary = browser.document.querySelector('#public-mobile-primary-nav');
    assert.ok(primary, 'the public shell needs a mobile bottom navigation');
    assert.equal(primary.querySelectorAll('button[data-portal-target]').length, 4);
    for (const page of ['overview', 'savings', 'investing', 'activity']) {
      assert.ok(primary.querySelector(`button[data-portal-target="${page}"]`), `missing primary route ${page}`);
    }

    const more = browser.document.querySelector('#public-more-toggle');
    const secondary = browser.document.querySelector('#public-secondary-nav');
    assert.ok(more && secondary, 'More must control a real secondary route list');
    assert.equal(more.getAttribute('aria-controls'), 'public-secondary-nav');
    assert.equal(more.getAttribute('aria-expanded'), 'false');
    assert.equal(secondary.hidden, true, 'secondary routes start collapsed');
    assert.equal(secondary.querySelectorAll('button[data-portal-target]').length, 4);
    for (const page of ['business', 'profile', 'admin', 'look-studio']) {
      assert.ok(secondary.querySelector(`button[data-portal-target="${page}"]`), `missing secondary route ${page}`);
    }
  } finally {
    browser.happyDOM.abort();
  }
});

test('public footer keeps the product identity and truthful public-view wording', () => {
  const url = 'https://club.test/Business-and-Finance-Club/';
  const browser = parsePage(renderAt(url), url);
  try {
    const footer = browser.document.querySelector('footer.footer');
    assert.ok(footer, 'the public shell must retain the shared app footer');
    assert.match(footer.textContent, /MH Orbs.*Business.*Finance Club/i);
    assert.match(footer.textContent, /member and financial information are not loaded/i);
    assert.doesNotMatch(footer.textContent, /demo|sample|simulated units/i);
  } finally {
    browser.happyDOM.abort();
  }
});

test('rendered public navigation preserves unrelated query/hash state and responds to popstate', () => {
  const initialUrl = 'https://club.test/Business-and-Finance-Club/?page=overview&type=recovery&campaign=club#access_token=abc';
  const browser = new Window({ url: initialUrl });
  const hadWindow = Object.hasOwn(globalThis, 'window');
  const previousWindow = globalThis.window;
  globalThis.window = browser;
  let cleanup;
  try {
    browser.document.body.innerHTML = render(App).body;
    const root = browser.document.querySelector('[data-public-access-shell]');
    assert.ok(root, 'the route controls must belong to the public root shell');
    const seenPages = [];
    cleanup = mountPageRouter({ root, onPageChange: (page) => seenPages.push(page) });
    assert.deepEqual(seenPages, ['overview']);

    const savingsButton = root.querySelector('button[data-portal-target="savings"]');
    assert.ok(savingsButton, 'the public shell must render a savings route control');
    savingsButton.click();
    assert.equal(browser.location.search, '?page=savings&type=recovery&campaign=club');
    assert.equal(browser.location.hash, '#access_token=abc');
    assert.deepEqual(seenPages, ['overview', 'savings']);

    browser.history.replaceState({ page: 'business' }, '', '/Business-and-Finance-Club/?page=business&type=recovery&campaign=club#access_token=abc');
    browser.dispatchEvent(new browser.Event('popstate'));
    assert.equal(seenPages.at(-1), 'business', 'history navigation must update the active route');
    assert.equal(seenPages.length, 3, 'popstate handling must not add a duplicate route notification');
  } finally {
    cleanup?.();
    if (hadWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
    browser.happyDOM.abort();
  }
});
