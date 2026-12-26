// Server-rendered DOM coverage for sandbox member flows, following the
// savings-planner-ui.test.mjs convention: Vite middleware mode loads the
// real Svelte components through svelte/server, and the rendered HTML is
// asserted in a happy-dom document. This covers initial-render structure
// (headings, labels, live regions, the onboarding navigation gate) without a
// browser. Interactive behavior (focus restoration, duplicate-submit guards)
// is covered by tests/sandbox-a11y.test.mjs source assertions and by the
// hosted Chromium workflow; it is not claimed here.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { test, after } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
let vite;
let cacheDir;
let window;
let render;
const components = {};

const MEMBER = { id: 'test-member-ada', alias: 'Ada (test)', role: 'member' };

const ready = (async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-sandbox-ssr-vite-'));
  vite = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  ({ render } = await vite.ssrLoadModule('svelte/server'));
  for (const [name, path] of Object.entries({
    App: '/src/sandbox/App.svelte',
    OnboardingFlow: '/src/sandbox/features/onboarding/OnboardingFlow.svelte',
    FinancesPage: '/src/sandbox/pages/FinancesPage.svelte',
    MarketPage: '/src/sandbox/pages/MarketPage.svelte',
    ProfilePage: '/src/sandbox/pages/ProfilePage.svelte',
    TransactionReview: '/src/sandbox/components/TransactionReview.svelte',
    ResearchPage: '/src/sandbox/pages/ResearchPage.svelte',
    StewardRoomPage: '/src/sandbox/pages/StewardRoomPage.svelte'
  })) {
    components[name] = (await vite.ssrLoadModule(path)).default;
  }
  window = new Window();
})();

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

function renderIntoDocument(component, props = {}) {
  const { body } = render(component, { props });
  window.document.body.innerHTML = body;
  return window.document;
}

test('sandbox shell keeps a skip link and locks navigation until onboarding completes', async () => {
  await ready;
  const doc = renderIntoDocument(components.App);

  const skip = doc.querySelector('.skip-link');
  assert.ok(skip, 'skip link must exist');
  assert.equal(skip.getAttribute('href'), '#sandbox-main');

  const nav = doc.querySelector('nav[aria-label="Sandbox destinations"]');
  assert.ok(nav, 'destination navigation must be labelled');

  // With no completed stages the gate resolves to the onboarding route, so
  // only the Onboarding link is offered; member destinations stay locked.
  const onboardingLink = nav.querySelector('a[href="#/onboarding"]');
  assert.ok(onboardingLink, 'locked navigation must offer the onboarding step');
  assert.equal(onboardingLink.getAttribute('aria-current'), 'page');
  assert.equal(nav.querySelector('a[href="#/finances"]'), null, 'finances must stay locked');
  assert.equal(nav.querySelector('a[href="#/market"]'), null, 'market must stay locked');
  assert.equal(nav.querySelector('a[href="#/research"]'), null, 'research must stay locked');

  const main = doc.querySelector('main#sandbox-main');
  assert.ok(main, 'main landmark must exist');
  assert.match(main.textContent, /Loading your sandbox session/, 'session loading must be announced');
  assert.equal(main.querySelector('[role="status"]') !== null, true, 'loading must use a live region');
});

test('onboarding flow exposes its heading, stage list, labelled form, and live regions', async () => {
  await ready;
  const doc = renderIntoDocument(components.OnboardingFlow, {
    onboarding: { completedStages: [] },
    identity: MEMBER,
    onStageComplete: () => {}
  });

  const heading = doc.querySelector('h2#onboarding-heading');
  assert.ok(heading, 'flow heading must exist');
  assert.equal(heading.getAttribute('tabindex'), '-1', 'heading must be a focus target after stage completion');

  const stages = doc.querySelectorAll('ol.onboarding-stages > li');
  assert.equal(stages.length, 3, 'all three required stages must be listed');

  const aliasInput = doc.querySelector('input[autocomplete="nickname"]');
  assert.ok(aliasInput, 'alias input must exist');
  assert.equal(aliasInput.closest('label') !== null, true, 'alias input must be wrapped in a label');
  const pathSelect = doc.querySelector('select');
  assert.ok(pathSelect, 'starting-path select must exist');
  assert.equal(pathSelect.closest('label') !== null, true, 'path select must be wrapped in a label');

  assert.ok(doc.querySelector('[role="status"]'), 'next-step guidance must use a live region');
});

test('onboarding flow announces a gate load error with role="alert"', async () => {
  await ready;
  const doc = renderIntoDocument(components.OnboardingFlow, {
    onboarding: { completedStages: [], loadError: 'onboarding unavailable' },
    identity: MEMBER,
    onStageComplete: () => {}
  });
  const alert = doc.querySelector('[role="alert"]');
  assert.ok(alert, 'load errors must use role="alert"');
  assert.match(alert.textContent, /onboarding unavailable/);
});

