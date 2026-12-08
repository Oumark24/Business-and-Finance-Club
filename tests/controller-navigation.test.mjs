import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculateMonthlyPolicy } from '../src/sim/monthly-economy.js';
import { createPropertyProfile } from '../src/sim/property-economy.js';
import { SHARED_SCENARIO, SHARED_SCENARIO_STORAGE_KEY, loadStudentScenarioProgress, saveStudentScenarioProgress } from '../src/sim/shared-scenarios.js';
import {
  ONBOARDING_LAST_PROFILE_KEY,
  ONBOARDING_STORAGE_KEY,
  createPracticeProfile,
  loadOnboardingState,
  saveOnboardingState
} from '../src/features/onboarding/store.js';
import { getLifeEventById as LIFE_EVENT_BY_ID } from '../src/sim/life-events.js';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from '../src/features/look-studio/store.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const baseUrl = 'https://club.test/Business-and-Finance-Club/?page=overview';
const DEMO_KEY = 'mh-orbs-local-demo-v1';
const LOOK_KEY = 'mh-orbs-product-look-studio:v1';
let vite;
let browserWindow;
let originalGlobals;
let cacheDir;
let renderedAppBody;
let networkCalls = 0;
let mobileViewport = true;
// Mirrors the OS "(prefers-color-scheme: dark)" answer; false keeps the
// historical harness behavior where the scheme query never matched.
let systemSchemeDark = false;

function schemeAwareMatchMedia(windowRef) {
  return (media) => ({
    media,
    matches:
      (media === '(max-width: 760px)' && mobileViewport)
      || (media === '(prefers-color-scheme: dark)' && systemSchemeDark),
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  });
}

function appendThemeColorMeta(windowRef) {
  // Mirrors the entry HTML so appearance code can sync browser chrome.
  const meta = windowRef.document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', '#000000');
  windowRef.document.head.appendChild(meta);
  return meta;
}

function submit(formId) {
  const form = browserWindow.document.getElementById(formId);
  assert.ok(form, `${formId} exists`);
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
}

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

function formatOrbsForTest(cents) {
  const absolute = Math.abs(cents);
  return `◈${Math.floor(absolute / 100).toLocaleString('en-US')}.${String(absolute % 100).padStart(2, '0')}`;
}

function formatSignedOrbsForTest(cents) {
  return `${cents < 0 ? '−' : '+'}${formatOrbsForTest(cents)}`;
}

// Mirrors the app's formatOrbs, which places the minus sign after the symbol.
function formatWalletForTest(cents) {
  return `◈${cents < 0 ? '−' : ''}${formatOrbsForTest(Math.abs(cents)).slice(1)}`;
}

function checkLifeEventRadio(id) {
  browserWindow.document.querySelectorAll('#life-event-choices input[name="life-event-choice"]').forEach((input) => {
    input.checked = input.value === id;
  });
  browserWindow.document.querySelector(`#life-event-choices input[value="${id}"]`)
    .dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
}

function storedDemo() {
  return JSON.parse(browserWindow.localStorage.getItem(DEMO_KEY));
}

function setOnboardingCompletion(completed, memberId = 'test-student') {
  const id = `practice-${memberId}`;
  const profile = createPracticeProfile({
    id,
    alias: 'Avery',
    goals: ['positive-cash-flow'],
    step: completed ? 5 : 2,
    completed
  });
  const result = saveOnboardingState({ profiles: [profile], lastProfileId: id });
  assert.equal(result.ok, true, 'the controller fixture should be confirmed in local storage');
}

function clearOnboarding() {
  browserWindow.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  browserWindow.localStorage.removeItem(ONBOARDING_LAST_PROFILE_KEY);
}

function updateStoredDemo(mutator) {
  const demo = storedDemo();
  mutator(demo);
  const raw = JSON.stringify(demo);
  browserWindow.localStorage.setItem(DEMO_KEY, raw);
  const event = new browserWindow.Event('storage');
  Object.defineProperties(event, { key: { value: DEMO_KEY }, newValue: { value: raw } });
  browserWindow.dispatchEvent(event);
  return demo;
}

function goalContributionForm(goalName) {
  const card = [...browserWindow.document.querySelectorAll('#savings-goal-list .mh-lesson')]
    .find((item) => item.querySelector('.mh-lesson__title')?.textContent === goalName);
  assert.ok(card, `goal ${goalName} exists`);
  const trigger = card.querySelector('button[data-goal-action="contribute"]');
  assert.ok(trigger, `goal ${goalName} has an Add money action`);
  trigger.click();
  const form = browserWindow.document.getElementById('goal-contribution-form');
  assert.ok(form, `goal ${goalName} opens the shared contribution dialog`);
  return form;
}

async function reloadAppWithCurrentStorage(url = baseUrl) {
  const previousWindow = browserWindow;
  const nextWindow = new Window({ url });
  nextWindow.matchMedia = schemeAwareMatchMedia(nextWindow);
  nextWindow.requestAnimationFrame = (callback) => { callback(0); return 1; };
  nextWindow.cancelAnimationFrame = () => {};
  nextWindow.confirm = () => true;
  const fakeFetch = async () => { networkCalls += 1; throw new Error('This browser-local app must not make network requests.'); };
  nextWindow.fetch = fakeFetch;
  for (let index = 0; index < previousWindow.localStorage.length; index += 1) {
    const key = previousWindow.localStorage.key(index);
    nextWindow.localStorage.setItem(key, previousWindow.localStorage.getItem(key));
  }
  nextWindow.document.body.innerHTML = renderedAppBody;
  appendThemeColorMeta(nextWindow);
  browserWindow = nextWindow;
  const injected = {
    window: nextWindow,
    document: nextWindow.document,
    navigator: nextWindow.navigator,
    Event: nextWindow.Event,
    Option: nextWindow.Option,
    localStorage: nextWindow.localStorage,
    requestAnimationFrame: nextWindow.requestAnimationFrame.bind(nextWindow),
    fetch: fakeFetch
  };
  for (const [key, value] of Object.entries(injected)) {
    Object.defineProperty(globalThis, key, { configurable: true, enumerable: true, writable: true, value });
  }
  const reloadUrl = new URL('../app.js', import.meta.url);
  reloadUrl.searchParams.set('reload', `${Date.now()}-${Math.random()}`);
  await import(reloadUrl.href);
  previousWindow.close();
}

before(async () => {
  browserWindow = new Window({ url: baseUrl });
  browserWindow.matchMedia = schemeAwareMatchMedia(browserWindow);
  browserWindow.requestAnimationFrame = (callback) => { callback(0); return 1; };
  browserWindow.cancelAnimationFrame = () => {};
  browserWindow.confirm = () => true;
  const fakeFetch = async () => { networkCalls += 1; throw new Error('This browser-local app must not make network requests.'); };
  browserWindow.fetch = fakeFetch;
  const injected = {
    window: browserWindow,
    document: browserWindow.document,
    navigator: browserWindow.navigator,
    Event: browserWindow.Event,
    Option: browserWindow.Option,
    localStorage: browserWindow.localStorage,
    requestAnimationFrame: browserWindow.requestAnimationFrame.bind(browserWindow),
    fetch: fakeFetch
  };
  originalGlobals = new Map(Object.keys(injected).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(injected)) {
    Object.defineProperty(globalThis, key, { configurable: true, enumerable: true, writable: true, value });
  }

  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-local-demo-vite-'));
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
  renderedAppBody = render(ProductApp).body;
  browserWindow.document.body.innerHTML = renderedAppBody;
  appendThemeColorMeta(browserWindow);
  await vite.ssrLoadModule('/app.js');
});

beforeEach(() => {
  browserWindow.confirm = () => true;
  browserWindow.document.getElementById('reset-demo-button').click();
  const contributionSheet = browserWindow.document.getElementById('goal-contribution-sheet');
  if (contributionSheet.open) contributionSheet.close();
  browserWindow.document.querySelectorAll('form').forEach((form) => form.reset());
  setOnboardingCompletion(true);
  networkCalls = 0;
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

function withVibrationSpy(platform, callback) {
  const root = browserWindow.document.documentElement;
  const previousPlatform = root.dataset.platform;
  const browserNavigator = browserWindow.navigator;
  const vibrationDescriptor = Object.getOwnPropertyDescriptor(browserNavigator, 'vibrate');
  const calls = [];
  Object.defineProperty(browserNavigator, 'vibrate', {
    configurable: true,
    value: (duration) => { calls.push(duration); return true; }
  });
  root.dataset.platform = platform;
  try {
    callback(calls);
  } finally {
    if (previousPlatform === undefined) delete root.dataset.platform;
    else root.dataset.platform = previousPlatform;
    if (vibrationDescriptor) Object.defineProperty(browserNavigator, 'vibrate', vibrationDescriptor);
    else delete browserNavigator.vibrate;
  }
}

test('accepted Android keypad input vibrates once for eight milliseconds', () => {
  withVibrationSpy('android', (calls) => {
    const input = browserWindow.document.getElementById('transfer-amount');
    browserWindow.document.querySelector('[data-keypad-target="transfer-amount"] button[data-key="1"]').click();

    assert.equal(input.value, '1');
    assert.deepEqual(calls, [8]);
  });
});

test('rejected Android keypad input does not vibrate', () => {
  withVibrationSpy('android', (calls) => {
    const input = browserWindow.document.getElementById('transfer-amount');
    input.value = '12.34';
    browserWindow.document.querySelector('[data-keypad-target="transfer-amount"] button[data-key="5"]').click();

    assert.equal(input.value, '12.34');
    assert.deepEqual(calls, []);
  });
});

test('accepted iOS keypad input stays silent', () => {
  withVibrationSpy('ios', (calls) => {
    const input = browserWindow.document.getElementById('transfer-amount');
    browserWindow.document.querySelector('[data-keypad-target="transfer-amount"] button[data-key="1"]').click();

    assert.equal(input.value, '1');
    assert.deepEqual(calls, []);
  });
});

test('non-keypad actions stay silent on Android', () => {
  withVibrationSpy('android', (calls) => {
    browserWindow.document.getElementById('transfer-button').click();

    assert.deepEqual(calls, []);
  });
});

test('normal storage hides its repeated status while the full privacy warning remains visible', () => {
  const initialWindow = new Window({ url: baseUrl });
  try {
    initialWindow.document.body.innerHTML = renderedAppBody;
    assert.equal(initialWindow.document.getElementById('demo-storage-status')?.hidden, true);
  } finally {
    initialWindow.close();
  }

  const status = browserWindow.document.getElementById('demo-storage-status');
  const privacyBanner = browserWindow.document.querySelector('.demo-banner');
  assert.ok(status);
  assert.ok(privacyBanner);
  assert.equal(status.hidden, true);
  assert.equal(status.textContent, '');
  assert.match(privacyBanner.textContent, /Browser storage is not secure account storage/i);
  assert.match(privacyBanner.textContent, /Do not enter personal or financial information/i);
});

test('storage failures reveal the memory-only status message', () => {
  const status = browserWindow.document.getElementById('demo-storage-status');
  const storageDescriptor = Object.getOwnPropertyDescriptor(browserWindow, 'localStorage');
  assert.ok(storageDescriptor?.configurable, 'the test can temporarily replace the per-window storage accessor');
  try {
    Object.defineProperty(browserWindow, 'localStorage', {
      configurable: true,
      value: { setItem() { throw new Error('Storage quota exceeded'); } }
    });
    browserWindow.document.getElementById('savings-goal-name').value = 'Practice goal';
    browserWindow.document.getElementById('savings-goal-target').value = '100';
    submit('savings-goal-form');
    assert.equal(status.hidden, false);
    assert.match(status.textContent, /Browser storage is unavailable/i);
  } finally {
    Object.defineProperty(browserWindow, 'localStorage', storageDescriptor);
  }
});

test('product routes open directly without a login wall and keep unrelated query parameters', () => {
  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=activity&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assert.equal(browserWindow.document.querySelector('[data-portal-page="activity"]').hidden, false);
  assert.equal(browserWindow.document.querySelector('#auth-view'), null);
  assert.equal(browserWindow.document.querySelector('#public-access-shell'), null);
  browserWindow.document.querySelector('#portal-nav [data-portal-target="savings"]').click();
  const url = new URL(browserWindow.location.href);
  assert.equal(url.searchParams.get('page'), 'savings');
  assert.equal(url.searchParams.get('from'), 'fixture');
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
});

test('a direct Savings link preserves the initial local-simulation status', async () => {
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=savings&from=fixture');

  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  assert.match(
    browserWindow.document.getElementById('portal-status').textContent,
    /^LOCAL LEARNING SIMULATION · BROWSER ONLY ·/
  );
});

test('an incomplete student stays on Overview for direct routes, navigation, and history', async () => {
  setOnboardingCompletion(false);
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=savings&from=fixture');

  const assertClampedToOverview = () => {
    const url = new URL(browserWindow.location.href);
    assert.equal(url.pathname, '/Business-and-Finance-Club/');
    assert.equal(url.searchParams.get('page'), 'overview');
    assert.equal(url.searchParams.get('from'), 'fixture');
    assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'overview');
    assert.equal(browserWindow.document.querySelector('[data-portal-page="overview"]').hidden, false);
    assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, true);
  };

  assertClampedToOverview();
  browserWindow.document.querySelector('#mobile-bottom-nav [data-portal-target="savings"]').click();
  assertClampedToOverview();

  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=admin&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assertClampedToOverview();
  assert.equal(browserWindow.document.querySelector('[data-portal-page="admin"]').hidden, true);
});

test('a saved completed local profile can enter a direct destination normally', async () => {
  setOnboardingCompletion(true);
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=savings&from=fixture');

  assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'savings');
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  assert.equal(browserWindow.document.querySelector('[data-portal-page="overview"]').hidden, true);
  assert.equal(new URL(browserWindow.location.href).searchParams.get('from'), 'fixture');
});

test('test-admin bypasses setup while an incomplete student remains denied Admin', async () => {
  clearOnboarding();
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=overview');
  const persona = browserWindow.document.getElementById('demo-persona-select');

  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=admin&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'admin');
  assert.equal(browserWindow.document.querySelector('[data-portal-page="admin"]').hidden, false);

  persona.value = 'test-student';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  setOnboardingCompletion(false);
  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=admin&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'overview');
  assert.equal(browserWindow.document.querySelector('[data-portal-page="overview"]').hidden, false);
  assert.equal(browserWindow.document.querySelector('[data-portal-page="admin"]').hidden, true);
  assert.equal(new URL(browserWindow.location.href).searchParams.get('page'), 'overview');
});

test('missing, corrupt, and unavailable onboarding storage fail closed', async () => {
  clearOnboarding();
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=savings&from=missing');
  assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'overview', 'missing storage cannot unlock a route');

  clearOnboarding();
  browserWindow.localStorage.setItem(ONBOARDING_STORAGE_KEY, '{broken');
  await reloadAppWithCurrentStorage('https://club.test/Business-and-Finance-Club/?page=investing&from=corrupt');
  assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'overview', 'malformed storage cannot unlock a route');

  const storage = browserWindow.localStorage;
  const originalGetItem = storage.getItem;
  Object.defineProperty(storage, 'getItem', {
    configurable: true,
    value(key) {
      if (key === ONBOARDING_STORAGE_KEY) throw new Error('Storage unavailable');
      return Reflect.apply(originalGetItem, this, [key]);
    }
  });
  try {
    browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=business&from=unavailable');
    browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
    assert.equal(browserWindow.document.documentElement.dataset.currentPage, 'overview');
    assert.equal(browserWindow.document.querySelector('[data-portal-page="business"]').hidden, true);
    assert.equal(new URL(browserWindow.location.href).searchParams.get('page'), 'overview');
  } finally {
    Object.defineProperty(storage, 'getItem', { configurable: true, value: originalGetItem });
  }
});

test('route changes announce the destination without stealing keyboard focus', () => {
  const status = browserWindow.document.getElementById('portal-status');
  const savingsButton = browserWindow.document.querySelector('#mobile-bottom-nav [data-portal-target="savings"]');
  assert.ok(status);
  assert.ok(savingsButton);
  const originalMessage = status.textContent;

  savingsButton.focus();
  savingsButton.click();

  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.match(status.textContent, /Savings page/i);
  assert.notEqual(status.textContent, originalMessage);
  assert.equal(browserWindow.document.activeElement, savingsButton);
});

test('every unlocked route keeps one visible page and the matching navigation state', () => {
  const status = browserWindow.document.getElementById('portal-status');
  const pages = ['savings', 'investing', 'activity', 'business', 'profile', 'look-studio', 'overview'];
  const labels = {
    overview: 'Home', savings: 'Savings', investing: 'Investing', business: 'Business',
    activity: 'Activity', profile: 'Profile', 'look-studio': 'Look Studio'
  };

  for (const page of pages) {
    browserWindow.history.pushState({}, '', `/Business-and-Finance-Club/?page=${page}&from=fixture`);
    browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));

    assert.equal(browserWindow.document.documentElement.dataset.currentPage, page, `${page} is the current page`);
    assert.deepEqual(
      [...browserWindow.document.querySelectorAll('[data-portal-page]')]
        .filter((view) => !view.hidden)
        .map((view) => view.dataset.portalPage),
      [page],
      `only the ${page} view is visible`
    );
    for (const button of browserWindow.document.querySelectorAll('[data-portal-target]')) {
      assert.equal(
        button.getAttribute('aria-current'),
        button.dataset.portalTarget === page ? 'page' : null,
        `${button.dataset.portalTarget} reflects the ${page} route`
      );
    }
    assert.match(status.textContent, new RegExp(`${labels[page]} page opened`, 'i'));
  }
});

