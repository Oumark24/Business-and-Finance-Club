import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

test('Overview provides named in-page links in shared-scenario-first order', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const vite = await createServer({ root, configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)), server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/?page=overview' });
  try {
    const { render } = await vite.ssrLoadModule('svelte/server');
    const { default: App } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
    window.document.body.innerHTML = render(App).body;
    const nav = window.document.querySelector('nav[aria-label="Overview sections"]');
    assert.ok(nav, 'Overview has an accessible section navigation');
    const links = [...nav.querySelectorAll('a[href^="#"]')];
    assert.deepEqual(links.map(link => link.textContent.trim()), ['Shared scenarios', 'Monthly cash flow', 'Budget stress test', 'Wallet actions']);
    assert.deepEqual(links.map(link => link.getAttribute('href')), ['#shared-scenario-title', '#economy-title', '#budget-stress-title', '#wallet-actions-title']);
    for (const link of links) {
      assert.ok(window.document.getElementById(link.getAttribute('href').slice(1)), `${link.textContent.trim()} points to a real section heading`);
    }
  } finally {
    window.close();
    await vite.close();
  }
});
