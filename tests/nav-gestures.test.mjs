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
  browserWindow.happyDOM.setWindowSize({ width: 390, height: 844 });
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
  // A real timestamp past any animation start lets count-up/press rAF loops finish;
  // a constant 0 would loop forever against performance.now()-based progress math.
  browserWindow.requestAnimationFrame = (callback) => { callback(performance.now() + 1000); return 1; };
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
  const style = browserWindow.document.createElement('style');
  style.textContent = (await Promise.all(['tokens.css', 'shell.css', 'responsive.css']
    .map((name) => readFile(join(projectRoot, 'src/styles', name), 'utf8')))).join('\n');
  browserWindow.document.head.append(style);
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

test('the bottom bar keeps four destinations without More, and the header gains an accessible drawer opener', () => {
  const bottomNav = browserWindow.document.getElementById('mobile-bottom-nav');
  assert.ok(bottomNav, 'mobile bottom navigation is rendered');
  assert.equal(bottomNav.querySelectorAll('button').length, 4);
  assert.equal(browserWindow.getComputedStyle(bottomNav).gridTemplateColumns, 'repeat(4, minmax(0, 1fr))', 'the four quick routes fill four equal columns');
  assert.equal(bottomNav.querySelector('[data-mobile-nav-more]'), null, 'More is removed instead of kept as a hidden control');

  const opener = browserWindow.document.getElementById('nav-toggle');
  assert.ok(opener?.closest('.topbar'), 'the drawer opener lives in the top bar, not the bottom bar');
  assert.equal(opener.getAttribute('aria-controls'), 'portal-nav', 'the opener points at the full navigation');
  assert.equal(opener.getAttribute('aria-expanded'), 'false', 'the opener announces the closed drawer');
  assert.match(opener.getAttribute('aria-label') ?? '', /menu/i, 'the icon-only opener has an accessible name');
});

test('the header menu button opens the drawer for keyboard and screen-reader users and returns focus on close', async () => {
  const document = browserWindow.document;
  const nav = document.getElementById('portal-nav');
  const opener = document.getElementById('nav-toggle');
  const page = document.querySelector('#portal-view > .portal-page');
  const bottomNav = document.getElementById('mobile-bottom-nav');
  assert.ok(nav && opener && page && bottomNav);

  opener.click();
  assert.equal(nav.dataset.open, 'true', 'activating the opener opens the drawer');
  assert.equal(opener.getAttribute('aria-expanded'), 'true', 'the opener announces the open drawer');
  assert.equal(bottomNav.hasAttribute('inert'), true, 'the bottom bar is inert while the drawer is open');
  assert.equal(page.getAttribute('aria-hidden'), 'true', 'the page is hidden from assistive technology while open');
  await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
  const firstRoute = nav.querySelector('button[data-portal-target]:not([hidden])');
  assert.ok(document.activeElement === firstRoute, 'opening moves focus into the drawer');

  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(nav.dataset.open, 'false');
  assert.equal(opener.getAttribute('aria-expanded'), 'false', 'the opener announces the closed drawer again');
  assert.equal(page.hasAttribute('aria-hidden'), false);
  assert.ok(document.activeElement === opener, 'Escape returns focus to the opener that invoked the drawer');

  opener.click();
  await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
  assert.equal(nav.dataset.open, 'true');
  document.getElementById('nav-backdrop').click();
  assert.equal(nav.dataset.open, 'false');
  assert.ok(document.activeElement === opener, 'the backdrop returns focus to the opener too');

  // A swipe-opened drawer keeps its existing focus return target: the bottom quick routes.
  const edgeStart = touch(2, 48, 100);
  dispatchTouch(document, 'touchstart', edgeStart);
  const edgeMove = touch(2, 198, 100);
  dispatchTouch(document, 'touchmove', edgeMove);
  dispatchTouch(document, 'touchend', edgeMove, []);
  assert.equal(nav.dataset.open, 'true');
  const homeButton = document.querySelector('.mobile-nav-tab[data-portal-target="overview"]');
  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(nav.dataset.open, 'false');
  assert.ok(document.activeElement === homeButton, 'a swipe-opened drawer returns focus to the bottom quick routes');

  // Choosing a page inside the drawer closes it and must not drop focus on the
  // body: keyboard users land back on the opener that invoked the drawer.
  opener.click();
  await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
  assert.equal(nav.dataset.open, 'true');
  const savingsRoute = nav.querySelector('button[data-portal-target="savings"]:not([hidden])');
  savingsRoute.click();
  assert.equal(nav.dataset.open, 'false', 'choosing a page closes the drawer');
  assert.ok(document.activeElement === opener, 'a page choice returns focus to the opener, not the body');
});