test('finances page renders its heading and loading live region', async () => {
  await ready;
  const doc = renderIntoDocument(components.FinancesPage, { identity: MEMBER });

  const heading = doc.querySelector('h2#finances-heading');
  assert.ok(heading, 'finances heading must exist');
  assert.equal(heading.getAttribute('aria-labelledby') === null, true);
  assert.match(doc.querySelector('section').getAttribute('aria-labelledby'), /finances-heading/);

  const status = doc.querySelector('[role="status"]');
  assert.ok(status, 'loading must use a live region');
  assert.match(status.textContent, /Loading your finances/);
});

test('profile page renders the current member identity without exposing another member', async () => {
  await ready;
  const doc = renderIntoDocument(components.ProfilePage, {
    identity: { ...MEMBER, membershipStatus: 'active' }
  });
  assert.equal(doc.querySelector('h2#profile-heading')?.textContent, 'My Profile');
  assert.match(doc.body.textContent, /Ada \(test\)/);
  assert.match(doc.body.textContent, /active/);
  assert.doesNotMatch(doc.body.textContent, /Grace \(test\)/);
});

test('market page exposes a focusable heading, labelled create form, and loading status', async () => {
  await ready;
  const doc = renderIntoDocument(components.MarketPage, { identity: MEMBER });

  const heading = doc.querySelector('h2#market-heading');
  assert.ok(heading, 'market heading must exist');
  assert.equal(heading.getAttribute('tabindex'), '-1', 'heading must be the focus fallback after review confirm/cancel');

  // The create-venture form is rendered regardless of load state; every
  // control must carry an accessible name through a wrapping label.
  const form = doc.querySelector('form.create-form');
  assert.ok(form, 'create-venture form must exist');
  for (const control of form.querySelectorAll('input, select')) {
    assert.ok(control.closest('label'), `${control.tagName} must be wrapped in a label`);
  }
  assert.ok(form.querySelector('button[type="submit"]'), 'create form must have a submit button');

  assert.ok(doc.querySelector('[role="status"]'), 'venture loading must use a live region');
  assert.equal(doc.querySelector('.transaction-review'), null, 'no review is shown before one is requested');
});

test('transaction review renders as a focusable, labelled region with busy-state semantics', async () => {
  await ready;
  const props = {
    title: 'Review: sales at Test Venture',
    summary: [{ label: 'Quantity', value: '2' }],
    onConfirm: () => {},
    onCancel: () => {},
    busy: false
  };
  let doc = renderIntoDocument(components.TransactionReview, props);

  const section = doc.querySelector('section.transaction-review');
  assert.ok(section, 'review section must exist');
  assert.equal(section.getAttribute('tabindex'), '-1', 'review must be programmatically focusable');
  assert.equal(section.getAttribute('aria-labelledby'), 'review-title');
  assert.match(doc.querySelector('#review-title').textContent, /Review: sales at Test Venture/);

  const confirm = doc.querySelector('.review-actions button:first-child');
  assert.ok(confirm, 'confirm button must exist');
  assert.equal(confirm.getAttribute('aria-disabled'), 'false', 'confirm stays focusable while idle');
  assert.ok(doc.querySelector('.review-actions button:last-child'), 'cancel button must exist');

  doc = renderIntoDocument(components.TransactionReview, { ...props, busy: true });
  const busyConfirm = doc.querySelector('.review-actions button:first-child');
  assert.equal(busyConfirm.getAttribute('aria-disabled'), 'true', 'busy confirm must expose aria-disabled');
  assert.match(busyConfirm.textContent, /Posting/, 'busy confirm must announce progress');
  assert.equal(doc.querySelector('.review-actions button:last-child').hasAttribute('disabled'), true, 'cancel must be disabled while busy');
});

test('research page renders labelled note form controls and loading status', async () => {
  await ready;
  const doc = renderIntoDocument(components.ResearchPage, { identity: MEMBER });

  assert.ok(doc.querySelector('h2#research-heading'), 'research heading must exist');

  const form = doc.querySelector('form.note-form');
  assert.ok(form, 'note form must exist');
  for (const control of form.querySelectorAll('input, select, textarea')) {
    assert.ok(control.closest('label'), `${control.tagName} must be wrapped in a label`);
  }
  const legends = [...form.querySelectorAll('fieldset legend')].map((legend) => legend.textContent);
  assert.ok(legends.some((text) => /Note period/.test(text)), 'period fieldset must have a legend');
  assert.ok(legends.some((text) => /Cited references/.test(text)), 'references fieldset must have a legend');

  assert.ok(doc.querySelector('[role="status"]'), 'notes loading must use a live region');
});

test('steward room denies non-steward members with role="alert"', async () => {
  await ready;
  const doc = renderIntoDocument(components.StewardRoomPage, { identity: MEMBER });

  const alert = doc.querySelector('[role="alert"]');
  assert.ok(alert, 'denial must use role="alert"');
  assert.match(alert.textContent, /Access restricted to stewards and teachers/);
  assert.equal(doc.querySelector('h3'), null, 'steward data must not render for members');
});