test('unsaved form drafts survive navigating away and back', () => {
  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=savings&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));

  const goalName = browserWindow.document.getElementById('savings-goal-name');
  const goalTarget = browserWindow.document.getElementById('savings-goal-target');
  goalName.value = 'Draft goal that was never submitted';
  goalTarget.value = '250.00';

  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=investing&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, true);

  browserWindow.history.pushState({}, '', '/Business-and-Finance-Club/?page=savings&from=fixture');
  browserWindow.dispatchEvent(new browserWindow.PopStateEvent('popstate'));
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  assert.equal(goalName.value, 'Draft goal that was never submitted');
  assert.equal(goalTarget.value, '250.00');
});

test('Overview shortcuts provide direct access to the wallet actions section', () => {
  const shortcut = browserWindow.document.querySelector('.overview-section-nav a[href="#wallet-actions-title"]');
  const target = browserWindow.document.getElementById('wallet-actions-title');

  assert.ok(shortcut, 'students can jump directly to wallet actions from the top of Overview');
  assert.ok(target, 'the wallet actions shortcut resolves to a heading');
});

test('Home prioritizes balance, active-profile activity and finance previews before detailed tools', () => {
  const overview = browserWindow.document.querySelector('[data-portal-page="overview"]');
  const orderedSelectors = [
    '.mh-balance',
    '#overview-recent-activity',
    '#overview-area-previews',
    '#shared-scenario-card',
    '#budget-stress-title',
    '#wallet-actions-title'
  ];
  const orderedNodes = orderedSelectors.map((selector) => overview.querySelector(selector));

  assert.ok(orderedNodes.every(Boolean), 'the balance, previews, and remaining tool sections stay on Home');
  assert.ok(orderedNodes[0].querySelector('#overview-budget-track'), 'balance keeps its monthly progress indicator');
  for (let index = 1; index < orderedNodes.length; index += 1) {
    assert.ok(
      orderedNodes[index - 1].compareDocumentPosition(orderedNodes[index]) & browserWindow.Node.DOCUMENT_POSITION_FOLLOWING,
      `${orderedSelectors[index - 1]} should precede ${orderedSelectors[index]}`
    );
  }
  assert.ok(overview.querySelector('#shared-scenario-form'), 'shared scenario controls remain intact');

  // Monthly cash flow moved to its focused destination but stays reachable.
  const cashFlowPage = browserWindow.document.querySelector('[data-portal-page="cash-flow"]');
  assert.ok(cashFlowPage, 'the Cash flow destination page is mounted');
  assert.equal(cashFlowPage.hidden, true, 'the Cash flow page stays hidden until routed to');
  assert.ok(cashFlowPage.querySelector('#economy-setup-panel'), 'the cash-flow setup tool remains reachable');
  assert.ok(cashFlowPage.querySelector('#economy-advance-button'), 'the month clock remains reachable');
  assert.ok(cashFlowPage.querySelector('#career-title'), 'career planning remains reachable');
  assert.ok(cashFlowPage.querySelector('#property-title'), 'housing planning remains reachable');
  assert.ok(overview.querySelector('nav[aria-label="Overview sections"] button[data-portal-target="cash-flow"]'),
    'Home routes to the Cash flow destination');
  const cashFlowButton = overview.querySelector('nav[aria-label="Overview sections"] button[data-portal-target="cash-flow"]');
  cashFlowButton.click();
  assert.equal(cashFlowPage.hidden, false, 'the Cash flow page opens from the Home shortcut');
  assert.equal(browserWindow.document.querySelector('[data-portal-page="overview"]').hidden, true);
  browserWindow.document.querySelector('[data-portal-target="overview"]').click();
  assert.equal(cashFlowPage.hidden, true);

  const savings = overview.querySelector('#overview-area-previews [data-portal-target="savings"]');
  const investing = overview.querySelector('#overview-area-previews [data-portal-target="investing"]');
  assert.ok(savings, 'Home exposes a direct Savings route control');
  assert.ok(investing, 'Home exposes a direct Investing route control');

  savings.click();
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  browserWindow.document.querySelector('[data-portal-target="overview"]').click();
  investing.click();
  assert.equal(browserWindow.document.querySelector('[data-portal-page="investing"]').hidden, false);
  browserWindow.document.querySelector('[data-portal-target="overview"]').click();
});

test('Home activity preview follows the active profile, sorts newest first, and has a useful empty state', () => {
  const initialDemo = storedDemo();
  const activeId = initialDemo.active_member_id;
  const otherId = initialDemo.members.find((member) => member.id !== activeId)?.id;
  const unsafeMemo = '<img src=x onerror=window.__homePreviewXss=1>';
  assert.ok(otherId, 'the demo includes a second profile for isolation coverage');

  updateStoredDemo((demo) => {
    demo.members.find((member) => member.id === activeId).activity = [
      { id: 'home-newest', kind: 'paycheck', memo: 'Newest active entry', amount_cents: 12000, created_at: '2026-12-05T12:00:00.000Z' },
      { id: 'home-unsafe', kind: 'move', memo: unsafeMemo, amount_cents: 2500, created_at: '2026-12-04T12:00:00.000Z' },
      { id: 'home-middle', kind: 'rent', memo: 'Middle active entry', amount_cents: -6000, created_at: '2026-12-03T12:00:00.000Z' },
      { id: 'home-oldest', kind: 'food', memo: 'Old active entry', amount_cents: -1000, created_at: '2026-12-02T12:00:00.000Z' }
    ];
    demo.members.find((member) => member.id === otherId).activity = [
      { id: 'other-only', kind: 'opening', memo: 'Inactive profile only', amount_cents: 5000, created_at: '2026-12-05T13:00:00.000Z' }
    ];
  });

  const list = browserWindow.document.getElementById('overview-recent-activity-list');
  assert.ok(list, 'Home renders a dedicated list for the active profile’s recent activity');
  const titles = () => [...list.querySelectorAll('.overview-recent-activity__title')].map((node) => node.textContent);
  assert.deepEqual(titles(), ['Newest active entry', unsafeMemo, 'Middle active entry']);
  assert.equal(list.querySelector('img'), null, 'profile-provided memo is rendered as text, never executable markup');
  assert.equal(browserWindow.__homePreviewXss, undefined);

  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = otherId;
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal(storedDemo().active_member_id, otherId);
  assert.deepEqual(titles(), ['Inactive profile only'], 'switching profiles replaces the preview instead of mixing activity');

  updateStoredDemo((demo) => { demo.members.find((member) => member.id === otherId).activity = []; });
  const emptyState = list.querySelector('.overview-recent-activity__empty');
  assert.ok(emptyState, 'an empty profile receives an explicit next step');
  assert.match(emptyState.textContent, /No local activity yet/i);
  assert.match(emptyState.textContent, /Advance a game month/i);
  const openActivity = emptyState.querySelector('[data-portal-target="activity"]');
  assert.ok(openActivity, 'the empty state links to the full Activity page');
  openActivity.click();
  assert.equal(browserWindow.document.querySelector('[data-portal-page="activity"]').hidden, false);
});

test('Home Savings and Investing previews reflect the active profile local balances', () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === demo.active_member_id);
    student.savings_cents = 12345;
    student.positions = [{ symbol: 'ORB', shares: 2, cost_basis_cents: 2400, updated_at: '2026-12-01T00:00:00.000Z' }];
  });

  assert.equal(
    browserWindow.document.getElementById('overview-savings-preview-value').textContent,
    formatOrbsForTest(12345),
    'Savings preview reads the active profile’s local savings balance'
  );
  assert.equal(
    browserWindow.document.getElementById('overview-investing-preview-value').textContent,
    formatOrbsForTest(2400),
    'Investing preview reads the active profile’s fictional classroom portfolio value'
  );
  assert.match(browserWindow.document.getElementById('overview-investing-preview-note').textContent, /1 fictional local position/);

  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'sample-jordan';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal(
    browserWindow.document.getElementById('overview-savings-preview-value').textContent,
    formatOrbsForTest(12000),
    'switching profile replaces the Savings preview with that profile’s local balance'
  );
  assert.equal(browserWindow.document.getElementById('overview-investing-preview-value').textContent, formatOrbsForTest(0));
  assert.match(browserWindow.document.getElementById('overview-investing-preview-note').textContent, /No practice shares yet/);
});

test('copying the simulation key announces success in its own polite status', async () => {
  const status = browserWindow.document.getElementById('copy-id-status');
  assert.ok(status, 'the profile has a dedicated copy-result status');
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(status.getAttribute('aria-atomic'), 'true');

  const descriptor = Object.getOwnPropertyDescriptor(browserWindow.navigator, 'clipboard');
  let copiedValue = '';
  Object.defineProperty(browserWindow.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (value) => { copiedValue = value; } }
  });
  try {
    browserWindow.document.getElementById('copy-id').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(copiedValue, 'test-student');
    assert.equal(status.textContent.trim(), 'Simulation key copied to clipboard.');
    assert.equal(browserWindow.document.getElementById('copy-id').textContent.trim(), 'Copied');
    assert.equal(networkCalls, 0);
    await new Promise((resolve) => setTimeout(resolve, 1350));
    assert.equal(browserWindow.document.getElementById('copy-id').textContent.trim(), 'Copy simulation key');
  } finally {
    if (descriptor) Object.defineProperty(browserWindow.navigator, 'clipboard', descriptor);
    else delete browserWindow.navigator.clipboard;
  }
});

test('copying the simulation key announces clipboard failure beside the control', async () => {
  const status = browserWindow.document.getElementById('copy-id-status');
  assert.ok(status, 'the profile has a dedicated copy-result status');
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(status.getAttribute('aria-live'), 'polite');

  const descriptor = Object.getOwnPropertyDescriptor(browserWindow.navigator, 'clipboard');
  Object.defineProperty(browserWindow.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => { throw new Error('Clipboard denied'); } }
  });
  try {
    browserWindow.document.getElementById('copy-id').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(status.textContent.trim(), 'Clipboard is unavailable here; select and copy the internal simulation key manually.');
    assert.equal(networkCalls, 0);
  } finally {
    if (descriptor) Object.defineProperty(browserWindow.navigator, 'clipboard', descriptor);
    else delete browserWindow.navigator.clipboard;
  }
});

test('the local learning simulation starts with fictional balances and separate practice profiles', () => {
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,500.00');
  assert.match(browserWindow.document.querySelector('.demo-banner').textContent, /Local learning simulation · browser only/i);
  const notice = browserWindow.document.querySelector('.demo-banner').textContent;
  assert.match(notice, /Fictional profiles, balances, prices, and activity stay in this browser/i);
  assert.match(notice, /Club roster entries also stay in this browser; the roster starts blank and is separate from simulation data/i);
  assert.match(notice, /Browser storage is not secure account storage/i);
  assert.match(notice, /Do not enter personal or financial information/i);
  assert.equal(browserWindow.document.getElementById('member-name').textContent, 'Student');
  assert.doesNotMatch(browserWindow.document.body.textContent, /Solo testing mode|local testing app|browser-local testing mode|app demo data|Test Student|Test Admin/i);
  const demo = storedDemo();
  assert.equal(demo.version, 1);
  assert.equal(demo.active_member_id, 'test-student');
  assert.ok(demo.members.some((member) => member.id === 'sample-jordan'));
  assert.equal(browserWindow.document.getElementById('economy-setup-panel').hidden, false);
  assert.equal(demo.members.find((member) => member.id === 'test-student').economy.setupStatus, 'new');
});

test('students can select fictional practice profiles and see the selected local identity', () => {
  const persona = browserWindow.document.getElementById('demo-persona-select');
  const options = [...persona.options];

  assert.deepEqual(options.map((option) => option.value), [
    'test-student', 'sample-jordan', 'sample-riley', 'sample-casey', 'test-admin'
  ]);
  for (const id of ['sample-jordan', 'sample-riley', 'sample-casey']) {
    const option = options.find((entry) => entry.value === id);
    assert.match(option.textContent, /sample|practice/i, `${id} is clearly identified as fictional practice data`);
  }

  persona.value = 'sample-jordan';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));

  assert.equal(browserWindow.document.getElementById('profile-id').textContent, 'sample-jordan');
  assert.equal(browserWindow.document.getElementById('member-name').textContent, 'Sample Jordan');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,250.00');
  assert.equal(storedDemo().active_member_id, 'sample-jordan');
});

test('first-run setup saves borough, job and apartment without changing balances, month, history or activity', async () => {
  const initial = storedDemo().members.find((member) => member.id === 'test-student');
  const snapshot = {
    wallet: initial.wallet_cents,
    savings: initial.savings_cents,
    month: initial.economy.currentMonthId,
    history: initial.economy.history,
    activity: initial.activity
  };
  browserWindow.document.getElementById('economy-setup-borough').value = 'queens';
  browserWindow.document.getElementById('economy-setup-job').value = 'grocery-clerk';
  browserWindow.document.getElementById('economy-setup-apartment').value = 'shared-room';
  submit('economy-setup-form');

  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.setupStatus, 'complete');
  assert.equal(saved.economy.boroughId, 'queens');
  assert.equal(saved.economy.jobId, 'grocery-clerk');
  assert.equal(saved.economy.apartmentId, 'shared-room');
  assert.equal(saved.wallet_cents, snapshot.wallet);
  assert.equal(saved.savings_cents, snapshot.savings);
  assert.equal(saved.economy.currentMonthId, snapshot.month);
  assert.deepEqual(saved.economy.history, snapshot.history);
  assert.deepEqual(saved.activity, snapshot.activity);
  assert.equal(browserWindow.document.getElementById('economy-gross-pay').textContent, '+◈1,760.00');
  assert.equal(browserWindow.document.getElementById('economy-rent').textContent, '−◈725.00');
  assert.equal(browserWindow.document.getElementById('economy-net-flow').textContent, '+◈434.00');
  assert.equal(browserWindow.document.getElementById('economy-setup-panel').hidden, true);

  await reloadAppWithCurrentStorage();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(browserWindow.document.getElementById('economy-setup-borough').value, 'queens');
  assert.equal(browserWindow.document.getElementById('economy-setup-job').value, 'grocery-clerk');
  assert.equal(browserWindow.document.getElementById('economy-setup-apartment').value, 'shared-room');
  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'November 2026');
  assert.equal(saved.wallet_cents, snapshot.wallet);
  assert.equal(saved.savings_cents, snapshot.savings);
});

test('setup can be skipped, reopened, cancelled, and later saved without blocking the app', () => {
  const initial = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.getElementById('economy-setup-dismiss').click();
  assert.equal(browserWindow.document.getElementById('economy-setup-panel').hidden, true);
  assert.equal(browserWindow.document.getElementById('economy-setup-edit').hidden, false);
  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.setupStatus, 'skipped');
  assert.equal(saved.wallet_cents, initial.wallet_cents);
  assert.equal(saved.savings_cents, initial.savings_cents);
  assert.equal(saved.economy.currentMonthId, initial.economy.currentMonthId);

  browserWindow.document.getElementById('economy-setup-edit').click();
  assert.equal(browserWindow.document.getElementById('economy-setup-panel').hidden, false);
  browserWindow.document.getElementById('economy-setup-borough').value = 'manhattan';
  browserWindow.document.getElementById('economy-setup-dismiss').click();
  assert.equal(browserWindow.document.getElementById('economy-setup-panel').hidden, true);
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.boroughId, 'bronx', 'cancel discards unsaved form values');

  browserWindow.document.getElementById('economy-setup-edit').click();
  browserWindow.document.getElementById('economy-setup-borough').value = 'brooklyn';
  browserWindow.document.getElementById('economy-setup-job').value = 'library-aide';
  browserWindow.document.getElementById('economy-setup-apartment').value = 'private-room';
  submit('economy-setup-form');
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.setupStatus, 'complete');
  assert.equal(saved.economy.boroughId, 'brooklyn');
  assert.equal(saved.economy.jobId, 'library-aide');
  assert.equal(saved.economy.apartmentId, 'private-room');
  assert.equal(saved.wallet_cents, initial.wallet_cents);
  assert.equal(saved.savings_cents, initial.savings_cents);
});

test('older local economy history survives the setup migration and an edit after reload', async () => {
  const previous = storedDemo();
  const student = previous.members.find((member) => member.id === 'test-student');
  const oldHistory = [{
    monthId: '2026-12', boroughId: 'brooklyn', grossPayCents: 160000, taxWithheldCents: 16000,
    netPayCents: 144000, rentCents: 85000, transitCents: 10000, foodCents: 25000,
    utilitiesCents: 7500, totalBillsCents: 127500, netCashFlowCents: 16500,
    openingWalletCents: 150000, closingWalletCents: 166500, processedAt: '2026-12-01T00:00:00.000Z'
  }];
  student.wallet_cents = 166500;
  student.savings_cents = 2500;
  student.economy = { currentMonthId: '2026-12', boroughId: 'brooklyn', history: oldHistory };
  const startingActivity = student.activity;
  const raw = JSON.stringify(previous);
  browserWindow.localStorage.setItem(DEMO_KEY, raw);
  const event = new browserWindow.Event('storage');
  Object.defineProperties(event, { key: { value: DEMO_KEY }, newValue: { value: raw } });
  browserWindow.dispatchEvent(event);

  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'December 2026');
  assert.equal(browserWindow.document.getElementById('economy-setup-borough').value, 'brooklyn');
  browserWindow.document.getElementById('economy-setup-borough').value = 'queens';
  browserWindow.document.getElementById('economy-setup-job').value = 'grocery-clerk';
  browserWindow.document.getElementById('economy-setup-apartment').value = 'private-room';
  submit('economy-setup-form');

  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 166500);
  assert.equal(saved.savings_cents, 2500);
  assert.equal(saved.economy.currentMonthId, '2026-12');
  assert.deepEqual(saved.economy.history, oldHistory);
  assert.deepEqual(saved.activity, startingActivity);
  await reloadAppWithCurrentStorage();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.currentMonthId, '2026-12');
  assert.deepEqual(saved.economy.history, oldHistory);
  assert.equal(saved.wallet_cents, 166500);
  assert.equal(saved.savings_cents, 2500);
});

