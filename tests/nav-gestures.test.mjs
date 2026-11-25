import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const baseUrl = 'https://club.test/Business-and-Finance-Club/?page=overview';
let vite;
let browserWindow;
let originalGlobals;
let cacheDir;

function dispatchTouch(target, type, point, touches = [point]) {
  const event = new browserWindow.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    changedTouches: { value: [point] }
  });
  target.dispatchEvent(event);
  return event;
}

function touch(identifier, clientX, clientY) {
  return { identifier, clientX, clientY };
}

before(async () => {
  browserWindow = new Window({ url: baseUrl });
  browserWindow.matchMedia = (media) => ({
    media,
    matches: media === '(max-width: 760px)',
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  });
  browserWindow.requestAnimationFrame = (callback) => { callback(0); return 1; };
  browserWindow.cancelAnimationFrame = () => {};
  const fakeFetch = async () => { throw new Error('The navigation integration test must not make network requests.'); };
  browserWindow.fetch = fakeFetch;

  const injected = {
    window: browserWindow,
    document: browserWindow.document,
    navigator: browserWindow.navigator,
    Option: browserWindow.Option,
    requestAnimationFrame: browserWindow.requestAnimationFrame.bind(browserWindow),
    fetch: fakeFetch
  };
  originalGlobals = new Map(Object.keys(injected).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(injected)) {
    Object.defineProperty(globalThis, key, { configurable: true, enumerable: true, writable: true, value });
  }

  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-nav-gesture-vite-'));
  vite = await createServer({
    configFile,
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: ProductApp } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
  browserWindow.document.body.innerHTML = render(ProductApp).body;
  await vite.ssrLoadModule('/app.js');
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  browserWindow?.close();
  for (const [key, descriptor] of originalGlobals || []) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

test('the mobile bottom bar keeps four destinations and exposes an accessible More button', () => {
  const bottomNav = browserWindow.document.getElementById('mobile-bottom-nav');
  assert.ok(bottomNav, 'mobile bottom navigation is rendered');
  assert.equal(bottomNav.querySelectorAll('button').length, 5);
  const moreButton = bottomNav.querySelector('[data-mobile-nav-more]');
  assert.ok(moreButton, 'More is a real button, not a passive swipe cue');
  assert.equal(moreButton.textContent.trim(), 'More', 'the control has a visible accessible name');
  assert.equal(moreButton.getAttribute('aria-controls'), 'portal-nav');
  assert.equal(moreButton.getAttribute('aria-expanded'), 'false');
});

test('More, the open event, edge swipe, drawer swipe, and vertical drag update the real mobile navigation', () => {
  const document = browserWindow.document;
  const nav = document.getElementById('portal-nav');
  const backdrop = document.getElementById('nav-backdrop');
  const bottomNav = document.getElementById('mobile-bottom-nav');
  const page = document.querySelector('#portal-view > .portal-page');
  assert.ok(nav && backdrop && bottomNav && page, 'navigation, backdrop, bottom bar, and page are rendered');

  const moreButton = bottomNav.querySelector('[data-mobile-nav-more]');
  assert.ok(moreButton);
  moreButton.click();
  assert.equal(nav.dataset.open, 'true', 'the visible More button opens the drawer');
  assert.equal(moreButton.getAttribute('aria-expanded'), 'true');
  assert.equal(backdrop.hidden, false);
  assert.equal(bottomNav.hasAttribute('inert'), true);
  backdrop.click();
  assert.equal(nav.dataset.open, 'false', 'the backdrop closes the drawer');
  assert.equal(moreButton.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, moreButton, 'closing restores focus to the More control');

  document.dispatchEvent(new browserWindow.CustomEvent('mh-orbs:open-nav'));
  assert.equal(nav.dataset.open, 'true', 'the programmatic event opens the drawer');
  assert.equal(backdrop.hidden, false);
  assert.equal(document.body.classList.contains('menu-open'), true);
  assert.equal(bottomNav.hasAttribute('inert'), true);
  assert.equal(page.getAttribute('aria-hidden'), 'true');

  const drawerStart = touch(1, 250, 180);
  dispatchTouch(nav, 'touchstart', drawerStart);
  const drawerMove = touch(1, 120, 181);
  const drawerMoveEvent = dispatchTouch(nav, 'touchmove', drawerMove);
  assert.equal(drawerMoveEvent.defaultPrevented, true, 'a horizontal drawer swipe is handled');
  assert.equal(nav.style.transform, 'translateX(-130px)', 'the drawer tracks the finger');
  dispatchTouch(nav, 'touchend', drawerMove, []);
  assert.equal(nav.dataset.open, 'false', 'a leftward drawer swipe closes the menu');
  assert.equal(backdrop.hidden, true);
  assert.equal(document.body.classList.contains('menu-open'), false);
  assert.equal(bottomNav.hasAttribute('inert'), false);
  assert.equal(page.hasAttribute('aria-hidden'), false);

  const edgeStart = touch(2, 48, 100);
  dispatchTouch(document, 'touchstart', edgeStart);
  const edgeMove = touch(2, 198, 100);
  const edgeMoveEvent = dispatchTouch(document, 'touchmove', edgeMove);
  assert.equal(edgeMoveEvent.defaultPrevented, true, 'a left-edge horizontal swipe is handled');
  assert.equal(backdrop.hidden, false, 'the backdrop appears during the opening preview');
  assert.equal(nav.style.transform, 'translateX(-70px)', 'the drawer preview tracks the opening swipe');
  dispatchTouch(document, 'touchend', edgeMove, []);
  assert.equal(nav.dataset.open, 'true', 'the edge swipe commits and opens the drawer');
  assert.equal(backdrop.hidden, false);

  const cancelledDrawerTouch = touch(4, 160, 120);
  dispatchTouch(nav, 'touchcancel', cancelledDrawerTouch, []);
  assert.equal(nav.dataset.open, 'true', 'cancelling a drawer touch keeps the drawer open');
  assert.equal(backdrop.hidden, false, 'cancelling a drawer touch keeps the backdrop visible');
  assert.equal(bottomNav.hasAttribute('inert'), true, 'the bottom bar stays inert while the drawer is open');
  assert.equal(page.getAttribute('aria-hidden'), 'true', 'the page stays hidden from assistive technology while open');

  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(nav.dataset.open, 'false', 'Escape returns the drawer to its closed state');

  const bezelStart = touch(5, 20, 100);
  dispatchTouch(document, 'touchstart', bezelStart);
  const bezelMove = touch(5, 180, 100);
  const bezelMoveEvent = dispatchTouch(document, 'touchmove', bezelMove);
  assert.equal(bezelMoveEvent.defaultPrevented, false, 'the bezel/back-gesture zone is left untouched');
  dispatchTouch(document, 'touchend', bezelMove, []);
  assert.equal(nav.dataset.open, 'false', 'a swipe from the bezel zone does not open the drawer');

  const outsideStart = touch(6, 80, 100);
  dispatchTouch(document, 'touchstart', outsideStart);
  const outsideMove = touch(6, 180, 100);
  const outsideMoveEvent = dispatchTouch(document, 'touchmove', outsideMove);
  assert.equal(outsideMoveEvent.defaultPrevented, false, 'a swipe beyond the inboard band is ignored');
  dispatchTouch(document, 'touchend', outsideMove, []);
  assert.equal(nav.dataset.open, 'false', 'a swipe beyond the band leaves the drawer closed');

  const verticalStart = touch(3, 48, 100);
  dispatchTouch(document, 'touchstart', verticalStart);
  const verticalMove = touch(3, 56, 160);
  const verticalMoveEvent = dispatchTouch(document, 'touchmove', verticalMove);
  assert.equal(verticalMoveEvent.defaultPrevented, false, 'a vertical page gesture is not hijacked');
  dispatchTouch(document, 'touchend', verticalMove, []);
  assert.equal(nav.dataset.open, 'false', 'vertical scrolling leaves the drawer closed');
  assert.equal(backdrop.hidden, true);
});
