import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import { build } from 'vite';
import { after } from 'node:test';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const lookStudioStorageKey = 'mh-orbs-product-look-studio:v1';
const pages = ['overview', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio'];
let outputDirectory;
let clientBundleUrl;
let importSequence = 0;

test('mounted default client routes and saves Look Studio locally without auth or backend requests', async () => {
  outputDirectory = await mkdtemp(join(tmpdir(), 'mh-orbs-public-client-'));
  const previousFlag = process.env.VITE_MH_ORBS_AUTH_ENABLED;
  delete process.env.VITE_MH_ORBS_AUTH_ENABLED;
  try {
    await build({
      configFile: viteConfigPath,
      root: projectRoot,
      envDir: outputDirectory,
      logLevel: 'silent',
      build: {
        outDir: outputDirectory,
        emptyOutDir: true,
        rollupOptions: { input: join(projectRoot, 'src/main.js') }
      }
    });
  } finally {
    if (previousFlag === undefined) delete process.env.VITE_MH_ORBS_AUTH_ENABLED;
    else process.env.VITE_MH_ORBS_AUTH_ENABLED = previousFlag;
  }

  const scripts = (await readdir(join(outputDirectory, 'assets'))).filter((file) => file.endsWith('.js'));
  assert.equal(scripts.length, 1, 'the default client should have one product JavaScript entry');
  clientBundleUrl = pathToFileURL(join(outputDirectory, 'assets', scripts[0])).href;

  await withMountedClient(
    'https://club.test/Business-and-Finance-Club/?page=admin&campaign=client-qa&context=history#route-check',
    async ({ browser, networkAttempts, storageKeys }) => {
      const { document, location } = browser;
      assertPublicPage(browser, 'admin');
      assert.equal(new URL(location.href).searchParams.get('campaign'), 'client-qa');
      assert.equal(location.hash, '#route-check');

      for (const page of pages) {
        const routeButton = document.querySelector(`.public-desktop-nav button[data-portal-target="${page}"]`);
        assert.ok(routeButton, `the mounted public app must expose ${page} navigation`);
        routeButton.click();
        await settleClient(browser);
        assertPublicPage(browser, page);
        assert.equal(new URL(location.href).searchParams.get('page'), page);
        assert.equal(new URL(location.href).searchParams.get('campaign'), 'client-qa');
        assert.equal(new URL(location.href).searchParams.get('context'), 'history');
        assert.equal(location.hash, '#route-check');
      }

      assert.equal(document.querySelector('[data-look-setting="style"][data-look-value="liquid-glass"]')?.getAttribute('aria-pressed'), 'true');

      const minimalism = document.querySelector('[data-portal-page="look-studio"] [data-look-setting="style"][data-look-value="minimalism"]');
      assert.ok(minimalism, 'the real mounted Look Studio must expose its Minimalism choice');
      minimalism.click();
      await settleClient(browser);
      assert.equal(minimalism.getAttribute('aria-pressed'), 'true');

      const name = document.querySelector('#look-name');
      const saveForm = document.querySelector('#look-save-form');
      assert.ok(name && saveForm);
      name.value = 'Client Runtime Look';
      saveForm.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true }));
      await settleClient(browser);

      const stored = JSON.parse(browser.localStorage.getItem(lookStudioStorageKey));
      assert.equal(stored.global.style, 'minimalism');
      assert.equal(stored.presets[0]?.name, 'Client Runtime Look');
      assert.equal(document.querySelector('#look-gallery-list h3')?.textContent, 'Client Runtime Look');

      document.querySelector('.public-desktop-nav button[data-portal-target="overview"]').click();
      await settleClient(browser);
      assertPublicPage(browser, 'overview');
      document.querySelector('.public-desktop-nav button[data-portal-target="look-studio"]').click();
      await settleClient(browser);
      assertPublicPage(browser, 'look-studio');
      assert.equal(document.querySelector('[data-look-setting="style"][data-look-value="minimalism"]')?.getAttribute('aria-pressed'), 'true');
      assert.equal(document.querySelector('#look-gallery-list h3')?.textContent, 'Client Runtime Look');

      browser.history.pushState({}, '', '/Business-and-Finance-Club/?page=admin&campaign=client-qa&context=history#route-check');
      browser.dispatchEvent(new browser.Event('popstate'));
      await settleClient(browser);
      assertPublicPage(browser, 'admin');
      assert.equal(new URL(location.href).searchParams.get('campaign'), 'client-qa');
      assert.equal(location.hash, '#route-check');

      browser.history.pushState({}, '', '/Business-and-Finance-Club/?campaign=client-qa&context=history#route-check');
      browser.dispatchEvent(new browser.Event('popstate'));
      await settleClient(browser);
      assertPublicPage(browser, 'overview');
      assert.equal(new URL(location.href).searchParams.get('page'), null);
      assert.equal(new URL(location.href).searchParams.get('campaign'), 'client-qa');
      assert.equal(location.hash, '#route-check');

      assert.deepEqual(networkAttempts, [], 'public startup, navigation, and local Look Studio actions must not call fetch, XHR, WebSocket, EventSource, or sendBeacon');
      assert.ok(storageKeys.length > 0, 'Look Studio should use browser-local persistence');
      assert.ok(storageKeys.every((key) => key === lookStudioStorageKey), 'public startup must not read or write auth/session storage keys');
      assert.deepEqual(
        Array.from({ length: browser.localStorage.length }, (_, index) => browser.localStorage.key(index)),
        [lookStudioStorageKey],
        'only the Look Studio preferences record may exist in local storage'
      );
    }
  );

});