test('previous local profiles remain unchanged in storage and load after a reload without losing balances or profile data', async () => {
  const previous = storedDemo();
  const student = previous.members.find((member) => member.id === 'test-student');
  const admin = previous.members.find((member) => member.id === 'test-admin');
  student.id = 'demo-student'; student.display_name = 'Demo Student'; student.wallet_cents = 142500; student.savings_cents = 32750;
  delete student.economy;
  const profileSnapshot = {
    goals: [{ id: 'saved-goal', goal_name: 'College fund', target_cents: 75000, created_at: '2026-11-01T00:00:00.000Z' }],
    positions: [{ symbol: 'ORB', shares: 2, cost_basis_cents: 2400, updated_at: '2026-11-01T00:00:00.000Z' }],
    trades: [{ id: 'saved-trade', symbol: 'ORB', side: 'buy', shares: 2, price_cents: 1200, gross_cents: 2400, fee_cents: 12, placed_at: '2026-11-01T00:00:00.000Z' }],
    proposals: [{ id: 'saved-idea', business_name: 'Saved idea', category: 'Retail', problem_statement: 'A saved local problem statement.', offering: 'A saved local offering description.', operating_plan: 'A saved local operating plan.', status: 'local_demo', created_at: '2026-11-01T00:00:00.000Z' }]
  };
  delete previous.market;
  Object.assign(student, profileSnapshot);
  student.activity.push({ id: 'saved-activity', kind: 'move', memo: 'Saved local activity', amount_cents: 500, created_at: '2026-11-01T00:00:00.000Z' });
  admin.id = 'demo-admin'; admin.display_name = 'Demo Admin';
  previous.active_member_id = 'demo-student';
  const raw = JSON.stringify(previous);
  browserWindow.localStorage.setItem(DEMO_KEY, raw);
  const event = new browserWindow.Event('storage');
  Object.defineProperties(event, { key: { value: DEMO_KEY }, newValue: { value: raw } });
  browserWindow.dispatchEvent(event);
  assert.equal(browserWindow.document.getElementById('profile-id').textContent, 'test-student');
  assert.equal(browserWindow.document.getElementById('member-name').textContent, 'Student');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,425.00');
  assert.equal(browserWindow.document.getElementById('savings-balance').textContent, '◈327.50');
  assert.equal(browserWindow.document.getElementById('demo-persona-select').value, 'test-student');
  assert.equal(browserWindow.localStorage.getItem(DEMO_KEY), raw, 'normalization leaves the legacy storage shape untouched');

  await reloadAppWithCurrentStorage();
  assert.equal(browserWindow.document.getElementById('profile-id').textContent, 'test-student');
  assert.equal(browserWindow.document.getElementById('member-name').textContent, 'Student');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,425.00');
  assert.equal(browserWindow.document.getElementById('savings-balance').textContent, '◈327.50');
  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'November 2026');
  assert.equal(browserWindow.document.getElementById('market-month').textContent.includes('November 2026'), true);
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /College fund/);
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /◈327\.50 of ◈750\.00/);
  assert.match(browserWindow.document.getElementById('positions-list').textContent, /2 shares/);
  assert.equal(browserWindow.localStorage.getItem(DEMO_KEY), raw, 'the original legacy record remains reloadable and unchanged');
  const storedLegacyStudent = storedDemo().members.find((member) => member.id === 'demo-student');
  assert.equal(storedLegacyStudent.wallet_cents, 142500);
  assert.equal(storedLegacyStudent.savings_cents, 32750);
  assert.deepEqual(storedLegacyStudent.goals, profileSnapshot.goals);
  assert.deepEqual(storedLegacyStudent.positions, profileSnapshot.positions);
  assert.deepEqual(storedLegacyStudent.trades, profileSnapshot.trades);
  assert.deepEqual(storedLegacyStudent.proposals, profileSnapshot.proposals);
  assert.equal(storedLegacyStudent.positions[0].cost_basis_cents, 2400);
  assert.ok(storedLegacyStudent.activity.some((entry) => entry.id === 'saved-activity'));
  assert.equal(storedLegacyStudent.economy, undefined);
  assert.equal(browserWindow.document.getElementById('market-month').textContent.includes('November 2026'), true, 'legacy data receives a usable default market without rewriting the record');
  assert.equal(networkCalls, 0);
});

test('stale storage events are ignored before a later local edit can roll back balances', () => {
  const staleSnapshot = JSON.stringify(storedDemo());
  browserWindow.document.getElementById('move-amount').value = '20.00';
  submit('move-form');
  const afterMove = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(afterMove.wallet_cents, 148000);
  assert.equal(afterMove.savings_cents, 2000);

  const staleEvent = new browserWindow.Event('storage');
  Object.defineProperties(staleEvent, { key: { value: DEMO_KEY }, newValue: { value: staleSnapshot } });
  browserWindow.dispatchEvent(staleEvent);
  browserWindow.document.getElementById('economy-setup-borough').value = 'brooklyn';
  submit('economy-setup-form');

  const persisted = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(persisted.wallet_cents, 148000);
  assert.equal(persisted.savings_cents, 2000);
  assert.equal(persisted.economy.boroughId, 'brooklyn');
  assert.equal(networkCalls, 0);
});

test('borough selection changes the estimate, then one month posts exact local payroll and bill activity', () => {
  const initial = storedDemo().members.find((member) => member.id === 'test-student');
  const initialWallet = initial.wallet_cents;
  const initialSavings = initial.savings_cents;
  const borough = browserWindow.document.getElementById('economy-setup-borough');
  borough.value = 'manhattan';
  submit('economy-setup-form');

  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'November 2026');
  assert.equal(browserWindow.document.getElementById('economy-next-month').textContent, 'December 2026');
  assert.equal(browserWindow.document.getElementById('economy-rent').textContent, '−◈1,100.00');
  assert.equal(browserWindow.document.getElementById('economy-net-flow').textContent, '−◈85.00');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,500.00');
  assert.equal(browserWindow.document.getElementById('savings-balance').textContent, '◈0.00');
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').economy.boroughId, 'manhattan');

  browserWindow.document.getElementById('economy-advance-button').click();
  const posted = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(posted.wallet_cents, initialWallet - 8500);
  assert.equal(posted.savings_cents, initialSavings);
  assert.equal(posted.economy.currentMonthId, '2026-12');
  assert.equal(posted.economy.history.length, 1);
  assert.deepEqual(
    Object.fromEntries(['grossPayCents', 'taxWithheldCents', 'netPayCents', 'rentCents', 'transitCents', 'foodCents', 'utilitiesCents', 'totalBillsCents', 'netCashFlowCents'].map((key) => [key, posted.economy.history[0][key]])),
    { grossPayCents: 160000, taxWithheldCents: 16000, netPayCents: 144000, rentCents: 110000, transitCents: 10000, foodCents: 25000, utilitiesCents: 7500, totalBillsCents: 152500, netCashFlowCents: -8500 }
  );
  const settlementActivity = posted.activity.filter((entry) => ['paycheck', 'tax', 'rent', 'transit', 'food', 'utilities'].includes(entry.kind));
  assert.equal(settlementActivity.length, 6);
  assert.deepEqual(Object.fromEntries(settlementActivity.map((entry) => [entry.kind, entry.amount_cents])), {
    utilities: -7500,
    food: -25000,
    transit: -10000,
    rent: -110000,
    tax: -16000,
    paycheck: 160000
  });
  assert.match(browserWindow.document.getElementById('economy-last-posted').textContent, /December 2026.*−◈85\.00.*◈1,415\.00/);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /posted locally/i);
  assert.equal(networkCalls, 0);
});

test('saved non-default job and apartment drive payroll, rent and settlement history', () => {
  const initial = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.getElementById('economy-setup-borough').value = 'queens';
  browserWindow.document.getElementById('economy-setup-job').value = 'grocery-clerk';
  browserWindow.document.getElementById('economy-setup-apartment').value = 'private-room';
  submit('economy-setup-form');
  assert.equal(browserWindow.document.getElementById('economy-net-flow').textContent, '+◈107.75');

  browserWindow.document.getElementById('economy-advance-button').click();
  const posted = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(posted.wallet_cents, initial.wallet_cents + 10775);
  assert.equal(posted.savings_cents, initial.savings_cents);
  assert.equal(posted.economy.currentMonthId, '2026-12');
  assert.equal(posted.economy.history[0].jobId, 'grocery-clerk');
  assert.equal(posted.economy.history[0].apartmentId, 'private-room');
  assert.equal(posted.economy.history[0].grossPayCents, 176000);
  assert.equal(posted.economy.history[0].rentCents, 105125);
  assert.equal(posted.economy.history[0].netCashFlowCents, 10775);
  assert.match(posted.activity.find((entry) => entry.kind === 'paycheck').memo, /Grocery clerk gross wages/);
  assert.match(posted.activity.find((entry) => entry.kind === 'rent').memo, /Queens Private room rent/);
  assert.equal(networkCalls, 0);
});

test('legacy economy profiles gain career defaults without losing their saved job or balances', async () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.economy.jobId = 'grocery-clerk';
    delete student.economy.career;
  });
  await reloadAppWithCurrentStorage();

  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 150000);
  assert.equal(student.economy.jobId, 'grocery-clerk');
  assert.equal(student.economy.career, undefined, 'reading a legacy save does not rewrite it before an edit');
  assert.equal(browserWindow.document.getElementById('economy-setup-job').value, 'grocery-clerk');
  assert.equal(browserWindow.document.querySelector('option[value="operations-coordinator"]').disabled, true);
  assert.equal(browserWindow.document.querySelector('[data-career-course="business-foundations"]').disabled, false);

  browserWindow.document.getElementById('economy-setup-borough').value = 'queens';
  submit('economy-setup-form');
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.economy.jobId, 'grocery-clerk');
  assert.deepEqual(student.economy.career, { activeCourseId: null, activeMonths: 0, completedCourseIds: [] });
  assert.equal(networkCalls, 0);
});

test('career training advances only with posted payroll, persists on reload, and unlocks future higher-paying jobs', async () => {
  const initial = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.querySelector('[data-career-course="business-foundations"]').click();
  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.deepEqual(student.economy.career, { activeCourseId: 'business-foundations', activeMonths: 0, completedCourseIds: [] });
  assert.equal(student.wallet_cents, initial.wallet_cents, 'in-app training is free');
  assert.match(browserWindow.document.getElementById('career-message').textContent, /progress advances only/i);

  browserWindow.document.getElementById('economy-advance-button').click();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.economy.career.activeMonths, 1);
  assert.equal(student.economy.history[0].jobId, 'cafe-assistant');
  assert.equal(student.economy.history[0].grossPayCents, 160000);
  assert.equal(browserWindow.document.querySelector('option[value="operations-coordinator"]').disabled, true);

  await reloadAppWithCurrentStorage();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.economy.career.activeCourseId, 'business-foundations');
  assert.equal(student.economy.career.activeMonths, 1);
  browserWindow.document.getElementById('economy-advance-button').click();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.economy.career.activeCourseId, null);
  assert.deepEqual(student.economy.career.completedCourseIds, ['business-foundations']);
  assert.equal(student.economy.history[0].grossPayCents, 160000, 'the completion month keeps the old job wage');
  assert.equal(browserWindow.document.querySelector('option[value="operations-coordinator"]').disabled, false);
  assert.equal(browserWindow.document.querySelector('option[value="finance-assistant"]').disabled, true);
  assert.equal(browserWindow.document.querySelector('[data-career-course="applied-finance"]').disabled, false);
  assert.match(browserWindow.document.getElementById('career-message').textContent, /unlocked/i);

  const jobSelect = browserWindow.document.getElementById('economy-setup-job');
  jobSelect.value = 'operations-coordinator';
  submit('economy-setup-form');
  assert.equal(browserWindow.document.getElementById('economy-gross-pay').textContent, '+◈2,240.00');
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').economy.history.length, 2);

  browserWindow.document.getElementById('economy-advance-button').click();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.economy.history[0].jobId, 'operations-coordinator');
  assert.equal(student.economy.history[0].grossPayCents, 224000);
  assert.equal(student.economy.history[1].jobId, 'cafe-assistant');
  assert.equal(networkCalls, 0);
});

test('locked jobs are rejected and duplicate months award no career progress', () => {
  browserWindow.document.querySelector('[data-career-course="business-foundations"]').click();
  const before = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.getElementById('economy-setup-job').value = 'finance-assistant';
  submit('economy-setup-form');
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').economy.jobId, 'cafe-assistant');
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /listed borough|training/i);

  updateStoredDemo((demo) => {
    demo.members.find((member) => member.id === 'test-student').economy.lastSettledMonthId = '2026-12';
  });
  browserWindow.document.getElementById('economy-advance-button').click();
  const after = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(after.wallet_cents, before.wallet_cents);
  assert.equal(after.economy.currentMonthId, '2026-11');
  assert.equal(after.economy.career.activeCourseId, 'business-foundations');
  assert.equal(after.economy.career.activeMonths, 0);
  assert.equal(after.economy.history.length, 0);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /already posted locally/i);
  assert.equal(networkCalls, 0);
});

test('demo transfers mutate both fictional local balances and persist without contacting a server', () => {
  const recipient = browserWindow.document.getElementById('recipient-id');
  recipient.value = 'sample-jordan';
  browserWindow.document.getElementById('transfer-amount').value = '10.00';
  browserWindow.document.getElementById('transfer-note').value = 'practice';
  submit('transfer-form');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,490.00');
  const demo = storedDemo();
  assert.equal(demo.members.find((member) => member.id === 'test-student').wallet_cents, 149000);
  assert.equal(demo.members.find((member) => member.id === 'sample-jordan').wallet_cents, 126000);
  assert.match(browserWindow.document.getElementById('transfer-message').textContent, /only/i);
  assert.equal(networkCalls, 0);
});

test('account moves, savings goals, fictional trades, and ideas update local state', () => {
  browserWindow.document.getElementById('move-amount').value = '20.00';
  submit('move-form');
  assert.equal(browserWindow.document.getElementById('savings-balance').textContent, '◈20.00');

  browserWindow.document.getElementById('savings-goal-name').value = 'Club trip';
  browserWindow.document.getElementById('savings-goal-target').value = '100.00';
  submit('savings-goal-form');
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /Club trip/);

  browserWindow.document.getElementById('trade-symbol').value = 'ORB';
  browserWindow.document.getElementById('trade-side').value = 'buy';
  browserWindow.document.getElementById('trade-shares').value = '2';
  submit('trade-form');
  assert.match(browserWindow.document.getElementById('positions-list').textContent, /2 shares/);

  browserWindow.document.getElementById('proposal-business-name').value = 'Student Snack Stand';
  browserWindow.document.getElementById('proposal-problem').value = 'Students need affordable snacks between classes.';
  browserWindow.document.getElementById('proposal-offering').value = 'A small rotating menu of affordable snacks.';
  browserWindow.document.getElementById('proposal-plan').value = 'Start with a survey and a sample menu for classmates.';
  submit('proposal-form');
  assert.match(browserWindow.document.getElementById('proposal-list').textContent, /Student Snack Stand/);
  assert.match(browserWindow.document.getElementById('proposal-message').textContent, /not sent/i);

  const student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.savings_cents, 2000);
  assert.equal(student.goals.length, 1);
  assert.equal(student.positions.find((position) => position.symbol === 'ORB').shares, 2);
  assert.equal(student.proposals.length, 1);
  assert.equal(networkCalls, 0);
});

test('trade estimate refreshes after the fictional market advances without field changes', () => {
  const symbol = browserWindow.document.getElementById('trade-symbol');
  const side = browserWindow.document.getElementById('trade-side');
  const shares = browserWindow.document.getElementById('trade-shares');
  const estimate = browserWindow.document.getElementById('trade-estimate');
  const openingQuote = storedDemo().market.quotes.find((quote) => quote.symbol === 'ORB');
  symbol.value = 'ORB';
  symbol.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  side.value = 'buy';
  side.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  shares.value = '3';
  shares.dispatchEvent(new browserWindow.Event('input', { bubbles: true }));

  const openingEstimate = estimate.textContent;
  assert.equal(openingEstimate, 'Practice estimate: ◈36.18 wallet cost, including ◈0.18 fee. No live quote or server is used.');
  browserWindow.document.getElementById('economy-advance-button').click();

  const nextQuote = storedDemo().market.quotes.find((quote) => quote.symbol === 'ORB');
  assert.notEqual(nextQuote.price_cents, openingQuote.price_cents);
  const grossCents = nextQuote.price_cents * 3;
  const feeCents = Number((BigInt(grossCents) * 50n + 5000n) / 10000n);
  const expectedEstimate = `Practice estimate: ${formatOrbsForTest(grossCents + feeCents)} wallet cost, including ${formatOrbsForTest(feeCents)} fee. No live quote or server is used.`;
  assert.notEqual(estimate.textContent, openingEstimate);
  assert.equal(estimate.textContent, expectedEstimate);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').trades.length, 0);
  assert.equal(networkCalls, 0);
});

