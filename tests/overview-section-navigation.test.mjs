import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

test('Home leads with balance and previews while retaining named in-page tool links', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const vite = await createServer({ root, configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)), server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/?page=overview' });
  try {
    const { render } = await vite.ssrLoadModule('svelte/server');
    const { default: App } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
    window.document.body.innerHTML = render(App).body;
    const overview = window.document.querySelector('[data-portal-page="overview"]');
    const nav = overview?.querySelector('nav[aria-label="Overview sections"]');
    assert.ok(nav, 'Overview has an accessible section navigation');

    const orderedSelectors = [
      '.mh-balance',
      '#overview-recent-activity',
      '#overview-area-previews',
      'nav[aria-label="Overview sections"]',
      '#shared-scenario-card',
      '#economy-title',
      '#budget-stress-title',
      '#wallet-actions-title'
    ];
    const orderedNodes = orderedSelectors.map((selector) => overview.querySelector(selector));
    assert.ok(orderedNodes.every(Boolean), 'the prioritized Home blocks and existing tools are present');
    assert.ok(orderedNodes[0].querySelector('#overview-budget-track'), 'the balance summary retains its monthly progress');
    for (let index = 1; index < orderedNodes.length; index += 1) {
      assert.ok(
        orderedNodes[index - 1].compareDocumentPosition(orderedNodes[index]) & window.Node.DOCUMENT_POSITION_FOLLOWING,
        `${orderedSelectors[index - 1]} should precede ${orderedSelectors[index]}`
      );
    }

    const links = [...nav.querySelectorAll('a[href^="#"]')];
    assert.deepEqual(links.map((link) => link.textContent.trim()), ['Shared scenarios', 'Monthly cash flow', 'Budget stress test', 'Wallet actions']);
    assert.deepEqual(links.map((link) => link.getAttribute('href')), ['#shared-scenario-title', '#economy-title', '#budget-stress-title', '#wallet-actions-title']);
    for (const link of links) {
      assert.ok(window.document.getElementById(link.getAttribute('href').slice(1)), `${link.textContent.trim()} points to a real section heading`);
    }

    assert.ok(overview.querySelector('#overview-area-previews [data-portal-target="savings"]'), 'Savings preview remains a direct route control');
    assert.ok(overview.querySelector('#overview-area-previews [data-portal-target="investing"]'), 'Investing preview remains a direct route control');
  } finally {
    window.close();
    await vite.close();
  }
});