test('the drawer has a visible close button that participates in focus cycling and restores focus', async () => {
  const document = browserWindow.document;
  const nav = document.getElementById('portal-nav');
  const opener = document.getElementById('nav-toggle');
  assert.ok(nav && opener);

  try {
    opener.click();
    await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
    assert.equal(nav.dataset.open, 'true', 'the drawer opens before its close control is used');

    const closeButton = nav.querySelector('button[data-nav-close]');
    assert.ok(closeButton, 'the open drawer contains a dedicated close button');
    assert.equal(closeButton.getAttribute('aria-label'), 'Close menu');
    assert.equal(closeButton.textContent.trim(), 'Close menu', 'the close control carries a visible, clearly readable label');
    assert.equal(closeButton.querySelector('svg, .icon, img'), null, 'the close control uses no X glyph (owner decision 2026-12-09)');
    assert.notEqual(browserWindow.getComputedStyle(closeButton).display, 'none', 'the close button is visible on phones');

    const routes = [...nav.querySelectorAll('button[data-portal-target]:not([hidden]):not(:disabled)')];
    const lastRoute = routes.at(-1);
    closeButton.focus();
    const backwardsTab = new browserWindow.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(backwardsTab);
    assert.equal(backwardsTab.defaultPrevented, true, 'the drawer focus loop includes the close button');
    assert.ok(document.activeElement === lastRoute, 'Shift+Tab from close wraps to the last visible destination');

    closeButton.click();
    assert.equal(nav.dataset.open, 'false', 'activating the close button closes the drawer');
    assert.equal(opener.getAttribute('aria-expanded'), 'false');
    assert.ok(document.activeElement === opener, 'closing returns focus to the button that opened the drawer');
  } finally {
    if (nav.dataset.open === 'true') {
      opener.click();
      await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
    }
  }
});