test('fictional market movement, open and realized gain/loss persist with local trades', async () => {
  const openingMarket = storedDemo().market;
  assert.equal(openingMarket.currentMonthId, '2026-11');
  const initialQuote = openingMarket.quotes.find((quote) => quote.symbol === 'ORB');
  assert.equal(initialQuote.price_cents, 1200);

  browserWindow.document.getElementById('trade-symbol').value = 'ORB';
  browserWindow.document.getElementById('trade-side').value = 'buy';
  browserWindow.document.getElementById('trade-shares').value = '3';
  submit('trade-form');
  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.positions[0].cost_basis_cents, 3618);
  assert.match(browserWindow.document.getElementById('positions-list').textContent, /Open gain\/loss −◈0\.18/);
  assert.match(browserWindow.document.getElementById('portfolio-summary').textContent, /Fee-inclusive cost basis ◈36\.18/);

  browserWindow.document.getElementById('economy-advance-button').click();
  const posted = storedDemo();
  assert.equal(posted.market.currentMonthId, '2026-12');
  const decemberQuote = posted.market.quotes.find((quote) => quote.symbol === 'ORB');
  assert.notEqual(decemberQuote.price_cents, initialQuote.price_cents);
  assert.equal(decemberQuote.change_cents, decemberQuote.price_cents - initialQuote.price_cents);
  assert.equal(browserWindow.document.getElementById('market-month').textContent.includes('December 2026'), true);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /prices also moved/i);
  const openValueCents = decemberQuote.price_cents * 3;
  const openGainLossCents = openValueCents - 3618;
  assert.match(browserWindow.document.getElementById('portfolio-summary').textContent, new RegExp(`Open value ${formatOrbsForTest(openValueCents).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(browserWindow.document.getElementById('portfolio-summary').textContent.includes(`Unrealized ${formatSignedOrbsForTest(openGainLossCents)}`));

  browserWindow.document.getElementById('trade-side').value = 'sell';
  browserWindow.document.getElementById('trade-shares').value = '3';
  submit('trade-form');
  const sold = storedDemo();
  student = sold.members.find((member) => member.id === 'test-student');
  const grossProceeds = decemberQuote.price_cents * 3;
  const sellFee = Number((BigInt(grossProceeds) * 50n + 5000n) / 10000n);
  const realizedGainLoss = grossProceeds - sellFee - 3618;
  assert.equal(student.positions.length, 0);
  assert.equal(student.realized_investment_pl_cents, realizedGainLoss);
  assert.equal(student.trades[0].released_cost_basis_cents, 3618);
  assert.equal(student.trades[0].realized_pl_cents, realizedGainLoss);
  assert.ok(browserWindow.document.getElementById('portfolio-summary').textContent.includes(`Realized ${formatSignedOrbsForTest(realizedGainLoss)}`));
  assert.ok(browserWindow.document.getElementById('trade-history').textContent.includes(`realized ${formatSignedOrbsForTest(realizedGainLoss)}`));

  const persistedMarket = JSON.stringify(sold.market);
  await reloadAppWithCurrentStorage();
  const reloadedStudent = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(JSON.stringify(storedDemo().market), persistedMarket);
  assert.equal(reloadedStudent.realized_investment_pl_cents, realizedGainLoss);
  assert.equal(reloadedStudent.trades[0].realized_pl_cents, realizedGainLoss);
  assert.ok(browserWindow.document.getElementById('portfolio-summary').textContent.includes(`Realized ${formatSignedOrbsForTest(realizedGainLoss)}`));
  assert.equal(networkCalls, 0);
});

test('goal contributions move equal wallet and savings amounts, enforce limits, and persist assigned balances', async () => {
  browserWindow.document.getElementById('savings-goal-name').value = 'Club trip';
  browserWindow.document.getElementById('savings-goal-target').value = '25.00';
  submit('savings-goal-form');

  let form = goalContributionForm('Club trip');
  assert.equal(form.elements.amount.max, '25.00');
  form.elements.amount.value = '0.00';
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(browserWindow.document.getElementById('goal-contribution-message').textContent, /greater than zero/i);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').wallet_cents, 150000);

  form = goalContributionForm('Club trip');
  form.elements.amount.value = '25.01';
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(browserWindow.document.getElementById('goal-contribution-message').textContent, /cannot exceed the target/i);

  form = goalContributionForm('Club trip');
  form.elements.amount.value = '10.00';
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 149000);
  assert.equal(student.savings_cents, 1000);
  assert.equal(student.goals[0].saved_cents, 1000);
  assert.equal(student.wallet_cents + student.savings_cents, 150000);
  assert.ok(student.activity.some((entry) => entry.kind === 'goal-contribution' && entry.amount_cents === 1000));
  const clubTripCard = [...browserWindow.document.querySelectorAll('#savings-goal-list .mh-lesson')]
    .find((card) => card.querySelector('.mh-lesson__title')?.textContent === 'Club trip');
  assert.equal(clubTripCard.querySelector('.mh-checklist__copy').textContent, 'Saved ◈10.00 of ◈25.00');
  assert.equal(clubTripCard.querySelector('.mh-checklist__value').textContent, '40%');
  assert.equal(clubTripCard.querySelector('.mh-progress').getAttribute('aria-valuenow'), '40');

  browserWindow.document.getElementById('move-direction').value = 'savings_to_wallet';
  browserWindow.document.getElementById('move-amount').value = '0.01';
  submit('move-form');
  assert.match(browserWindow.document.getElementById('move-message').textContent, /reserved for goals/i);
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 149000);
  assert.equal(student.savings_cents, 1000);

  browserWindow.document.querySelector('#savings-goal-list .mh-lesson button[data-goal-action="edit"]').click();
  assert.match(browserWindow.document.getElementById('savings-goal-message').textContent, /Editing this browser-local savings target only/i);
  browserWindow.document.getElementById('savings-goal-target').value = '9.00';
  submit('savings-goal-form');
  assert.match(browserWindow.document.getElementById('savings-goal-message').textContent, /cannot be lower/i);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').goals[0].target_cents, 2500);

  await reloadAppWithCurrentStorage();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 149000);
  assert.equal(student.savings_cents, 1000);
  assert.equal(student.goals[0].saved_cents, 1000);
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /◈10\.00 of ◈25\.00/);

  browserWindow.document.querySelector('#savings-goal-list .mh-lesson button[data-goal-action="delete"]').click();
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').savings_cents, 1000, 'deleting a goal releases the earmark but does not delete savings');
  browserWindow.document.getElementById('move-direction').value = 'savings_to_wallet';
  browserWindow.document.getElementById('move-amount').value = '10.00';
  submit('move-form');
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 150000);
  assert.equal(student.savings_cents, 0);
  assert.equal(networkCalls, 0);
});

test('legacy goals keep shared progress until first contribution, then carry existing unassigned savings forward', async () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.savings_cents = 2000;
    student.goals = [{ id: 'legacy-trip', goal_name: 'Legacy trip', target_cents: 10000, created_at: '2026-11-01T00:00:00.000Z' }];
  });
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /◈20\.00 of ◈100\.00/);
  let form = goalContributionForm('Legacy trip');
  form.elements.amount.value = '10.00';
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 149000);
  assert.equal(student.savings_cents, 3000);
  assert.equal(student.goals[0].saved_cents, 3000);
  assert.match(browserWindow.document.getElementById('goal-contribution-message').textContent, /Existing unassigned savings of ◈20\.00 was carried into this goal/);
  await reloadAppWithCurrentStorage();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.goals[0].saved_cents, 3000);
  assert.match(browserWindow.document.getElementById('savings-goal-list').textContent, /◈30\.00 of ◈100\.00/);
  assert.equal(networkCalls, 0);
});

test('goal contributions reject an insufficient wallet without partially changing either balance', () => {
  browserWindow.document.getElementById('savings-goal-name').value = 'Small goal';
  browserWindow.document.getElementById('savings-goal-target').value = '100.00';
  submit('savings-goal-form');
  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').wallet_cents = 500; });
  const form = goalContributionForm('Small goal');
  form.elements.amount.value = '10.00';
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(browserWindow.document.getElementById('goal-contribution-message').textContent, /wallet does not have enough/i);
  const student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.wallet_cents, 500);
  assert.equal(student.savings_cents, 0);
  assert.equal(student.goals[0].saved_cents, 0);
  assert.equal(networkCalls, 0);
});

test('negative wallet balances disable goal contribution actions', () => {
  browserWindow.document.getElementById('savings-goal-name').value = 'Negative wallet goal';
  browserWindow.document.getElementById('savings-goal-target').value = '100.00';
  submit('savings-goal-form');
  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').wallet_cents = -500; });
  const goalCard = [...browserWindow.document.querySelectorAll('#savings-goal-list .mh-lesson')]
    .find((card) => card.querySelector('.mh-lesson__title')?.textContent === 'Negative wallet goal');
  assert.ok(goalCard, 'the negative-wallet goal remains visible');
  assert.equal(goalCard.querySelector('button[data-goal-action="contribute"]').disabled, true);
  assert.equal(browserWindow.document.getElementById('goal-contribution-sheet').open, false);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').wallet_cents, -500);
  assert.equal(networkCalls, 0);
});

test('monthly savings interest is previewed, credited once, persisted on reload, and protected from a duplicate month replay', async () => {
  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').savings_cents = 100000; });
  assert.equal(browserWindow.document.getElementById('economy-savings-interest-estimate').textContent, '+◈1.67');
  browserWindow.document.getElementById('economy-advance-button').click();
  let student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.savings_cents, 100167);
  assert.equal(student.economy.currentMonthId, '2026-12');
  assert.equal(student.economy.lastSettledMonthId, '2026-12');
  assert.equal(student.economy.history.length, 1);
  assert.deepEqual(
    [student.economy.history[0].openingSavingsCents, student.economy.history[0].interestCreditCents, student.economy.history[0].closingSavingsCents],
    [100000, 167, 100167]
  );
  assert.equal(student.activity.filter((entry) => entry.kind === 'savings-interest').length, 1);
  assert.match(browserWindow.document.getElementById('economy-last-posted').textContent, /savings interest \+◈1\.67/);

  await reloadAppWithCurrentStorage();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.savings_cents, 100167);
  assert.equal(browserWindow.document.getElementById('savings-balance').textContent, '◈1,001.67');
  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'December 2026');

  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').economy.currentMonthId = '2026-11'; });
  browserWindow.document.getElementById('economy-advance-button').click();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.savings_cents, 100167);
  assert.equal(student.economy.history.length, 1);
  assert.equal(student.activity.filter((entry) => entry.kind === 'savings-interest').length, 1);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /already posted locally/i);

  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').economy.currentMonthId = '2026-12'; });
  await reloadAppWithCurrentStorage();
  student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(student.savings_cents, 100167);
  assert.equal(student.economy.history.length, 1);
  assert.equal(networkCalls, 0);
});

test('desktop sidebar remains interactive while a closed mobile sidebar stays inert', () => {
  mobileViewport = false;
  browserWindow.dispatchEvent(new browserWindow.Event('resize'));
  const nav = browserWindow.document.getElementById('portal-nav');
  assert.equal(nav.dataset.open, 'false');
  assert.equal(nav.hasAttribute('inert'), false);

  nav.querySelector('[data-portal-target="savings"]').click();
  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);

  nav.querySelector('[data-portal-target="overview"]').click();
  mobileViewport = true;
  const edgeStart = touch(1, 48, 100);
  dispatchTouch(browserWindow.document, 'touchstart', edgeStart);
  const edgeMove = touch(1, 198, 100);
  dispatchTouch(browserWindow.document, 'touchmove', edgeMove);
  dispatchTouch(browserWindow.document, 'touchend', edgeMove, []);
  assert.equal(nav.dataset.open, 'true');
  assert.equal(nav.hasAttribute('inert'), false);
  browserWindow.document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(nav.hasAttribute('inert'), true);
});

test('Admin opens on a blank club roster that stays separate from simulation and financial data', async (context) => {
  const rosterKey = 'mh-orbs-public-roster:v1';
  const previousRoster = browserWindow.localStorage.getItem(rosterKey);
  context.after(async () => {
    if (previousRoster === null) browserWindow.localStorage.removeItem(rosterKey);
    else browserWindow.localStorage.setItem(rosterKey, previousRoster);
    await reloadAppWithCurrentStorage();
  });

  browserWindow.localStorage.removeItem(rosterKey);
  await reloadAppWithCurrentStorage();
  const scenarioBefore = browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY);
  const lookBefore = browserWindow.localStorage.getItem(LOOK_KEY);
  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();

  assert.equal(browserWindow.document.querySelector('#admin-panel-members').hidden, false, 'Admin opens on the club roster');
  assert.equal(browserWindow.document.querySelector('#admin-tabs [data-admin-target="members"]').getAttribute('aria-selected'), 'true');
  assert.equal(browserWindow.document.getElementById('admin-count-members'), null, 'fictional member counts are not presented as a club roster');
  assert.equal(browserWindow.document.getElementById('admin-member-list'), null, 'simulation personas have no Admin roster list');
  assert.doesNotMatch(browserWindow.document.getElementById('admin-tools-view').textContent, /Test Student|Test Admin|Sample Jordan|Sample Riley|Sample Casey/);
  assert.ok(storedDemo().members.some((member) => member.id === 'sample-jordan'), 'simulation fixtures remain available outside the club roster');

  const notice = browserWindow.document.getElementById('public-roster-local-only-notice');
  assert.ok(notice, 'the local-only roster limitation is described in the Admin area');
  assert.match(notice.textContent, /not shared/i);
  assert.match(notice.textContent, /alias/i);
  assert.match(notice.textContent, /financial/i);
  assert.match(browserWindow.document.getElementById('public-roster-title').textContent, /club roster/i);
  assert.equal(browserWindow.localStorage.getItem(rosterKey), null, 'the blank default is not seeded into storage');
  assert.match(browserWindow.document.querySelector('#public-roster-list .empty').textContent, /no members/i);

  const demoBeforeAdd = browserWindow.localStorage.getItem(DEMO_KEY);
  browserWindow.document.getElementById('public-roster-alias').value = '<b>Atlas</b>';
  browserWindow.document.getElementById('public-roster-role').value = 'officer';
  submit('public-roster-form');

  const saved = JSON.parse(browserWindow.localStorage.getItem(rosterKey));
  assert.equal(saved.version, 1);
  assert.equal(saved.entries.length, 1);
  assert.deepEqual(Object.keys(saved.entries[0]).sort(), ['alias', 'id', 'role']);
  assert.ok(saved.entries[0].id);
  assert.equal(saved.entries[0].alias, '<b>Atlas</b>');
  assert.equal(saved.entries[0].role, 'officer');
  assert.equal(browserWindow.localStorage.getItem(DEMO_KEY), demoBeforeAdd, 'adding a draft entry does not change fictional profile or balance data');
  assert.equal(browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY), scenarioBefore);
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), lookBefore);

  await reloadAppWithCurrentStorage();
  assert.match(browserWindow.document.getElementById('portal-status').textContent, /club roster is separate and browser-local/i);
  assert.doesNotMatch(browserWindow.document.getElementById('portal-status').textContent, /roster remains blank/i);
  const rosterRow = browserWindow.document.querySelector('#public-roster-list .admin-member-row');
  assert.ok(rosterRow);
  assert.equal(rosterRow.querySelector('b'), null, 'aliases are rendered as text rather than interpreted as HTML');
  assert.match(rosterRow.textContent, /<b>Atlas<\/b>/);
  rosterRow.querySelector('[data-public-roster-remove]').click();
  assert.equal(JSON.parse(browserWindow.localStorage.getItem(rosterKey)).entries.length, 0);
  assert.match(browserWindow.document.querySelector('#public-roster-list .empty').textContent, /no members/i);
  assert.equal(networkCalls, 0);
});

test('Confirmed reset clears the browser-local roster while cancel keeps both stores', async (context) => {
  const rosterKey = 'mh-orbs-public-roster:v1';
  const previousRoster = browserWindow.localStorage.getItem(rosterKey);
  context.after(async () => {
    if (previousRoster === null) browserWindow.localStorage.removeItem(rosterKey);
    else browserWindow.localStorage.setItem(rosterKey, previousRoster);
    await reloadAppWithCurrentStorage();
  });

  browserWindow.localStorage.removeItem(rosterKey);
  await reloadAppWithCurrentStorage();

  const scenarioSave = saveStudentScenarioProgress(
    browserWindow.localStorage,
    'sample-jordan',
    SHARED_SCENARIO.choices[0].id,
    true
  );
  assert.equal(scenarioSave.ok, true, 'scenario progress can be saved for the regression test');
  const scenarioBefore = browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY);
  browserWindow.localStorage.setItem(LOOK_KEY, '{"version":1,"mode":"dark"}');
  const lookBefore = browserWindow.localStorage.getItem(LOOK_KEY);

  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  browserWindow.document.getElementById('public-roster-alias').value = 'Atlas';
  browserWindow.document.getElementById('public-roster-role').value = 'officer';
  submit('public-roster-form');
  assert.equal(JSON.parse(browserWindow.localStorage.getItem(rosterKey)).entries.length, 1, 'a roster entry exists before reset');

  const demoBefore = browserWindow.localStorage.getItem(DEMO_KEY);
  const rosterBefore = browserWindow.localStorage.getItem(rosterKey);

  browserWindow.confirm = () => false;
  browserWindow.document.getElementById('reset-demo-button').click();
  assert.equal(browserWindow.localStorage.getItem(rosterKey), rosterBefore, 'cancelling preserves the roster entry');
  assert.equal(browserWindow.localStorage.getItem(DEMO_KEY), demoBefore, 'cancelling preserves simulation data');
  assert.equal(browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY), scenarioBefore, 'cancelling preserves scenario progress');
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), lookBefore, 'cancelling preserves Look Studio settings');

  browserWindow.confirm = () => true;
  browserWindow.document.getElementById('reset-demo-button').click();
  assert.equal(browserWindow.localStorage.getItem(rosterKey), null, 'confirmed reset clears the local roster');
  assert.match(browserWindow.document.getElementById('portal-status').textContent, /roster entries have been reset/i);
  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  assert.match(browserWindow.document.querySelector('#public-roster-list .empty').textContent, /no members/i, 'the roster UI returns to its blank default');
  assert.equal(browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY), scenarioBefore, 'confirmed reset preserves scenario progress');
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), lookBefore, 'confirmed reset preserves Look Studio settings');
  assert.equal(networkCalls, 0);
});

test('a reset that storage refuses stays non-destructive and reports exactly what happened', async () => {
  const resetStores = [
    'mh-orbs-local-demo-v1',
    'mh-orbs-public-roster:v1',
    'mh-orbs-onboarding-profiles:v1',
    'mh-orbs-onboarding-last-profile:v1'
  ];
  const storageDescriptor = Object.getOwnPropertyDescriptor(browserWindow, 'localStorage');
  assert.ok(storageDescriptor?.configurable, 'the test can temporarily replace the per-window storage accessor');
  const backend = browserWindow.localStorage;

  const markSavedData = async () => {
    const demo = JSON.parse(backend.getItem('mh-orbs-local-demo-v1'));
    demo.members.find((member) => member.id === 'test-student').wallet_cents = 123456;
    backend.setItem('mh-orbs-local-demo-v1', JSON.stringify(demo));
    backend.setItem('mh-orbs-public-roster:v1', JSON.stringify({ version: 1, entries: [{ alias: 'Keeper', role: 'member' }] }));
    backend.setItem('mh-orbs-onboarding-profiles:v1', JSON.stringify({ version: 1, profiles: [] }));
    backend.setItem('mh-orbs-onboarding-last-profile:v1', JSON.stringify({ id: 'practice-test-student' }));
    await reloadAppWithCurrentStorage();
  };

  try {
    for (const refusedKey of resetStores) {
      await markSavedData();
      const demoBefore = backend.getItem('mh-orbs-local-demo-v1');
      const savedBefore = Object.fromEntries(resetStores.map((key) => [key, backend.getItem(key)]));

      Object.defineProperty(browserWindow, 'localStorage', {
        configurable: true,
        value: {
          getItem: (key) => backend.getItem(key),
          setItem: (key, value) => backend.setItem(key, value),
          removeItem: (key) => {
            if (key === refusedKey) throw new Error('Storage refused the removal');
            return backend.removeItem(key);
          },
          key: (index) => backend.key(index),
          get length() { return backend.length; },
          clear: () => backend.clear()
        }
      });
      try {
        browserWindow.confirm = () => true;
        browserWindow.document.getElementById('reset-demo-button').click();
        const status = browserWindow.document.getElementById('portal-status').textContent;
        assert.match(status, /reset is incomplete|nothing was cleared/i,
          `the status names the partial outcome when ${refusedKey} refuses`);

        if (refusedKey === 'mh-orbs-local-demo-v1') {
          assert.equal(backend.getItem('mh-orbs-local-demo-v1'), demoBefore,
            'a refused simulation removal leaves the saved record byte-for-byte intact');
          assert.match(status, /Nothing was overwritten/i);
          assert.match(browserWindow.document.getElementById('demo-storage-status').textContent, /left unchanged/i,
            'the storage banner says the surviving data was left unchanged');
          const stillMarked = JSON.parse(backend.getItem('mh-orbs-local-demo-v1'));
          assert.equal(stillMarked.members.find((member) => member.id === 'test-student').wallet_cents, 123456,
            'no fresh defaults were saved over the surviving simulation record');
        } else {
          // The simulation key cleared, so fresh defaults are saved again; the
          // store that refused keeps its previous bytes.
          const refreshed = JSON.parse(backend.getItem('mh-orbs-local-demo-v1'));
          assert.equal(refreshed.members.find((member) => member.id === 'test-student').wallet_cents, 150000,
            'a cleared simulation key is repopulated with the fresh fictional defaults');
          assert.equal(backend.getItem(refusedKey), savedBefore[refusedKey],
            `the store that refused (${refusedKey}) keeps its previous content`);
        }
        for (const key of resetStores) {
          if (key === refusedKey || key === 'mh-orbs-local-demo-v1') continue;
          assert.equal(backend.getItem(key), null,
            `a store that allows removal (${key}) is still cleared when ${refusedKey} refuses`);
        }
      } finally {
        Object.defineProperty(browserWindow, 'localStorage', storageDescriptor);
      }
    }

    // Every removal refused: nothing cleared, nothing overwritten.
    await markSavedData();
    const demoBefore = backend.getItem('mh-orbs-local-demo-v1');
    Object.defineProperty(browserWindow, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key) => backend.getItem(key),
        setItem: (key, value) => backend.setItem(key, value),
        removeItem: () => { throw new Error('Storage refused every removal'); },
        key: (index) => backend.key(index),
        get length() { return backend.length; },
        clear: () => backend.clear()
      }
    });
    try {
      browserWindow.confirm = () => true;
      browserWindow.document.getElementById('reset-demo-button').click();
      const status = browserWindow.document.getElementById('portal-status').textContent;
      assert.match(status, /nothing was cleared and nothing was overwritten/i);
      assert.equal(backend.getItem('mh-orbs-local-demo-v1'), demoBefore,
        'with every removal refused, the saved simulation record is untouched');
      for (const key of resetStores) assert.notEqual(backend.getItem(key), null, `${key} survives a fully refused reset`);
    } finally {
      Object.defineProperty(browserWindow, 'localStorage', storageDescriptor);
    }
  } finally {
    await reloadAppWithCurrentStorage();
  }
});

test('invalid saved public roster data stays unchanged and read-only in the Admin panel', async (context) => {
  const rosterKey = 'mh-orbs-public-roster:v1';
  const previousRoster = browserWindow.localStorage.getItem(rosterKey);
  context.after(async () => {
    if (previousRoster === null) browserWindow.localStorage.removeItem(rosterKey);
    else browserWindow.localStorage.setItem(rosterKey, previousRoster);
    await reloadAppWithCurrentStorage();
  });

  const invalidRaw = JSON.stringify({
    version: 1,
    entries: [
      { id: 'club-1', alias: 'Skyline', role: 'member' },
      { id: 'club-2', alias: 'Unsupported role', role: 'admin' }
    ]
  });
  browserWindow.localStorage.setItem(rosterKey, invalidRaw);
  await reloadAppWithCurrentStorage();

  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  browserWindow.document.querySelector('#admin-tabs [data-admin-target="members"]').click();

  const form = browserWindow.document.getElementById('public-roster-form');
  assert.match(browserWindow.document.getElementById('public-roster-meta').textContent, /left unchanged/i);
  assert.equal(form.querySelector('input').disabled, true);
  assert.equal(form.querySelector('select').disabled, true);
  assert.equal(form.querySelector('button[type="submit"]').disabled, true);
  assert.equal(browserWindow.localStorage.getItem(rosterKey), invalidRaw);
});

test('resetting simulation data restores fictional defaults, preserves scenario progress, and explains the reset scope', () => {
  browserWindow.localStorage.setItem(LOOK_KEY, '{"keep":"look"}');
  const scenarioSave = saveStudentScenarioProgress(browserWindow.localStorage, 'test-student', 'small-test', true);
  assert.equal(scenarioSave.ok, true);
  const savedScenarioBeforeReset = browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY);

  const resetButton = browserWindow.document.getElementById('reset-demo-button');
  assert.match(resetButton.getAttribute('aria-label'), /simulation data/i);
  assert.match(resetButton.textContent, /Reset simulation data/i);
  let confirmation = '';
  browserWindow.confirm = (message) => { confirmation = message; return true; };
  resetButton.click();
  assert.match(confirmation, /simulation data/i);
  assert.match(confirmation, /scenario plans.*(?:kept|preserved)/i);
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,500.00');
  assert.equal(storedDemo().members.find((member) => member.id === 'sample-jordan').role, 'member');
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), '{"keep":"look"}');
  assert.equal(browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY), savedScenarioBeforeReset);
  assert.match(browserWindow.document.getElementById('portal-status').textContent, /simulation data/i);
  assert.match(browserWindow.document.getElementById('portal-status').textContent, /scenario plans.*(?:kept|preserved)/i);
  assert.equal(networkCalls, 0);
  browserWindow.localStorage.removeItem(SHARED_SCENARIO_STORAGE_KEY);
});

test('a business plan submission saves an unlaunched draft without charging or creating a business', async () => {
  const before = storedDemo();
  const legacy = before.members.find((member) => member.id === 'test-student');
  delete legacy.business;
  legacy.wallet_cents = 74999;
  legacy.proposals = [{
    id: 'saved-local-idea', business_name: 'Saved local idea', category: 'service',
    problem_statement: 'A useful neighborhood service for students.',
    offering: 'A small made-up service offered after school.',
    operating_plan: 'Ask classmates what they need and test a simple first version.',
    status: 'local_demo', created_at: '2026-11-01T00:00:00.000Z'
  }];
  const oldProposals = structuredClone(legacy.proposals);
  const oldEconomy = structuredClone(legacy.economy);
  const oldActivity = structuredClone(legacy.activity);
  updateStoredDemo((demo) => Object.assign(demo.members.find((member) => member.id === 'test-student'), legacy));

  submit('business-setup-form');
  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 74999, 'saving a draft never debits the wallet');
  assert.equal(saved.business, null, 'a plan submission does not create an operating business');
  assert.equal(saved.businessDraftPlan.startupCostCents, 60000);
  assert.equal(saved.businessDraftPlan.permitFeeCents, 15000);
  assert.equal(saved.businessDraftPlan.name, 'Bronx Coffee Cart');
  assert.deepEqual(saved.proposals, oldProposals);
  assert.equal(saved.economy.currentMonthId, oldEconomy.currentMonthId);
  assert.deepEqual(saved.economy.history, oldEconomy.history);
  assert.deepEqual(
    saved.activity.filter((entry) => entry.kind === 'business-startup'),
    [],
    'a draft records no startup activity'
  );
  assert.match(browserWindow.document.getElementById('business-message').textContent, /draft/i);
  assert.match(browserWindow.document.getElementById('business-message').textContent, /no setup or permit costs were charged/i);
  assert.equal(browserWindow.document.getElementById('business-submit').textContent, 'Save draft plan');

  browserWindow.document.getElementById('business-name').value = 'Sunset Bake Sale';
  submit('business-setup-form');
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 74999);
  assert.equal(saved.business, null);
  assert.equal(saved.businessDraftPlan.name, 'Sunset Bake Sale');

  await reloadAppWithCurrentStorage();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 74999, 'the draft survives reload with no charge');
  assert.equal(saved.business, null);
  assert.equal(saved.businessDraftPlan.name, 'Sunset Bake Sale');
  assert.equal(browserWindow.document.getElementById('business-name').value, 'Sunset Bake Sale');
  assert.equal(browserWindow.document.getElementById('business-submit').textContent, 'Save draft plan');
  assert.deepEqual(saved.proposals, oldProposals);
  assert.equal(networkCalls, 0);
});

test('monthly business P&L settles exactly once with household cash flow and persists across reloads', async () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.savings_cents = 150000;
    student.business = {
      version: 1, id: 'business-seeded', name: 'Bronx Coffee Cart',
      startupCostCents: 60000, permitFeeCents: 15000, monthlyRentCents: 30000,
      supplyCostPerSaleCents: 120, sellingPriceCents: 400, expectedSalesPerMonth: 330,
      staffCount: 1, monthlyPayPerStaffCents: 25000,
      cashCents: 0, createdMonthId: '2026-11', lastSettledMonthId: '2026-11', settlements: []
    };
  });
  assert.equal(browserWindow.document.getElementById('business-revenue').textContent, '◈1,320.00');
  assert.equal(browserWindow.document.getElementById('business-supplies').textContent, '−◈396.00');
  assert.equal(browserWindow.document.getElementById('business-rent').textContent, '−◈300.00');
  assert.equal(browserWindow.document.getElementById('business-staff-cost').textContent, '−◈250.00');
  assert.equal(browserWindow.document.getElementById('business-net-profit').textContent, '+◈374.00');

  browserWindow.document.getElementById('economy-advance-button').click();
  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 191500, 'household cash flow posts while business profit stays in business cash');
  assert.equal(saved.savings_cents, 150250, 'the existing savings interest loop still settles');
  assert.equal(saved.economy.currentMonthId, '2026-12');
  assert.equal(saved.economy.history[0].closingWalletCents, 191500);
  assert.equal(saved.business.cashCents, 37400);
  assert.equal(saved.business.settlements.length, 1);
  assert.deepEqual(Object.fromEntries(['monthId', 'revenueCents', 'suppliesCents', 'rentCents', 'staffCostCents', 'operatingCostsCents', 'netProfitCents', 'ownerContributionCents', 'closingCashCents'].map((key) => [key, saved.business.settlements[0][key]])), {
    monthId: '2026-12', revenueCents: 132000, suppliesCents: 39600, rentCents: 30000,
    staffCostCents: 25000, operatingCostsCents: 94600, netProfitCents: 37400,
    ownerContributionCents: 0, closingCashCents: 37400
  });
  assert.equal(saved.activity.filter((entry) => entry.kind === 'business-settlement').length, 1);
  await reloadAppWithCurrentStorage();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.business.cashCents, 37400);
  assert.equal(saved.business.settlements.length, 1);

  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.economy.currentMonthId = '2026-11';
    student.economy.lastSettledMonthId = '2026-11';
    student.economy.history = [];
  });
  const beforeReplay = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.getElementById('economy-advance-button').click();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, beforeReplay.wallet_cents);
  assert.equal(saved.savings_cents, beforeReplay.savings_cents);
  assert.equal(saved.economy.currentMonthId, '2026-11');
  assert.equal(saved.economy.history.length, 0);
  assert.equal(saved.business.cashCents, 37400);
  assert.equal(saved.business.settlements.length, 1);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'business-settlement').length, 1);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /already has a business settlement/i);
  assert.equal(networkCalls, 0);
});

test('an unaffordable business loss blocks the month and awards no career progress', () => {
  const marketBeforeFailedPost = JSON.stringify(storedDemo().market);
  updateStoredDemo((demo) => {
    demo.members.find((member) => member.id === 'test-student').business = {
      version: 1, id: 'business-seeded', name: 'Bronx Coffee Cart',
      startupCostCents: 60000, permitFeeCents: 15000, monthlyRentCents: 30000,
      supplyCostPerSaleCents: 120, sellingPriceCents: 400, expectedSalesPerMonth: 330,
      staffCount: 1, monthlyPayPerStaffCents: 25000,
      cashCents: 0, createdMonthId: '2026-11', lastSettledMonthId: '2026-11', settlements: []
    };
  });
  const walletAfterLaunch = storedDemo().members.find((member) => member.id === 'test-student').wallet_cents;
  browserWindow.document.getElementById('business-monthly-rent').value = '2000.00';
  browserWindow.document.getElementById('business-monthly-sales').value = '0';
  browserWindow.document.getElementById('business-supply-cost').value = '0.00';
  browserWindow.document.getElementById('business-staff-count').value = '0';
  submit('business-setup-form');
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').business.monthlyRentCents, 200000);
  browserWindow.document.querySelector('[data-career-course="business-foundations"]').click();
  browserWindow.document.getElementById('economy-advance-button').click();
  const saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, walletAfterLaunch);
  assert.equal(saved.savings_cents, 0);
  assert.equal(saved.economy.currentMonthId, '2026-11');
  assert.equal(JSON.stringify(storedDemo().market), marketBeforeFailedPost, 'a failed month post leaves the fictional market unchanged');
  assert.equal(saved.economy.history.length, 0);
  assert.equal(saved.business.cashCents, 0);
  assert.equal(saved.business.settlements.length, 0);
  assert.equal(saved.economy.career.activeCourseId, 'business-foundations');
  assert.equal(saved.economy.career.activeMonths, 0);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'paycheck').length, 0);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'business-settlement').length, 0);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /shortfall/i);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /No paycheck, bills, savings interest, or business entries were posted/i);
  assert.equal(networkCalls, 0);
});


test('legacy renter saves without a property retain wallet, savings, and prior household history', () => {
  const legacyEntry = {
    monthId: '2026-10', boroughId: 'bronx', jobId: 'cafe-assistant', apartmentId: 'shared-room',
    grossPayCents: 160000, taxWithheldCents: 16000, netPayCents: 144000, rentCents: 60000,
    transitCents: 10000, foodCents: 25000, utilitiesCents: 7500, totalBillsCents: 102500,
    netCashFlowCents: 41500, openingWalletCents: 108500, closingWalletCents: 150000,
    processedAt: '2026-11-01T00:00:00.000Z'
  };
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.wallet_cents = 150000;
    student.savings_cents = 25000;
    student.economy = {
      currentMonthId: '2026-11', boroughId: 'bronx', jobId: 'cafe-assistant', apartmentId: 'shared-room',
      setupStatus: 'complete', lastSettledMonthId: '2026-10', history: [legacyEntry]
    };
  });
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').economy.property, undefined);
  assert.equal(browserWindow.document.getElementById('property-status').textContent, 'Renter · local');
  assert.equal(browserWindow.document.getElementById('economy-rent').textContent, '−◈600.00');
  browserWindow.document.getElementById('economy-advance-button').click();
  const saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 191500);
  assert.equal(saved.savings_cents, 25042);
  assert.equal(saved.economy.property, null);
  assert.equal(saved.economy.history.length, 2);
  assert.equal(saved.economy.history[1].monthId, '2026-10');
  assert.equal(saved.economy.history[1].closingWalletCents, 150000);
  assert.equal(saved.economy.history[0].rentCents, 60000);
  assert.deepEqual([
    saved.economy.history[0].openingSavingsCents,
    saved.economy.history[0].interestCreditCents,
    saved.economy.history[0].closingSavingsCents
  ], [25000, 42, 25042]);
  assert.equal(networkCalls, 0);
});

test('property purchase is blocked until the local wallet covers down payment and any projected one-month owner cash-flow shortfall', () => {
  const before = storedDemo().members.find((member) => member.id === 'test-student');
  const button = browserWindow.document.getElementById('property-buy-button');
  assert.equal(button.disabled, true);
  const cashNote = browserWindow.document.getElementById('property-cash-note').textContent;
  assert.match(cashNote, /Not affordable yet/i);
  assert.match(cashNote, /no additional reserve, because projected owner-month cash flow is positive/i);
  button.disabled = false;
  button.click();
  const saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, before.wallet_cents);
  assert.equal(saved.savings_cents, before.savings_cents);
  assert.equal(saved.economy.property, null);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'property-purchase').length, 0);
  assert.match(browserWindow.document.getElementById('property-message').textContent, /not enough local wallet funds/i);
  assert.equal(networkCalls, 0);
});

test('a projected owner-month deficit adds one month of shortfall to the wallet-only purchase requirement', () => {
  const renterPolicy = calculateMonthlyPolicy('manhattan', 'library-aide', 'studio-apartment');
  const preview = createPropertyProfile({
    id: 'property-purchase-test', monthId: '2026-11', boroughId: 'manhattan',
    apartmentId: 'studio-apartment', monthlyRentCents: renterPolicy.rentCents
  });
  const ownerPolicy = calculateMonthlyPolicy('manhattan', 'library-aide', 'studio-apartment', preview);
  const reserveCents = Math.max(0, -ownerPolicy.netCashFlowCents);
  assert.ok(reserveCents > 0, 'fixture should have a projected owner-month deficit');

  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.wallet_cents = preview.downPaymentCents + reserveCents - 1;
    student.savings_cents = preview.downPaymentCents + reserveCents;
    student.economy = {
      ...student.economy, boroughId: 'manhattan', jobId: 'library-aide',
      apartmentId: 'studio-apartment', setupStatus: 'complete'
    };
  });

  const button = browserWindow.document.getElementById('property-buy-button');
  let cashNote = browserWindow.document.getElementById('property-cash-note').textContent;
  assert.equal(button.disabled, true);
  assert.match(cashNote, /one-month cash reserve of ◈[\d,]+\.\d{2} for the projected owner-month shortfall/i);
  assert.match(cashNote, /Short by ◈0\.01/i);
  assert.match(cashNote, /Savings and business cash are excluded/i);

  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').wallet_cents += 1; });
  assert.equal(button.disabled, false);
  cashNote = browserWindow.document.getElementById('property-cash-note').textContent;
  assert.match(cashNote, /Affordable from the local wallet/i);
  assert.match(cashNote, /one-month cash reserve of ◈[\d,]+\.\d{2} for the projected owner-month shortfall/i);
  assert.equal(networkCalls, 0);
});

test('affordable fictional purchase posts down payment once, then owner costs and equity survive reload without network access', async () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.wallet_cents = 610000;
    student.savings_cents = 12345;
  });
  const before = storedDemo().members.find((member) => member.id === 'test-student');
  const buyButton = browserWindow.document.getElementById('property-buy-button');
  assert.equal(buyButton.disabled, false);
  buyButton.click();
  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 10000);
  assert.equal(saved.savings_cents, before.savings_cents);
  assert.equal(saved.economy.property.purchasePriceCents, 6000000);
  assert.equal(saved.economy.property.downPaymentCents, 600000);
  assert.equal(saved.economy.property.remainingLoanCents, 5400000);
  assert.equal(saved.economy.property.settlements.length, 0);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'property-purchase').length, 1);
  assert.equal(browserWindow.document.getElementById('economy-rent').textContent, '−◈378.76');
  assert.equal(browserWindow.document.getElementById('property-status').textContent, 'Owner · local');

  browserWindow.document.getElementById('economy-advance-button').click();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 73624);
  assert.equal(saved.savings_cents, 12366);
  assert.equal(saved.economy.currentMonthId, '2026-12');
  assert.equal(saved.economy.history.length, 1);
  assert.deepEqual(Object.fromEntries([
    'rentCents', 'housingCostCents', 'mortgagePaymentCents', 'propertyInterestCents',
    'propertyPrincipalPaidCents', 'propertyTaxCents', 'maintenanceCents', 'openingLoanCents', 'closingLoanCents'
  ].map((field) => [field, saved.economy.history[0][field]])), {
    rentCents: 0, housingCostCents: 37876, mortgagePaymentCents: 32376, propertyInterestCents: 27000,
    propertyPrincipalPaidCents: 5376, propertyTaxCents: 3000, maintenanceCents: 2500,
    openingLoanCents: 5400000, closingLoanCents: 5394624
  });
  assert.equal(saved.economy.property.remainingLoanCents, 5394624);
  assert.equal(saved.economy.property.settlements.length, 1);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'property-payment').length, 1);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'rent').length, 0);

  await reloadAppWithCurrentStorage();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.economy.property.remainingLoanCents, 5394624);
  assert.equal(saved.economy.history.length, 1);
  assert.equal(browserWindow.document.getElementById('economy-current-month').textContent, 'December 2026');
  assert.equal(networkCalls, 0);

  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').economy.currentMonthId = '2026-11'; });
  browserWindow.document.getElementById('economy-advance-button').click();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 73624);
  assert.equal(saved.savings_cents, 12366);
  assert.equal(saved.economy.history.length, 1);
  assert.equal(saved.economy.property.settlements.length, 1);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'property-payment').length, 1);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /already posted locally/i);
  assert.equal(networkCalls, 0);
});

test('an owner month that would make the wallet negative posts no household, property, savings, or activity entries', () => {
  updateStoredDemo((demo) => {
    const student = demo.members.find((member) => member.id === 'test-student');
    student.wallet_cents = 3000000;
    student.savings_cents = 77;
  });
  browserWindow.document.getElementById('economy-setup-borough').value = 'manhattan';
  browserWindow.document.getElementById('economy-setup-apartment').value = 'studio-apartment';
  submit('economy-setup-form');
  browserWindow.document.getElementById('property-buy-button').click();
  let saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.ok(saved.economy.property, 'the down payment is affordable from the wallet');
  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').wallet_cents = 1; });
  browserWindow.document.getElementById('economy-advance-button').click();
  saved = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(saved.wallet_cents, 1);
  assert.equal(saved.savings_cents, 77);
  assert.equal(saved.economy.currentMonthId, '2026-11');
  assert.equal(saved.economy.history.length, 0);
  assert.equal(saved.economy.property.lastSettledMonthId, '2026-11');
  assert.equal(saved.economy.property.settlements.length, 0);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'property-payment').length, 0);
  assert.equal(saved.activity.filter((entry) => entry.kind === 'paycheck').length, 0);
  assert.match(browserWindow.document.getElementById('economy-message').textContent, /wallet short by/i);
  assert.equal(networkCalls, 0);
});

test('simulated sale returns flat-value equity to the wallet and retains the posted owner history', () => {
  updateStoredDemo((demo) => { demo.members.find((member) => member.id === 'test-student').wallet_cents = 610000; });
  browserWindow.document.getElementById('property-buy-button').click();
  browserWindow.document.getElementById('economy-advance-button').click();
  const beforeSale = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(beforeSale.wallet_cents, 73624);
  assert.equal(beforeSale.economy.history.length, 1);
  browserWindow.document.getElementById('property-sell-button').click();
  const sold = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(sold.wallet_cents, 679000);
  assert.equal(sold.economy.property, null);
  assert.equal(sold.economy.history.length, 1);
  assert.equal(sold.economy.history[0].propertyPrincipalPaidCents, 5376);
  assert.equal(sold.activity.filter((entry) => entry.kind === 'property-sale').length, 1);
  assert.equal(sold.activity.find((entry) => entry.kind === 'property-sale').amount_cents, 605376);
  assert.equal(browserWindow.document.getElementById('economy-rent').textContent, '−◈600.00');
  assert.equal(networkCalls, 0);
});

test('locally created profiles hold independent simulation data across switching and reloads', async () => {
  await reloadAppWithCurrentStorage();
  const select = browserWindow.document.getElementById('demo-persona-select');

  browserWindow.document.getElementById('new-profile-button').click();
  const profileA = select.value;
  assert.match(profileA, /^practice-/, 'creating a profile selects a locally created practice profile');
  const memberACreated = storedDemo().members.find((member) => member.id === profileA);
  const savedA = memberACreated.lifeBackground;
  const startingWalletA = memberACreated.wallet_cents;
  assert.equal(startingWalletA, savedA.startingWalletCents, 'the starting wallet comes from the fictional life background');

  browserWindow.document.getElementById('move-direction').value = 'wallet_to_savings';
  browserWindow.document.getElementById('move-amount').value = '500.00';
  submit('move-form');
  let memberA = storedDemo().members.find((member) => member.id === profileA);
  assert.equal(memberA.wallet_cents, startingWalletA - 50000);
  assert.equal(memberA.savings_cents, savedA.startingSavingsCents + 50000);

  browserWindow.document.getElementById('new-profile-button').click();
  const profileB = select.value;
  assert.match(profileB, /^practice-/);
  assert.notEqual(profileB, profileA);
  const memberB = storedDemo().members.find((candidate) => candidate.id === profileB);
  const startingWalletB = memberB.wallet_cents;
  assert.equal(startingWalletB, memberB.lifeBackground.startingWalletCents, 'profile B starts with its own fictional background wallet');
  assert.equal(memberB.savings_cents, memberB.lifeBackground.startingSavingsCents);

  select.value = profileA;
  select.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  memberA = storedDemo().members.find((member) => member.id === profileA);
  assert.equal(memberA.wallet_cents, startingWalletA - 50000, 'switching back to the first profile restores its wallet');
  assert.equal(memberA.savings_cents, savedA.startingSavingsCents + 50000, 'switching back to the first profile restores its savings');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, formatOrbsForTest(startingWalletA - 50000));

  await reloadAppWithCurrentStorage();
  const reloadedSelect = browserWindow.document.getElementById('demo-persona-select');
  for (const [profileId, wallet, savings] of [[profileA, startingWalletA - 50000, savedA.startingSavingsCents + 50000], [profileB, startingWalletB, memberB.lifeBackground.startingSavingsCents]]) {
    reloadedSelect.value = profileId;
    reloadedSelect.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
    const member = storedDemo().members.find((candidate) => candidate.id === profileId);
    assert.equal(member.wallet_cents, wallet, `${profileId} keeps its wallet after reload`);
    assert.equal(member.savings_cents, savings, `${profileId} keeps its savings after reload`);
    assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, formatOrbsForTest(wallet));
  }
  assert.equal(networkCalls, 0);
});

test('scenario progress and onboarding setup key to the canonical local profile ID', async () => {
  await reloadAppWithCurrentStorage();
  const select = browserWindow.document.getElementById('demo-persona-select');
  browserWindow.document.getElementById('new-profile-button').click();
  const practiceId = select.value;

  const scenarioSave = saveStudentScenarioProgress(
    browserWindow.localStorage,
    practiceId,
    SHARED_SCENARIO.choices[0].id,
    true
  );
  assert.equal(scenarioSave.ok, true, 'a locally created profile can save scenario progress under its own ID');
  const reloaded = loadStudentScenarioProgress(browserWindow.localStorage, practiceId, SHARED_SCENARIO.id);
  assert.ok(reloaded, 'saved progress reloads for the created profile');
  assert.equal(reloaded.choiceId, SHARED_SCENARIO.choices[0].id);
  assert.equal(loadStudentScenarioProgress(browserWindow.localStorage, 'test-student', SHARED_SCENARIO.id), null,
    'fixture profiles do not inherit the created profile’s scenario progress');

  const aliasEvent = new browserWindow.CustomEvent('mh-orbs:local-profile-alias', {
    detail: { memberId: practiceId, alias: 'Nova' }
  });
  browserWindow.dispatchEvent(aliasEvent);
  assert.equal(storedDemo().members.find((member) => member.id === practiceId).display_name, 'Nova');
  assert.match([...browserWindow.document.querySelectorAll('#demo-persona-select option')]
    .find((option) => option.value === practiceId).textContent, /Nova/);

  browserWindow.dispatchEvent(new browserWindow.CustomEvent('mh-orbs:local-profile-alias', {
    detail: { memberId: 'test-student', alias: 'Sage' }
  }));
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').display_name, 'Sage',
    'the seeded persona maps its onboarding alias to the selected simulation member');

  // The setup component files the seeded persona’s record under the canonical
  // practice-<memberId> onboarding ID, exactly as it does for created profiles.
  saveOnboardingState({
    profiles: [createPracticeProfile({ id: 'practice-test-student', alias: 'Sage', goals: ['positive-cash-flow'], completed: true })],
    lastProfileId: 'practice-test-student'
  }, browserWindow.localStorage);
  const seededRecord = JSON.parse(browserWindow.localStorage.getItem(ONBOARDING_STORAGE_KEY));
  assert.deepEqual(seededRecord.profiles.map((profile) => profile.id), ['practice-test-student'],
    'the seeded persona’s setup saves under its canonical practice- onboarding ID');
  assert.equal(networkCalls, 0);
});

test('first-run onboarding saves alias and preferences to the active simulation profile without cross-applying them', async () => {
  await reloadAppWithCurrentStorage();
  const select = browserWindow.document.getElementById('demo-persona-select');
  assert.equal(select.value, 'test-student');
  assert.ok(browserWindow.document.querySelector('.onboarding-welcome .onboarding-form'),
    'first-run setup renders for the seeded student persona');

  // The setup component saves under the canonical practice-<memberId> record
  // and asks the app to apply the alias to the selected simulation member.
  const canonicalId = (memberId) => (memberId.startsWith('practice-') ? memberId : `practice-${memberId}`);
  const applySetup = (memberId, alias, goals = [], interests = []) => {
    const { state } = loadOnboardingState(browserWindow.localStorage);
    const profiles = state.profiles.filter((profile) => profile.id !== canonicalId(memberId));
    profiles.push(createPracticeProfile({ id: canonicalId(memberId), alias, goals, interests, completed: true }));
    saveOnboardingState({ profiles, lastProfileId: canonicalId(memberId) }, browserWindow.localStorage);
    browserWindow.dispatchEvent(new browserWindow.CustomEvent('mh-orbs:local-profile-alias', {
      detail: { memberId, alias }
    }));
  };

  applySetup('test-student', 'Rae', ['positive-cash-flow', 'one-month-reserve', 'stress-test']);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').display_name, 'Rae');

  await reloadAppWithCurrentStorage();
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').display_name, 'Rae',
    'the seeded persona keeps its onboarding alias after reload');
  const raeRecord = loadOnboardingState(browserWindow.localStorage).state.profiles.find((profile) => profile.id === 'practice-test-student');
  assert.equal(raeRecord?.alias, 'Rae', 'the seeded persona’s setup survives reload under its canonical ID');
  assert.deepEqual(raeRecord?.goals, ['positive-cash-flow', 'one-month-reserve', 'stress-test'],
    'all three approved finance goals persist with the profile');

  browserWindow.document.getElementById('new-profile-button').click();
  const profileB = browserWindow.document.getElementById('demo-persona-select').value;
  assert.match(profileB, /^practice-/);
  applySetup(profileB, 'Kai', ['stress-test'], ['investing']);
  assert.equal(storedDemo().members.find((member) => member.id === profileB).display_name, 'Kai');
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').display_name, 'Rae',
    'completing setup on a new profile does not rename the seeded persona');

  const selectAfterSwitch = browserWindow.document.getElementById('demo-persona-select');
  selectAfterSwitch.value = 'test-student';
  selectAfterSwitch.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').display_name, 'Rae',
    'switching profiles restores the seeded persona’s own alias');
  const kaiRecord = loadOnboardingState(browserWindow.localStorage).state.profiles.find((profile) => profile.id === profileB);
  assert.deepEqual(kaiRecord?.goals, ['stress-test'], 'a partial goal selection persists for its own profile');
  assert.deepEqual(kaiRecord?.interests, ['investing'], 'learning interests persist separately from goals');
  assert.deepEqual(loadOnboardingState(browserWindow.localStorage).state.profiles.find((profile) => profile.id === 'practice-test-student').goals,
    ['positive-cash-flow', 'one-month-reserve', 'stress-test'],
    'switching profiles does not cross-apply goal selections');
  assert.equal(networkCalls, 0);
});

test('the app announces member switches so onboarding follows the canonical profile', async () => {
  await reloadAppWithCurrentStorage();
  const seen = [];
  browserWindow.addEventListener('mh-orbs:member-changed', (event) => seen.push(event.detail?.memberId));

  // Creating a profile switches the active member programmatically (no
  // select change event), so the app itself must announce the switch.
  browserWindow.document.getElementById('new-profile-button').click();
  const practiceId = browserWindow.document.getElementById('demo-persona-select').value;
  assert.ok(practiceId.startsWith('practice-'));
  assert.ok(seen.includes(practiceId), 'a member-changed event names the created profile');

  // Switching personas announces the switched member too.
  const select = browserWindow.document.getElementById('demo-persona-select');
  select.value = 'sample-jordan';
  select.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.ok(seen.includes('sample-jordan'));

  // A re-render that keeps the same member does not spam the event.
  const countAfterSwitches = seen.length;
  updateStoredDemo((demo) => {
    demo.members.find((member) => member.id === 'test-student').wallet_cents = 150001;
  });
  assert.equal(seen.length, countAfterSwitches, 'a re-render without a member switch adds no event');
  assert.equal(networkCalls, 0);
});

test('the saved Look Studio appearance applies on load and stays device-wide across profiles', async () => {
  await reloadAppWithCurrentStorage();
  const preferences = loadPreferences(browserWindow.localStorage);
  preferences.global.mode = 'light';
  preferences.global.colors.primary = '#b9a8ec';
  assert.equal(savePreferences(preferences, browserWindow.localStorage).ok, true);

  await reloadAppWithCurrentStorage();
  const root = browserWindow.document.documentElement;
  assert.equal(root.dataset.lookMode, 'light', 'the saved look applies on load, not only inside Look Studio');
  assert.equal(root.dataset.lookResolvedMode, 'light');
  assert.equal(root.style.getPropertyValue('--look-color-primary'), '#b9a8ec');
  assert.equal(JSON.parse(browserWindow.localStorage.getItem(LOOK_KEY)).global.colors.primary, '#b9a8ec',
    'the applied values remain the valid Look Studio preferences');

  const select = browserWindow.document.getElementById('demo-persona-select');
  select.value = 'sample-jordan';
  select.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal(browserWindow.document.documentElement.dataset.lookMode, 'light',
    'switching profiles does not change the device-wide look');
  assert.equal(networkCalls, 0);
});

test('a visit without saved look preferences applies the Look Studio defaults', async () => {
  browserWindow.localStorage.removeItem(LOOK_KEY);
  await reloadAppWithCurrentStorage();
  const root = browserWindow.document.documentElement;
  assert.equal(root.dataset.lookMode, DEFAULT_PREFERENCES.global.mode);
  assert.equal(root.style.getPropertyValue('--look-color-primary'), DEFAULT_PREFERENCES.global.colors.primary);
  assert.equal(networkCalls, 0);
});

test('system appearance resolves through the OS scheme on load and syncs browser theme-color', async () => {
  const preferences = loadPreferences(browserWindow.localStorage);
  const originalGlobal = JSON.stringify(preferences.global);
  preferences.global.mode = 'system';
  assert.equal(savePreferences(preferences, browserWindow.localStorage).ok, true);

  systemSchemeDark = false;
  await reloadAppWithCurrentStorage();
  let root = browserWindow.document.documentElement;
  assert.equal(root.dataset.lookMode, 'system');
  assert.equal(root.dataset.lookResolvedMode, 'light', 'a light OS scheme resolves the day look on load');
  assert.equal(root.dataset.lookLight, 'day');
  assert.equal(
    browserWindow.document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    '#f2f2f7',
    'light-mode browser chrome matches the day top bar'
  );

  systemSchemeDark = true;
  await reloadAppWithCurrentStorage();
  root = browserWindow.document.documentElement;
  assert.equal(root.dataset.lookResolvedMode, 'dark', 'a dark OS scheme resolves the night look on load');
  assert.equal(root.dataset.lookLight, 'night');
  // Dark chrome follows the design canvas (#080d18), matching the static tags.
  assert.equal(browserWindow.document.querySelector('meta[name="theme-color"]')?.getAttribute('content'), '#080d18');

  // Restore the shared look storage so later tests keep their fixtures.
  const restored = loadPreferences(browserWindow.localStorage);
  restored.global = JSON.parse(originalGlobal);
  assert.equal(savePreferences(restored, browserWindow.localStorage).ok, true);
  systemSchemeDark = false;
  assert.equal(networkCalls, 0);
});

test('reset removes locally created profiles and their setup while keeping scenario progress and Look Studio', async () => {
  await reloadAppWithCurrentStorage();
  const select = browserWindow.document.getElementById('demo-persona-select');
  browserWindow.document.getElementById('new-profile-button').click();
  const practiceId = select.value;

  const onboardingSave = saveOnboardingState({
    profiles: [createPracticeProfile({ id: practiceId, alias: 'Nova', goals: ['one-month-reserve'], boroughs: ['brooklyn'], step: 5, completed: true })],
    lastProfileId: practiceId
  }, browserWindow.localStorage);
  assert.equal(onboardingSave.ok, true);

  const scenarioSave = saveStudentScenarioProgress(browserWindow.localStorage, 'test-student', SHARED_SCENARIO.choices[0].id, true);
  assert.equal(scenarioSave.ok, true);
  const scenarioBefore = browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY);
  browserWindow.localStorage.setItem(LOOK_KEY, '{"keep":"look"}');

  browserWindow.confirm = () => true;
  browserWindow.document.getElementById('reset-demo-button').click();

  const demo = storedDemo();
  assert.equal(demo.members.length, 5, 'only the five fictional fixtures remain after reset');
  assert.ok(!demo.members.some((member) => member.id.startsWith('practice-')), 'locally created profiles are cleared');
  assert.equal(browserWindow.localStorage.getItem(ONBOARDING_STORAGE_KEY), null, 'local profile setup is cleared');
  assert.equal(browserWindow.localStorage.getItem(ONBOARDING_LAST_PROFILE_KEY), null, 'the last-profile pointer is cleared');
  assert.equal(browserWindow.localStorage.getItem(SHARED_SCENARIO_STORAGE_KEY), scenarioBefore, 'scenario progress is kept');
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), '{"keep":"look"}', 'Look Studio settings are kept');
  assert.equal(browserWindow.document.getElementById('demo-persona-select').value, 'test-student');
  assert.equal(networkCalls, 0);
  browserWindow.localStorage.removeItem(SHARED_SCENARIO_STORAGE_KEY);
});

test('unreadable saved simulation data is reported and left unmodified', async () => {
  await reloadAppWithCurrentStorage();
  const corrupt = '{"version":1,"members":[not-valid-json';
  browserWindow.localStorage.setItem(DEMO_KEY, corrupt);
  await reloadAppWithCurrentStorage();

  assert.equal(browserWindow.localStorage.getItem(DEMO_KEY), corrupt, 'the unreadable saved data is not overwritten');
  const notice = browserWindow.document.getElementById('demo-storage-status');
  assert.ok(notice, 'a storage notice exists');
  assert.equal(notice.hidden, false, 'the unreadable data is reported to the student');
  assert.match(notice.textContent, /could not be read/i);
  assert.equal(browserWindow.document.getElementById('demo-persona-select').value, 'test-student',
    'the visit still starts on the fictional defaults');

  browserWindow.confirm = () => true;
  browserWindow.document.getElementById('reset-demo-button').click();
  assert.notEqual(browserWindow.localStorage.getItem(DEMO_KEY), corrupt, 'a confirmed reset clears the unreadable data and saves fresh defaults');
  assert.equal(networkCalls, 0);
  browserWindow.document.getElementById('reset-demo-button').click();
});

test('a partial reset ends protected mode when the simulation key clears', async () => {
  // Protected mode from load: the saved simulation data is unreadable.
  browserWindow.localStorage.setItem(DEMO_KEY, '{not-json');
  browserWindow.localStorage.setItem('mh-orbs-public-roster:v1', JSON.stringify({ version: 1, entries: [{ alias: 'Keeper', role: 'member' }] }));
  await reloadAppWithCurrentStorage();
  assert.match(
    browserWindow.document.getElementById('demo-storage-status').textContent,
    /could not be read or cleared/,
    'the visit starts in protected mode for unreadable saved data'
  );

  const rosterBefore = browserWindow.localStorage.getItem('mh-orbs-public-roster:v1');
  const storageDescriptor = Object.getOwnPropertyDescriptor(browserWindow, 'localStorage');
  const backend = browserWindow.localStorage;
  Object.defineProperty(browserWindow, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => backend.getItem(key),
      setItem: (key, value) => backend.setItem(key, value),
      removeItem: (key) => {
        if (key === 'mh-orbs-public-roster:v1') throw new Error('Storage refused the removal');
        return backend.removeItem(key);
      },
      key: (index) => backend.key(index),
      get length() { return backend.length; },
      clear: () => backend.clear()
    }
  });
  try {
    browserWindow.confirm = () => true;
    browserWindow.document.getElementById('reset-demo-button').click();
    const status = browserWindow.document.getElementById('portal-status').textContent;
    assert.match(status, /reset is incomplete/i);
    assert.match(status, /fresh fictional defaults/i);

    // The simulation key cleared, so the saved data cannot have been "left
    // unchanged": the stale protected-mode banner must be gone.
    const banner = browserWindow.document.getElementById('demo-storage-status');
    assert.equal(banner.hidden, true, 'the protected-mode banner clears once the simulation key is removed');
    assert.equal(banner.textContent, '');

    // Saving resumed: the cleared simulation key holds fresh defaults again.
    const refreshed = JSON.parse(backend.getItem(DEMO_KEY));
    assert.equal(refreshed.members.find((member) => member.id === 'test-student').wallet_cents, 150000,
      'the fresh fictional defaults save normally after the unreadable record was removed');

    // The store that refused keeps its bytes.
    assert.equal(backend.getItem('mh-orbs-public-roster:v1'), rosterBefore,
      'the roster store that refused keeps its previous content');
  } finally {
    Object.defineProperty(browserWindow, 'localStorage', storageDescriptor);
    await reloadAppWithCurrentStorage();
  }
});

test('a locally created profile keeps a stable fictional life background across reloads', async () => {
  await reloadAppWithCurrentStorage();
  const select = browserWindow.document.getElementById('demo-persona-select');
  browserWindow.document.getElementById('new-profile-button').click();
  const practiceId = select.value;
  const saved = storedDemo().members.find((member) => member.id === practiceId).lifeBackground;
  assert.ok(saved, 'a created profile has a fictional life background');
  assert.ok([19, 20].includes(saved.age));
  assert.ok(['born-in-nyc', 'moved-to-nyc'].includes(saved.originId));

  // The Profile page describes the background as clearly fictional.
  browserWindow.document.getElementById('profile-nav-tab')?.click();
  const description = browserWindow.document.getElementById('life-background-value').textContent;
  assert.match(description, /^Fictional (19|20)-year-old ·/);
  assert.match(description, /luck/i);
  assert.equal(browserWindow.document.getElementById('life-background-fact').hidden, false);

  await reloadAppWithCurrentStorage();
  const reloaded = storedDemo().members.find((member) => member.id === practiceId).lifeBackground;
  assert.deepEqual(reloaded, saved, 'the same seed reproduces the same life after reload');
  browserWindow.document.getElementById('profile-nav-tab')?.click();
  assert.equal(browserWindow.document.getElementById('life-background-value').textContent, description);

  // Fixture development profiles have no created life background.
  browserWindow.document.getElementById('demo-persona-select').value = 'test-student';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('profile-nav-tab')?.click();
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').lifeBackground, null);
  assert.equal(browserWindow.document.getElementById('life-background-fact').hidden, true, 'fixtures show no created life background');
  assert.equal(networkCalls, 0);
});

test('a fictional life event settles once for its profile with a visible wallet consequence', async () => {
  await reloadAppWithCurrentStorage();
  const form = browserWindow.document.getElementById('life-event-form');
  const pendingId = form.dataset.lifeEventId;
  assert.ok(pendingId, 'a pending fictional event is offered for the active profile');
  const pending = LIFE_EVENT_BY_ID(pendingId);
  assert.ok(pending, 'the pending event comes from the fictional catalog');
  const walletBefore = storedDemo().members.find((member) => member.id === 'test-student').wallet_cents;

  const chosen = pending.choices[0];
  browserWindow.document.querySelector(`#life-event-choices input[value="${chosen.id}"]`).checked = true;
  submit('life-event-form');

  const member = storedDemo().members.find((candidate) => candidate.id === 'test-student');
  assert.equal(member.wallet_cents, walletBefore + chosen.walletDeltaCents, 'resolving the event applies its fictional consequence once');
  assert.ok(member.lifeEvents.resolved.includes(pendingId), 'the resolved event is recorded for this profile');
  assert.ok(member.activity.some((entry) => entry.kind === 'life-event' && entry.amount_cents === chosen.walletDeltaCents), 'the outcome is visible in activity');
  assert.match(browserWindow.document.getElementById('life-event-message').textContent, /wallet changed by/);
  assert.equal(browserWindow.document.getElementById('life-event-form').dataset.lifeEventId, '', 'no second event is offered in the same month');
  assert.equal(browserWindow.document.getElementById('life-event-submit').hidden, true);

  await reloadAppWithCurrentStorage();
  const reloadedMember = storedDemo().members.find((candidate) => candidate.id === 'test-student');
  assert.equal(reloadedMember.wallet_cents, walletBefore + chosen.walletDeltaCents, 'the consequence survives reload');
  assert.equal(browserWindow.document.getElementById('life-event-form').dataset.lifeEventId, '', 'the same event does not reappear after reload');

  // A different profile still has its own pending event and no leakage.
  browserWindow.document.getElementById('demo-persona-select').value = 'sample-jordan';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  const jordanForm = browserWindow.document.getElementById('life-event-form');
  assert.ok(jordanForm.dataset.lifeEventId, 'another profile has its own pending event');
  const jordan = storedDemo().members.find((candidate) => candidate.id === 'sample-jordan');
  assert.ok(!jordan.lifeEvents.resolved.includes(pendingId), 'one profile’s resolution does not leak into another profile');
  assert.equal(networkCalls, 0);
});

