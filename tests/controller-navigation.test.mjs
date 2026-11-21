import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const baseUrl = 'https://club.test/Business-and-Finance-Club/?page=overview';
const DEMO_KEY = 'mh-orbs-local-demo-v1';
const LOOK_KEY = 'mh-orbs-product-look-studio:v1';
let vite;
let browserWindow;
let originalGlobals;
let cacheDir;
let networkCalls = 0;
let mobileViewport = true;

function submit(formId) {
  const form = browserWindow.document.getElementById(formId);
  assert.ok(form, `${formId} exists`);
  form.dispatchEvent(new browserWindow.Event('submit', { bubbles: true, cancelable: true }));
}

function storedDemo() {
  return JSON.parse(browserWindow.localStorage.getItem(DEMO_KEY));
}

before(async () => {
  browserWindow = new Window({ url: baseUrl });
  browserWindow.matchMedia = (media) => ({
    media,
    matches: media === '(max-width: 760px)' && mobileViewport,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  });
  browserWindow.requestAnimationFrame = (callback) => { callback(0); return 1; };
  browserWindow.cancelAnimationFrame = () => {};
  browserWindow.confirm = () => true;
  const fakeFetch = async () => { networkCalls += 1; throw new Error('This browser-local app must not make network requests.'); };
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
  browserWindow.document.body.innerHTML = render(ProductApp).body;
  await vite.ssrLoadModule('/app.js');
});

beforeEach(() => {
  browserWindow.confirm = () => true;
  browserWindow.document.getElementById('reset-demo-button').click();
  browserWindow.document.querySelectorAll('form').forEach((form) => form.reset());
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

test('local testing starts with a fictional 1,500-Orb wallet and sample roster in browser storage', () => {
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,500.00');
  assert.match(browserWindow.document.querySelector('.demo-banner').textContent, /Solo testing mode · local data/i);
  const demo = storedDemo();
  assert.equal(demo.version, 1);
  assert.equal(demo.active_member_id, 'test-student');
  assert.ok(demo.members.some((member) => member.id === 'sample-jordan'));
});

test('previous local profile IDs migrate without losing the saved balance', () => {
  const previous = storedDemo();
  const student = previous.members.find((member) => member.id === 'test-student');
  const admin = previous.members.find((member) => member.id === 'test-admin');
  student.id = 'demo-student'; student.display_name = 'Demo Student'; student.wallet_cents = 142500;
  admin.id = 'demo-admin'; admin.display_name = 'Demo Admin';
  previous.active_member_id = 'demo-student';
  const raw = JSON.stringify(previous);
  browserWindow.localStorage.setItem(DEMO_KEY, raw);
  const event = new browserWindow.Event('storage');
  Object.defineProperties(event, { key: { value: DEMO_KEY }, newValue: { value: raw } });
  browserWindow.dispatchEvent(event);
  assert.equal(browserWindow.document.getElementById('profile-id').textContent, 'test-student');
  assert.equal(browserWindow.document.getElementById('member-name').textContent, 'Test Student');
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,425.00');
  assert.equal(browserWindow.document.getElementById('demo-persona-select').value, 'test-student');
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
  browserWindow.document.getElementById('nav-toggle').click();
  assert.equal(nav.hasAttribute('inert'), false);
  browserWindow.document.getElementById('nav-toggle').click();
  assert.equal(nav.hasAttribute('inert'), true);
});

test('admin roster edits are local-only, and demo reset restores samples without deleting Look Studio settings', () => {
  browserWindow.localStorage.setItem(LOOK_KEY, '{"keep":"look"}');
  const persona = browserWindow.document.getElementById('demo-persona-select');
  persona.value = 'test-admin';
  persona.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  browserWindow.document.getElementById('admin-nav-tab').click();
  browserWindow.document.querySelector('#admin-tabs [data-admin-target="members"]').click();
  const row = browserWindow.document.querySelector('[data-member-id="sample-jordan"]')?.closest('.admin-member-row');
  assert.ok(row, 'sample member appears in the roster');
  const role = row.querySelector('select');
  role.value = 'officer';
  role.dispatchEvent(new browserWindow.Event('change', { bubbles: true }));
  row.querySelector('button[data-member-id]').click();
  assert.equal(storedDemo().members.find((member) => member.id === 'sample-jordan').role, 'officer');
  assert.equal(networkCalls, 0);

  browserWindow.document.getElementById('reset-demo-button').click();
  assert.equal(browserWindow.document.getElementById('wallet-balance').textContent, '◈1,500.00');
  assert.equal(storedDemo().members.find((member) => member.id === 'sample-jordan').role, 'member');
  assert.equal(browserWindow.localStorage.getItem(LOOK_KEY), '{"keep":"look"}');
  assert.equal(networkCalls, 0);
});
