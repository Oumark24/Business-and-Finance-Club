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

const ready = (async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-savings-ssr-vite-'));
  vite = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: SavingsPage } = await vite.ssrLoadModule('/src/pages/SavingsPage.svelte');
  window = new Window();
  window.document.body.innerHTML = render(SavingsPage).body;
})();

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

test('server-rendered savings planner exposes its interactive controls and live result region', async () => {
  await ready;
  const goal = window.document.querySelector('#savings-planner-goal');
  const contribution = window.document.querySelector('#savings-planner-contribution');
  const result = window.document.querySelector('#savings-planner-result');

  assert.ok(goal);
  assert.equal(goal.tagName, 'SELECT');
  assert.ok(contribution);
  assert.equal(contribution.type, 'number');
  assert.ok(result);
  assert.equal(result.getAttribute('role'), 'status');
  assert.equal(result.getAttribute('aria-live'), 'polite');
  assert.match(result.textContent, /Add a goal and monthly amount/i);
});

test('a completed goal is reported when no monthly amount has been entered', async () => {
  await ready;
  const integrationWindow = new Window({ url: 'https://club.test/Business-and-Finance-Club/?page=savings' });
  const globalNames = ['window', 'document', 'localStorage', 'navigator'];
  const previousGlobals = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));

  try {
    const { render } = await vite.ssrLoadModule('svelte/server');
    const { default: App } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
    integrationWindow.document.body.innerHTML = render(App).body;
    Object.defineProperty(globalThis, 'window', { value: integrationWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: integrationWindow.document, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: integrationWindow.localStorage, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: integrationWindow.navigator, configurable: true, writable: true });
    await vite.ssrLoadModule('/app.js');

    const document = integrationWindow.document;
    document.querySelector('#savings-goal-name').value = 'Completed goal';
    document.querySelector('#savings-goal-target').value = '1.00';
    document.querySelector('#savings-goal-form').dispatchEvent(new integrationWindow.Event('submit', { bubbles: true, cancelable: true }));
    document.querySelector('#savings-goal-list [data-goal-action="contribute"]').click();
    const contribution = document.querySelector('form[data-goal-contribution] input[name="amount"]');
    contribution.value = '1.00';
    contribution.closest('form').dispatchEvent(new integrationWindow.Event('submit', { bubbles: true, cancelable: true }));

    assert.equal(document.querySelector('#savings-planner-contribution').value, '');
    assert.match(document.querySelector('#savings-planner-result').textContent, /already funded/i);
    assert.match(document.querySelector('#savings-planner-result').textContent, /No contribution is suggested/i);
  } finally {
    for (const [name, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    integrationWindow.close();
  }
});