test('life-event choices preview their signed Orb change and resulting wallet before submission', async () => {
  await reloadAppWithCurrentStorage();
  const form = browserWindow.document.getElementById('life-event-form');
  const pending = LIFE_EVENT_BY_ID(form.dataset.lifeEventId);
  assert.ok(pending, 'a pending fictional event is offered');
  const walletBefore = storedDemo().members.find((member) => member.id === 'test-student').wallet_cents;
  const preview = browserWindow.document.getElementById('life-event-preview');
  assert.ok(preview, 'the life-event card has a preview line');

  // Each choice row names its signed wallet change before submission.
  const inputs = [...browserWindow.document.querySelectorAll('#life-event-choices input[name="life-event-choice"]')];
  assert.equal(inputs.length, pending.choices.length);
  for (const [index, choice] of pending.choices.entries()) {
    const rowText = inputs[index].closest('label').textContent;
    const expected = choice.walletDeltaCents === 0 ? 'no wallet change' : formatSignedOrbsForTest(choice.walletDeltaCents);
    assert.ok(rowText.includes(expected), `choice ${choice.id} shows its signed wallet change (${expected})`);
  }

  // The preview projects the resulting wallet for the checked choice.
  assert.equal(preview.hidden, false);
  const firstResult = walletBefore + pending.choices[0].walletDeltaCents;
  assert.ok(preview.textContent.includes(formatWalletForTest(firstResult)), `the preview shows the resulting wallet ${formatWalletForTest(firstResult)}`);

  // Selecting a different choice re-projects without submitting.
  const second = pending.choices[1];
  checkLifeEventRadio(second.id);
  const secondResult = walletBefore + second.walletDeltaCents;
  assert.ok(preview.textContent.includes(formatWalletForTest(secondResult)), `the preview follows the new choice to ${formatWalletForTest(secondResult)}`);

  // A no-change choice previews the same wallet and settles with no wallet movement.
  const eventIds = ['weekend-market-rules', 'flyer-design-request', 'transit-pass-choice', 'cousin-moving-day', 'winter-coat-window'];
  let zeroChoice = null;
  for (const resolvedId of eventIds) {
    const demo = storedDemo();
    const student = demo.members.find((member) => member.id === 'test-student');
    student.lifeEvents.resolved = [resolvedId];
    student.lifeEvents.lastResolvedMonthId = null;
    browserWindow.localStorage.setItem(DEMO_KEY, JSON.stringify(demo));
    await reloadAppWithCurrentStorage();
    const zeroEvent = LIFE_EVENT_BY_ID(browserWindow.document.getElementById('life-event-form').dataset.lifeEventId);
    zeroChoice = zeroEvent?.choices.find((choice) => choice.walletDeltaCents === 0) ?? null;
    if (zeroChoice) break;
  }
  assert.ok(zeroChoice, 'a no-change choice can be offered for this profile');
  checkLifeEventRadio(zeroChoice.id);
  const zeroPreview = browserWindow.document.getElementById('life-event-preview');
  assert.ok(zeroPreview.textContent.includes('no change'), 'the preview names a no-change choice as such');
  assert.ok(zeroPreview.textContent.includes(formatWalletForTest(walletBefore)), 'the preview keeps the wallet unchanged for a no-change choice');
  submit('life-event-form');
  const settled = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(settled.wallet_cents, walletBefore, 'a no-change choice moves no Orbs');
  assert.ok(settled.activity.some((entry) => entry.kind === 'life-event' && entry.amount_cents === 0), 'the settled no-change outcome is recorded in activity');
  assert.equal(networkCalls, 0);
});

