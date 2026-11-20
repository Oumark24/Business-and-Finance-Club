import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const publicPages = ['overview', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio'];
let vite;
let cacheDir;
let publicHtml;

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-public-mode-vite-'));
  vite = await createServer({
    configFile: viteConfigPath,
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: App } = await vite.ssrLoadModule('/src/App.svelte');
  publicHtml = render(App).body;
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

test('default root exposes the public routes without visible auth, financial, member, or admin controls', () => {
  assert.ok(publicHtml.includes('data-public-access-shell'), 'the default root must render its public shell');
  assert.ok(publicHtml.includes('data-access-state="needed"'), 'the public shell must identify the access boundary');
  assert.doesNotMatch(publicHtml, /id="auth-view"|id="login-form"|id="signup-form"|id="password-setup-form"|id="initial-admin-claim-form"/);

  const browser = new Window();
  try {
    browser.document.body.innerHTML = publicHtml;
    const routeIds = new Set([...browser.document.querySelectorAll('button[data-portal-target]')].map((button) => button.dataset.portalTarget));
    for (const page of publicPages) assert.ok(routeIds.has(page), `public navigation must include ${page}`);

    const visibleForms = [...browser.document.querySelectorAll('form')].filter((form) => !form.closest('[hidden]'));
    assert.equal(visibleForms.length, 0, 'the default route must not show an auth, financial, or local-settings form');
    assert.equal(browser.document.querySelector('[data-member-record], [data-financial-action], [data-admin-control]'), null);
  } finally {
    browser.happyDOM.abort();
  }
});