test('an inboard horizontal swipe opens a dimmed overlay while the app stays in place', async () => {
  const document = browserWindow.document;
  const nav = document.getElementById('portal-nav');
  const backdrop = document.getElementById('nav-backdrop');
  const bottomNav = document.getElementById('mobile-bottom-nav');
  const page = document.querySelector('#portal-view > .portal-page');
  const topbar = document.querySelector('.app-shell > .topbar');
  const homeButton = bottomNav?.querySelector('[data-portal-target="overview"]');
  assert.ok(nav && backdrop && bottomNav && page && topbar && homeButton, 'navigation, backdrop, bottom bar, page, and top bar are rendered');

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
  assert.equal(document.body.classList.contains('menu-open'), true);
  assert.equal(bottomNav.hasAttribute('inert'), true);
  assert.equal(page.getAttribute('aria-hidden'), 'true');
  assert.ok(['', 'none'].includes(browserWindow.getComputedStyle(topbar).transform), 'opening does not push the top bar sideways');
  assert.ok(['', 'none'].includes(browserWindow.getComputedStyle(page).transform), 'the current page remains in place under the drawer');
  assert.ok(['', 'none'].includes(browserWindow.getComputedStyle(bottomNav).transform), 'the quick navigation remains in place under the drawer');
  // The scrim must come from the design token, not a page-local literal:
  // resolve --color-scrim from the loaded tokens.css and compare exactly.
  const scrim = browserWindow.getComputedStyle(browserWindow.document.documentElement)
    .getPropertyValue('--color-scrim').trim();
  assert.ok(scrim, 'tokens.css defines the drawer scrim');
  assert.equal(browserWindow.getComputedStyle(backdrop).backgroundColor, scrim, 'a token scrim dims the app beneath the overlay');

  const cancelledDrawerTouch = touch(4, 160, 120);
  dispatchTouch(nav, 'touchcancel', cancelledDrawerTouch, []);
  assert.equal(nav.dataset.open, 'true', 'cancelling a drawer touch keeps the drawer open');
  assert.equal(backdrop.hidden, false, 'cancelling a drawer touch keeps the backdrop visible');
  assert.equal(bottomNav.hasAttribute('inert'), true, 'the bottom bar stays inert while the drawer is open');
  assert.equal(page.getAttribute('aria-hidden'), 'true', 'the page stays hidden from assistive technology while open');

  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(nav.dataset.open, 'false', 'Escape returns the drawer to its closed state');
  assert.equal(document.body.classList.contains('menu-open'), false);

  document.dispatchEvent(new browserWindow.CustomEvent('mh-orbs:open-nav'));
  assert.equal(nav.dataset.open, 'false', 'the removed More opener no longer opens the drawer');

  const backdropEdgeStart = touch(8, 48, 100);
  dispatchTouch(document, 'touchstart', backdropEdgeStart);
  const backdropEdgeMove = touch(8, 198, 100);
  dispatchTouch(document, 'touchmove', backdropEdgeMove);
  dispatchTouch(document, 'touchend', backdropEdgeMove, []);
  assert.equal(nav.dataset.open, 'true', 'an edge swipe opens the drawer for backdrop-close coverage');
  backdrop.click();
  assert.equal(nav.dataset.open, 'false', 'the dimmed backdrop closes the drawer');
  // Identity assertions use assert.ok with a boolean: node's assert.equal inspects
  // happy-dom elements on failure, which can exhaust the process heap.
  assert.ok(document.activeElement === homeButton, 'closing restores focus to the first quick route');

  const secondEdgeStart = touch(7, 48, 100);
  dispatchTouch(document, 'touchstart', secondEdgeStart);
  const secondEdgeMove = touch(7, 198, 100);
  dispatchTouch(document, 'touchmove', secondEdgeMove);
  dispatchTouch(document, 'touchend', secondEdgeMove, []);
  assert.equal(nav.dataset.open, 'true', 'a second inboard edge swipe opens the drawer');
  await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
  const firstDrawerRoute = nav.querySelector('button[data-portal-target]:not([hidden])');
  assert.ok(document.activeElement === firstDrawerRoute, 'opening moves focus into the drawer');

  const rubberStart = touch(9, 250, 180);
  dispatchTouch(nav, 'touchstart', rubberStart);
  const rubberMove = touch(9, 290, 181);
  dispatchTouch(nav, 'touchmove', rubberMove);
  assert.equal(nav.style.transform, 'translateX(14px)', 'dragging past the open edge rubber-bands with resistance');
  dispatchTouch(nav, 'touchend', rubberMove, []);
  assert.equal(nav.dataset.open, 'true', 'a rightward pull does not close the drawer');
  assert.equal(nav.style.transform, '', 'release springs the drawer back open');

  const drawerStart = touch(1, 250, 180);
  dispatchTouch(nav, 'touchstart', drawerStart);
  const drawerMove = touch(1, 120, 181);
  const drawerMoveEvent = dispatchTouch(nav, 'touchmove', drawerMove);
  assert.equal(drawerMoveEvent.defaultPrevented, true, 'a horizontal drawer swipe is handled');
  assert.equal(nav.style.transform, 'translateX(-130px)', 'the drawer tracks the finger');
  dispatchTouch(nav, 'touchend', drawerMove, []);
  assert.equal(nav.dataset.open, 'false', 'a leftward drawer swipe closes the menu');
  assert.ok(document.activeElement === homeButton, 'swipe-close restores focus to the first quick route');
  assert.equal(backdrop.hidden, true);
  assert.equal(document.body.classList.contains('menu-open'), false);
  assert.equal(bottomNav.hasAttribute('inert'), false);
  assert.equal(page.hasAttribute('aria-hidden'), false);

  const bezelStart = touch(5, 20, 100);
  dispatchTouch(document, 'touchstart', bezelStart);
  const bezelMove = touch(5, 180, 100);
  const bezelMoveEvent = dispatchTouch(document, 'touchmove', bezelMove);
  assert.equal(bezelMoveEvent.defaultPrevented, false, 'the bezel/back-gesture zone is left untouched');
  dispatchTouch(document, 'touchend', bezelMove, []);
  assert.equal(nav.dataset.open, 'false', 'a swipe from the bezel zone does not open the drawer');

  // The activation region spans a safe inner margin (24px) to about 45% of
  // the viewport (176px at the harness's 390px width), so 80px now lands
  // inside it; "outside" means beyond the region, and 20px stays in the
  // untouched bezel/back-gesture zone.
  const outsideStart = touch(6, 600, 100);
  dispatchTouch(document, 'touchstart', outsideStart);
  const outsideMove = touch(6, 700, 100);
  const outsideMoveEvent = dispatchTouch(document, 'touchmove', outsideMove);
  assert.equal(outsideMoveEvent.defaultPrevented, false, 'a swipe beyond the activation region is ignored');
  dispatchTouch(document, 'touchend', outsideMove, []);
  assert.equal(nav.dataset.open, 'false', 'a swipe beyond the region leaves the drawer closed');

  const inboardStart = touch(10, 120, 100);
  dispatchTouch(document, 'touchstart', inboardStart);
  const inboardMove = touch(10, 250, 100);
  dispatchTouch(document, 'touchmove', inboardMove);
  dispatchTouch(document, 'touchend', inboardMove, []);
  assert.equal(nav.dataset.open, 'true', 'a swipe starting well inside the widened activation region opens the drawer');
  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(nav.dataset.open, 'false');

  const verticalStart = touch(3, 48, 100);
  dispatchTouch(document, 'touchstart', verticalStart);
  const verticalMove = touch(3, 56, 160);
  const verticalMoveEvent = dispatchTouch(document, 'touchmove', verticalMove);
  assert.equal(verticalMoveEvent.defaultPrevented, false, 'a vertical page gesture is not hijacked');
  dispatchTouch(document, 'touchend', verticalMove, []);
  assert.equal(nav.dataset.open, 'false', 'vertical scrolling leaves the drawer closed');
  assert.equal(backdrop.hidden, true);
});

test('choosing the already-active page inside the drawer closes it without adding history', async () => {
  const document = browserWindow.document;
  const nav = document.getElementById('portal-nav');
  const opener = document.getElementById('nav-toggle');
  const currentPage = document.documentElement.dataset.currentPage;
  const activeRoute = [...nav.querySelectorAll('button[data-portal-target]:not([hidden])')]
    .find((button) => button.dataset.portalTarget === currentPage);
  assert.ok(opener && activeRoute, `the drawer contains the active ${currentPage} route`);
  const historyLength = browserWindow.history.length;
  const currentHref = browserWindow.location.href;

  opener.click();
  await new Promise((resolve) => browserWindow.setTimeout(resolve, 0));
  assert.equal(nav.dataset.open, 'true', 'the drawer opens before the same-page choice');

  activeRoute.click();
  assert.equal(nav.dataset.open, 'false', 'choosing the already-active page still closes the drawer');
  assert.ok(document.activeElement === opener, 'the same-page choice returns focus to the drawer opener');
  assert.equal(browserWindow.location.href, currentHref, 'the same-page choice leaves the route URL unchanged');
  assert.equal(browserWindow.history.length, historyLength, 'the same-page choice adds no duplicate history entry');
});
