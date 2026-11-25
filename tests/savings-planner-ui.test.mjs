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