test('a low-wallet expense previews a negative wallet as a fictional liability and stays unclamped', async () => {
  updateStoredDemo((demo) => {
    demo.members.find((member) => member.id === 'test-student').wallet_cents = 1000;
  });
  await reloadAppWithCurrentStorage();
  const form = browserWindow.document.getElementById('life-event-form');
  const pending = LIFE_EVENT_BY_ID(form.dataset.lifeEventId);
  assert.ok(pending, 'a pending fictional event is offered');
  const expense = [...pending.choices].sort((a, b) => a.walletDeltaCents - b.walletDeltaCents)[0];
  assert.ok(expense.walletDeltaCents < 0, 'every fictional event offers at least one cost');
  const walletBefore = 1000;
  const resulting = walletBefore + expense.walletDeltaCents;
  assert.ok(resulting < 0, 'the scenario arranges a negative outcome');

  const preview = browserWindow.document.getElementById('life-event-preview');
  checkLifeEventRadio(expense.id);
  assert.equal(preview.hidden, false);
  assert.ok(preview.textContent.includes(formatWalletForTest(resulting)), `the preview shows the negative wallet ${formatWalletForTest(resulting)}`);
  assert.match(preview.textContent, /shortfall/i, 'the preview names the negative wallet a shortfall');
  assert.match(preview.textContent, /not a loan/i, 'the preview does not reframe the shortfall as a loan');

  submit('life-event-form');
  const member = storedDemo().members.find((candidate) => candidate.id === 'test-student');
  assert.equal(member.wallet_cents, resulting, 'the negative wallet is saved without clamping');
  assert.ok(member.activity.some((entry) => entry.kind === 'life-event' && entry.amount_cents === expense.walletDeltaCents), 'the expense is visible in activity');

  await reloadAppWithCurrentStorage();
  const reloaded = storedDemo().members.find((candidate) => candidate.id === 'test-student');
  assert.equal(reloaded.wallet_cents, resulting, 'the negative wallet survives reload');
  assert.ok(reloaded.activity.some((entry) => entry.kind === 'life-event' && entry.amount_cents === expense.walletDeltaCents), 'the expense survives reload in activity');
  assert.equal(networkCalls, 0);
});

