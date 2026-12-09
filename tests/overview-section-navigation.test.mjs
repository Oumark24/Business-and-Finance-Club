import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
    assert.deepEqual(links.map((link) => link.textContent.trim()), ['Shared scenarios', 'Budget stress test', 'Wallet actions']);
    assert.deepEqual(links.map((link) => link.getAttribute('href')), ['#shared-scenario-title', '#budget-stress-title', '#wallet-actions-title']);
    for (const link of links) {
      assert.ok(window.document.getElementById(link.getAttribute('href').slice(1)), `${link.textContent.trim()} points to a real section heading`);
    }

    for (const section of ['budget-stress', 'wallet-actions']) {
      const summary = overview.querySelector(`[data-overview-disclosure="${section}"] > summary`);
      assert.ok(summary, `${section} remains a native expandable disclosure`);
      const actionCue = summary.querySelector('.overview-collapse-action');
      assert.ok(actionCue, `${section} visibly signals that the card can be opened`);
      assert.match(actionCue.textContent, /open|explore/i, `${section} names the action instead of relying on a small chevron`);
    }

    // Monthly cash flow moved to its focused destination (approved Task 1).
    const cashFlowButton = nav.querySelector('button[data-portal-target="cash-flow"]');
    assert.ok(cashFlowButton, 'the section navigation routes to the Cash flow page');
    assert.equal(cashFlowButton.textContent.trim(), 'Monthly cash flow');
    const cashFlowPage = window.document.querySelector('[data-portal-page="cash-flow"]');
    assert.ok(cashFlowPage, 'the Cash flow destination page is mounted');
    assert.ok(cashFlowPage.querySelector('#economy-setup-panel'), 'the Cash flow page keeps the life-setup tool');
    assert.ok(cashFlowPage.querySelector('#career-title'), 'the Cash flow page keeps career planning');
    assert.ok(cashFlowPage.querySelector('#property-title'), 'the Cash flow page keeps housing planning');

    assert.ok(overview.querySelector('#overview-area-previews [data-portal-target="savings"]'), 'Savings preview remains a direct route control');
    assert.ok(overview.querySelector('#overview-area-previews [data-portal-target="investing"]'), 'Investing preview remains a direct route control');
  } finally {
    window.close();
    await vite.close();
  }
});

test('open Home disclosure parses a minus glyph for its indicator', () => {
  const window = new Window();
  try {
    const styles = window.document.createElement('style');
    styles.textContent = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8');
    window.document.head.append(styles);

    const disclosure = window.document.createElement('details');
    disclosure.className = 'overview-collapse';
    disclosure.open = true;
    disclosure.innerHTML = '<summary><span class="overview-collapse-chevron"></span></summary>';
    window.document.body.append(disclosure);

    const marker = disclosure.querySelector('.overview-collapse-chevron');
    const markerRule = [...styles.sheet.cssRules].find((rule) =>
      rule.selectorText === '.overview-collapse[open] > summary .overview-collapse-chevron::before'
    );
    assert.ok(markerRule, 'the open-state indicator rule is installed');
    assert.ok(marker.matches('.overview-collapse[open] > summary .overview-collapse-chevron'),
      'the open-state indicator selector matches the visible disclosure');
    assert.equal(markerRule.style.getPropertyValue('content'), String.raw`'\2212'`,
      'the parsed pseudo-element content is the intended Unicode minus escape');
  } finally {
    window.close();
  }
});