function assertPublicPage(browser, page) {
  const { document } = browser;
  const shell = document.querySelector('[data-public-access-shell]');
  assert.ok(shell, 'the client must mount the public shell');
  assert.equal(shell.dataset.currentPage, page);
  const heading = page === 'look-studio'
    ? document.querySelector('#look-studio-title')
    : document.querySelector('#public-page-title');
  assert.equal(heading?.textContent.trim(), page === 'look-studio' ? 'Look Studio' : page[0].toUpperCase() + page.slice(1));
  assert.equal(
    document.querySelector(`.public-desktop-nav button[data-portal-target="${page}"]`)?.getAttribute('aria-current'),
    'page'
  );

  const lookStudio = document.querySelector('[data-portal-page="look-studio"]');
  const visibleForms = [...document.querySelectorAll('form')].filter((form) => !form.closest('[hidden]'));
  if (page === 'look-studio') {
    assert.equal(lookStudio?.hidden, false);
    assert.equal(document.querySelector('section[data-access-state="needed"]'), null);
    assert.equal(visibleForms.length, 1);
    assert.equal(visibleForms[0].id, 'look-save-form');
    assert.equal(document.querySelectorAll('[data-look-setting="style"]').length, 14);
    const selectedStyles = [...document.querySelectorAll('[data-look-setting="style"]')]
      .filter((style) => style.getAttribute('aria-pressed') === 'true');
    assert.equal(selectedStyles.length, 1, 'exactly one local appearance style must be active');
  } else {
    assert.equal(lookStudio?.hidden, true);
    assert.equal(visibleForms.length, 0, `${page} must not show auth, account, or financial forms`);
    assert.ok(document.querySelector('section[data-access-state="needed"]')?.textContent.match(/Access needed/i));
  }

  assert.equal(document.querySelector('#auth-view, #login-form, #signup-form, #password-setup-form, #initial-admin-claim-form'), null);
  assert.equal(document.querySelector('[data-member-record], [data-financial-action], [data-admin-control]'), null);
}

async function withMountedClient(url, callback) {
  const browser = new Window({ url });
  browser.localStorage.clear();
  browser.document.body.innerHTML = '<div id="app"></div>';
  const restores = [];
  const networkAttempts = [];
  const storageKeys = [];

  try {
    for (const [name, value] of Object.entries({
      window: browser,
      document: browser.document,
      localStorage: browser.localStorage,
      Node: browser.Node,
      Element: browser.Element,
      HTMLElement: browser.HTMLElement,
      SVGElement: browser.SVGElement,
      Text: browser.Text,
      Comment: browser.Comment,
      Event: browser.Event,
      CustomEvent: browser.CustomEvent,
      MouseEvent: browser.MouseEvent,
      MutationObserver: browser.MutationObserver,
      requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
      cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
      getComputedStyle: browser.getComputedStyle.bind(browser),
      navigator: browser.navigator
    })) {
      replaceProperty(globalThis, name, value, restores);
    }

    const blockFetch = (input, init = {}) => {
      networkAttempts.push({ transport: 'fetch', url: requestUrl(input, browser), method: init.method ?? input?.method ?? 'GET' });
      return Promise.resolve(new Response(null, { status: 200 }));
    };
    replaceProperty(globalThis, 'fetch', blockFetch, restores);
    replaceProperty(browser, 'fetch', blockFetch, restores);

    class BlockedXHR {
      open(method, url) { this.url = requestUrl(url, browser); networkAttempts.push({ transport: 'xhr-open', url: this.url, method }); }
      send() { networkAttempts.push({ transport: 'xhr-send', url: this.url }); }
      setRequestHeader() {}
      abort() {}
    }
    replaceProperty(globalThis, 'XMLHttpRequest', BlockedXHR, restores);
    replaceProperty(browser, 'XMLHttpRequest', BlockedXHR, restores);

    for (const [name, transport] of [['WebSocket', 'websocket'], ['EventSource', 'eventsource']]) {
      class BlockedStream {
        constructor(request) { networkAttempts.push({ transport, url: requestUrl(request, browser) }); }
        close() {}
      }
      replaceProperty(globalThis, name, BlockedStream, restores);
      replaceProperty(browser, name, BlockedStream, restores);
    }

    replaceProperty(browser.navigator, 'sendBeacon', (url) => {
      networkAttempts.push({ transport: 'sendBeacon', url: requestUrl(url, browser) });
      return false;
    }, restores);

    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const previous = Object.getOwnPropertyDescriptor(browser.localStorage, method);
      const original = browser.localStorage[method].bind(browser.localStorage);
      Object.defineProperty(browser.localStorage, method, {
        configurable: true,
        writable: true,
        value(key, ...args) {
          storageKeys.push(String(key));
          return original(key, ...args);
        }
      });
      restores.push(() => {
        if (previous) Object.defineProperty(browser.localStorage, method, previous);
        else Object.defineProperty(browser.localStorage, method, { configurable: true, writable: true, value: original });
      });
    }

    await import(`${clientBundleUrl}?client-run=${++importSequence}`);
    await settleClient(browser);
    await callback({ browser, networkAttempts, storageKeys });
  } finally {
    for (const restore of restores.reverse()) restore();
    browser.happyDOM.abort();
  }
}

function replaceProperty(target, name, value, restores) {
  const previous = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, writable: true, value });
  restores.push(() => {
    if (previous) Object.defineProperty(target, name, previous);
    else delete target[name];
  });
}

function requestUrl(input, browser) {
  const value = input && typeof input === 'object' && 'url' in input ? input.url : String(input);
  try {
    return new URL(value, browser.location.href).href;
  } catch {
    return String(value);
  }
}

async function settleClient(browser) {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await browser.happyDOM.whenAsyncComplete();
  await Promise.resolve();
}

after(async () => {
  if (outputDirectory) await rm(outputDirectory, { recursive: true, force: true });
});