test('the three learning goals track the active profile and react to the temporary stress sliders', async () => {
  await reloadAppWithCurrentStorage();
  const card = browserWindow.document.querySelector('.learning-goals-card');
  assert.ok(card, 'the learning goals card renders on the Overview page');

  const student = storedDemo().members.find((member) => member.id === 'test-student');
  const reserveRow = card.querySelector('[data-learning-goal="one-month-reserve"] .learning-goal-value');
  const unassignedSavings = Math.max(0, student.savings_cents);
  assert.match(reserveRow.textContent, new RegExp(`${formatOrbsForTest(Math.max(0, student.wallet_cents) + unassignedSavings).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} of`));

  // The stress sliders stay temporary: moving one changes goal 3's display but no balances.
  const walletBefore = student.wallet_cents;
  const incomeSlider = browserWindow.document.getElementById('budget-stress-income');
  incomeSlider.value = '100';
  incomeSlider.dispatchEvent(new browserWindow.Event('input', { bubbles: true }));
  assert.match(card.querySelector('[data-learning-goal="stress-test"] .learning-goal-value').textContent, /under the current shock: ◈[\d,.]+/);
  assert.equal(storedDemo().members.find((member) => member.id === 'test-student').wallet_cents, walletBefore, 'sliders change no balances');

  // Switching profiles re-measures the goals from the other profile's data.
  browserWindow.document.getElementById('demo-persona-select').value = 'sample-riley';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  const riley = storedDemo().members.find((member) => member.id === 'sample-riley');
  const rileyCard = browserWindow.document.querySelector('.learning-goals-card');
  assert.match(
    rileyCard.querySelector('[data-learning-goal="one-month-reserve"] .learning-goal-value').textContent,
    new RegExp(`${formatOrbsForTest(Math.max(0, riley.wallet_cents) + Math.max(0, riley.savings_cents)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} of`),
    'goal progress follows the active profile'
  );

  await reloadAppWithCurrentStorage();
  const reloadedCard = browserWindow.document.querySelector('.learning-goals-card');
  const reloadedStudent = storedDemo().members.find((member) => member.id === 'test-student');
  browserWindow.document.getElementById('demo-persona-select').value = 'test-student';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.match(
    browserWindow.document.querySelector('.learning-goals-card [data-learning-goal="one-month-reserve"] .learning-goal-value').textContent,
    new RegExp(`${formatOrbsForTest(Math.max(0, reloadedStudent.wallet_cents) + Math.max(0, reloadedStudent.savings_cents)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} of`),
    'goal progress survives reload from the profile’s saved data'
  );
  assert.equal(networkCalls, 0);
});

test('the fictional NYC market context keeps its layers separate on mobile', async () => {
  await reloadAppWithCurrentStorage();
  const card = browserWindow.document.querySelector('.city-market-card');
  assert.ok(card, 'the NYC market context card renders on the Overview page');
  assert.equal(card.getAttribute('aria-labelledby'), 'city-market-title');
  assert.ok(browserWindow.document.getElementById('city-market-title'));
  assert.match(card.textContent, /not real NYC prices|Fictional, invented indicators|fictional/i);

  const layers = [...card.querySelectorAll('[data-city-market-layer]')];
  assert.deepEqual(layers.map((layer) => layer.dataset.cityMarketLayer), ['personal', 'neighborhood', 'borough', 'city', 'market']);
  const personal = layers[0];
  const borough = layers[2];
  const student = storedDemo().members.find((member) => member.id === 'test-student');
  assert.ok(personal.querySelector('dd').textContent.length > 0, 'the personal layer shows the profile’s own bills');
  assert.ok(/fictional/i.test(borough.textContent), 'borough indicators are labeled fictional');
  assert.ok(!borough.textContent.includes(String(student.wallet_cents)), 'personal figures do not bleed into the borough layer');

  // The card stays present and labeled on the mobile viewport (the harness default).
  assert.equal(mobileViewport, true);
  assert.equal(card.hidden, false);
  for (const layer of layers) {
    assert.ok(layer.querySelector('dt').textContent.length > 0, 'each layer has a visible label');
    assert.ok(layer.querySelector('.economy-policy-note').textContent.length > 0, 'each layer carries its fictional-note');
  }
  assert.equal(networkCalls, 0);
});

test('the local marketplace sells fixture listings for wallet Orbs and keeps drafts untradable', async () => {
  await reloadAppWithCurrentStorage();
  const listingSelect = browserWindow.document.getElementById('marketplace-listing');
  const quantitySelect = browserWindow.document.getElementById('marketplace-quantity');
  const posterId = 'fixture-ami-poster';

  listingSelect.value = posterId;
  listingSelect.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.match(browserWindow.document.getElementById('marketplace-quote').textContent, /fictional/i);
  assert.equal([...quantitySelect.options].map((option) => option.value).join(','), '1,2', 'quantity options follow the shared fixture stock');

  const walletBefore = storedDemo().members.find((member) => member.id === 'test-student').wallet_cents;
  quantitySelect.value = '2';
  submit('marketplace-buy-form');
  const afterBuy = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(afterBuy.wallet_cents, walletBefore - 1600, 'the wallet pays exactly price × quantity');
  assert.equal(afterBuy.marketplace.purchases.length, 1);
  assert.equal(afterBuy.marketplace.purchases[0].totalCents, 1600);
  assert.ok(afterBuy.activity.some((entry) => entry.kind === 'marketplace-purchase' && entry.amount_cents === -1600));
  assert.equal(storedDemo().practiceMarket.sales[posterId].proceedsCents, 1600,
    'the fictional fixture seller’s ledger is credited the exact amount');
  assert.match(browserWindow.document.getElementById('marketplace-message').textContent, /no money, delivery, or contact was involved/i);
  assert.match(browserWindow.document.getElementById('marketplace-ledger').textContent, /credited \(fictional\)/);

  // The same submission repeated past the shared stock is rejected atomically.
  submit('marketplace-buy-form');
  const afterRepeat = storedDemo();
  assert.equal(afterRepeat.members.find((member) => member.id === 'test-student').wallet_cents, walletBefore - 1600,
    'a sold-out purchase moves no Orbs');
  assert.equal(afterRepeat.practiceMarket.sales[posterId].proceedsCents, 1600, 'a sold-out purchase credits no proceeds');
  assert.match(browserWindow.document.getElementById('marketplace-message').textContent, /sold out/i);

  // Stock is shared browser-wide: another profile sees the depletion and cannot buy.
  browserWindow.document.getElementById('demo-persona-select').value = 'sample-jordan';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('marketplace-listing').value = posterId;
  browserWindow.document.getElementById('marketplace-listing').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal([...browserWindow.document.getElementById('marketplace-quantity').options].length, 1,
    'the second profile sees the stock the first profile already bought');
  submit('marketplace-buy-form');
  assert.equal(storedDemo().members.find((member) => member.id === 'sample-jordan').wallet_cents, 125000,
    'the second profile cannot buy a sold-out fixture listing');
  assert.equal(storedDemo().members.find((member) => member.id === 'sample-jordan').marketplace.purchases.length, 0);

  // Remaining shared stock is still purchasable by the second profile.
  browserWindow.document.getElementById('marketplace-listing').value = 'fixture-maria-lemonade';
  browserWindow.document.getElementById('marketplace-listing').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('marketplace-quantity').value = '4';
  submit('marketplace-buy-form');
  const jordanAfterLemonade = storedDemo().members.find((member) => member.id === 'sample-jordan');
  assert.equal(jordanAfterLemonade.wallet_cents, 125000 - 1000, 'the second profile buys the remaining shared stock');
  assert.equal(storedDemo().practiceMarket.sales['fixture-maria-lemonade'].quantitySold, 4);
  browserWindow.document.getElementById('demo-persona-select').value = 'sample-riley';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('marketplace-listing').value = 'fixture-maria-lemonade';
  browserWindow.document.getElementById('marketplace-listing').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  submit('marketplace-buy-form');
  assert.match(browserWindow.document.getElementById('marketplace-message').textContent, /sold out/i,
    'the lemonade stand is exhausted across two local profiles');

  // Drafts save but never become tradable.
  browserWindow.document.getElementById('demo-persona-select').value = 'test-student';
  browserWindow.document.getElementById('demo-persona-select').dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('marketplace-draft-name').value = 'Sticker pack';
  browserWindow.document.getElementById('marketplace-draft-kind').value = 'product';
  browserWindow.document.getElementById('marketplace-draft-price').value = '3.00';
  browserWindow.document.getElementById('marketplace-draft-stock').value = '5';
  submit('marketplace-draft-form');
  const drafts = storedDemo().members.find((member) => member.id === 'test-student').marketplace.listings;
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].tradable, false, 'drafts are not tradable');
  assert.match(browserWindow.document.getElementById('marketplace-draft-message').textContent, /cannot trade|launch-review/i);
  assert.match(browserWindow.document.querySelector('#marketplace-draft-list').textContent, /Not tradable yet/i);

  await reloadAppWithCurrentStorage();
  const reloadedMarket = storedDemo();
  assert.equal(reloadedMarket.members.find((member) => member.id === 'test-student').marketplace.listings.length, 1,
    'drafts persist across reload');
  assert.equal(reloadedMarket.members.find((member) => member.id === 'test-student').marketplace.purchases.length, 1,
    'purchases persist across reload');
  assert.equal(reloadedMarket.practiceMarket.sales[posterId].proceedsCents, 1600,
    'the practice-market ledger persists across reload');
  assert.equal(networkCalls, 0);
});

test('fictional loan requests show full terms, stay pending, and never grant cash automatically', async () => {
  await reloadAppWithCurrentStorage();
  const form = browserWindow.document.getElementById('banking-panel');
  assert.ok(form, 'the banking panel renders on the Overview page');
  assert.equal(form.dataset.bankingMode, 'request');
  const terms = browserWindow.document.getElementById('banking-terms').textContent;
  assert.match(terms, /borrow ◈200\.00/);
  assert.match(terms, /repay ◈210\.00 total/);
  assert.match(terms, /4 payments/);
  assert.match(terms, /fictional/i);
  assert.match(terms, /no real bank/i);

  const walletBefore = storedDemo().members.find((member) => member.id === 'test-student').wallet_cents;
  submit('banking-panel');
  const afterRequest = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(afterRequest.wallet_cents, walletBefore, 'requesting a loan grants no Orbs');
  assert.equal(afterRequest.banking.loan, null);
  assert.equal(afterRequest.banking.requests[0].status, 'pending');
  assert.equal(form.dataset.bankingMode, 'pending');
  assert.match(browserWindow.document.getElementById('banking-body').textContent, /pending review/i);
  assert.match(browserWindow.document.getElementById('banking-body').textContent, /open club decision/i);

  await reloadAppWithCurrentStorage();
  const reloaded = storedDemo().members.find((member) => member.id === 'test-student');
  assert.equal(reloaded.banking.requests.length, 1, 'the pending request survives reload');
  assert.equal(reloaded.banking.loan, null, 'no loan is activated after reload');
  assert.equal(browserWindow.document.getElementById('banking-panel').dataset.bankingMode, 'pending');
  assert.equal(networkCalls, 0);
});

test('personal progress stays per profile and admin class insights aggregate without exposing members', async () => {
  await reloadAppWithCurrentStorage();

  const metrics = browserWindow.document.getElementById('personal-progress-metrics');
  const rows = () => [...metrics.querySelectorAll('[data-personal-progress]')];
  const rowValue = (key) => rows().find((row) => row.dataset.personalProgress === key)?.querySelector('dd')?.textContent;
  assert.ok(browserWindow.document.getElementById('personal-progress-panel'), 'the personal progress panel renders');
  assert.ok(browserWindow.document.getElementById('personal-progress-title'), 'the progress panel has an accessible title');
  assert.ok(rows().length >= 6, 'personal progress lists its metric rows');

  browserWindow.document.getElementById('trade-symbol').value = 'ORB';
  browserWindow.document.getElementById('trade-side').value = 'buy';
  browserWindow.document.getElementById('trade-shares').value = '1';
  submit('trade-form');
  assert.equal(rowValue('trades'), '1', 'placing a practice trade updates the personal progress count');

  await reloadAppWithCurrentStorage();
  assert.equal(
    [...browserWindow.document.getElementById('personal-progress-metrics').querySelectorAll('[data-personal-progress]')]
      .find((row) => row.dataset.personalProgress === 'trades')?.querySelector('dd')?.textContent,
    '1',
    'personal progress persists with the profile'
  );

  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'sample-jordan';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  assert.equal(
    [...browserWindow.document.getElementById('personal-progress-metrics').querySelectorAll('[data-personal-progress]')]
      .find((row) => row.dataset.personalProgress === 'trades')?.querySelector('dd')?.textContent,
    '0',
    'another profile sees its own counts, not the previous profile’s'
  );

  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  const insightMetrics = browserWindow.document.getElementById('class-insights-metrics');
  assert.ok(insightMetrics.querySelector('[data-class-insight]'), 'admin sees aggregate insight rows');
  const insightText = insightMetrics.textContent;
  assert.match(insightText, /Local fictional profiles/);
  assert.match(insightText, /Practice trades in total/);
  assert.doesNotMatch(insightText, /Test Student|Sample Jordan|test-student|sample-jordan/, 'aggregates contain no member ids or names');
  const copyButton = browserWindow.document.getElementById('insight-copy');
  assert.equal(copyButton.hidden, false, 'the shareable summary is offered to admins');
  assert.ok(copyButton.dataset.insightSummary.length > 0, 'the summary text is prepared for copying');
  assert.ok(browserWindow.document.getElementById('insight-copy-status'), 'copy feedback has its own status region');

  persona.value = 'test-student';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  assert.equal(
    browserWindow.document.getElementById('class-insights-metrics').children.length,
    0,
    'a non-admin viewer sees no aggregate figures'
  );
  assert.equal(browserWindow.document.getElementById('insight-copy').hidden, true, 'the copy control is hidden from non-admins');
  assert.equal(networkCalls, 0);
});

test('onboarding welcome starts inside Overview with browser-only copy and no private fields', async () => {
  await reloadAppWithCurrentStorage();
  const welcome = browserWindow.document.querySelector('#overview-page [data-onboarding-step="welcome"]');
  const form = welcome?.matches('.onboarding-form') ? welcome : welcome?.querySelector('.onboarding-form');
  assert.ok(welcome, 'the initial Welcome stage renders inside Overview');
  assert.ok(form, 'the guided setup content is present in its Welcome stage');
  assert.ok(browserWindow.document.getElementById('reset-demo-button'), 'a visible reset control stays reachable');

  assert.match(welcome.textContent, /first name or nickname only/i);
  assert.match(welcome.textContent, /NYC interests/i);
  assert.match(form.textContent, /Saved in this browser only; nothing is shared or synced\./);
  const dialog = browserWindow.document.getElementById('onboarding-dialog');
  assert.ok(dialog, 'the server-rendered onboarding surface uses a dialog container');
  assert.equal(dialog?.contains(form), true, 'the guided setup is contained by the modal');
  assert.equal(form.querySelector('#onboarding-skip'), null, 'an incomplete profile exposes no Skip action');
  const fields = [...form.querySelectorAll('input, select, textarea')];
  assert.ok(fields.every((field) => ['text', 'checkbox', 'radio', 'select-one'].includes(field.type)), 'onboarding exposes no identity or address controls');
  assert.equal(form.querySelector('input[type="email"], input[type="tel"], input[type="password"], textarea'), null,
    'onboarding collects no contact, credential, or free-form address fields');
  assert.doesNotMatch(welcome.textContent, /legal name|last name|date of birth|home address|social security|account number/i);
  assert.equal(networkCalls, 0);
});

test('the gated onboarding surface separates profile fixtures from local switch and reset controls', async () => {
  await reloadAppWithCurrentStorage();
  const dialog = browserWindow.document.getElementById('onboarding-dialog');
  assert.ok(dialog, 'the setup surface is server-rendered inside the dialog');

  const profileSelect = browserWindow.document.getElementById('onboarding-profile-select');
  assert.ok(profileSelect, 'the gated surface exposes a local profile switch');
  const options = [...profileSelect.options];
  assert.ok(options.some((option) => option.value === 'test-student'), 'the student fixture can be reopened');
  assert.ok(options.some((option) => option.value === 'sample-jordan'), 'practice fixtures stay available');
  assert.equal(options.some((option) => option.value === 'test-admin'), false, 'the Admin fixture is not offered inside student setup');
  const groupLabels = [...profileSelect.querySelectorAll('optgroup')].map((group) => group.label);
  assert.deepEqual(groupLabels, ['Practice fixtures'], 'before any local profile exists, only fixture profiles are listed');
  assert.ok(browserWindow.document.getElementById('onboarding-new-profile'), 'a new local practice profile can be created');
  assert.ok(browserWindow.document.getElementById('onboarding-reset-data'), 'local data can be reset from the gated surface');
  assert.equal(browserWindow.document.getElementById('onboarding-reset-confirm'), null,
    'reset stays behind an explicit local-data warning');
  assert.match(browserWindow.document.querySelector('.onboarding-recovery-help').textContent,
    /does not sign you in or grant real permissions/i);
  assert.equal(networkCalls, 0);
});
