import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
let vite;
let browserWindow;
let renderedDocument;

before(async () => {
  browserWindow = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
  vite = await createServer({
    configFile,
    root: projectRoot,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: ProductApp } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
  browserWindow.document.body.innerHTML = render(ProductApp).body;
  renderedDocument = browserWindow.document;
});

after(async () => {
  await vite?.close();
  browserWindow?.close();
});

test('Overview explains the shared prompt, separate plans, and choice-versus-luck distinction', () => {
  const card = renderedDocument.getElementById('shared-scenario-card');
  assert.ok(card, 'the shared scenario card is rendered on Overview');
  assert.equal(renderedDocument.getElementById('shared-scenario-title').textContent.trim(), 'Shared scenarios, separate plans');
  assert.match(renderedDocument.getElementById('shared-scenario-prompt').textContent, /fictional \$75 practice budget/i);
  assert.match(renderedDocument.getElementById('shared-scenario-prompt').textContent, /no real money is involved/i);
  const intro = card.querySelector('.shared-scenario-heading .card-intro')?.textContent ?? '';
  assert.match(intro, /same prompt/i);
  assert.match(intro, /each profile saves its own plan/i);
  assert.match(intro, /you choose the first step and whether to use the opportunity/i);
  assert.match(intro, /profile-specific day-of twist adds a luck factor/i);
  assert.doesNotMatch(intro, /each local profile receives a different opportunity/i);

  const choices = [...card.querySelectorAll('input[type="radio"][name="scenario-choice"]')];
  assert.equal(choices.length, 3);
  assert.ok(choices.every((choice) => choice.closest('label')?.textContent.trim().length > 0));
  const tradeoffs = choices.map((choice) => choice.closest('label')?.querySelector('.shared-scenario-choice-tradeoff')?.textContent.trim());
  assert.ok(tradeoffs.every((text) => text?.startsWith('Trade-off:')));
  assert.equal(new Set(tradeoffs).size, choices.length);
  assert.ok(choices.every((choice) => choice.required));
});

test('all shared scenarios have accessible picker buttons and a clear initial selection', () => {
  const card = renderedDocument.getElementById('shared-scenario-card');
  const group = card?.querySelector('[role="group"][aria-label="Choose a shared finance scenario"]');
  const buttons = [...(group?.querySelectorAll('button[data-scenario-select]') ?? [])];

  assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map((button) => button.textContent.trim()), [
    'Plan a school pop-up',
    'Plan a first paycheck in NYC',
    'Balance a campus job and classes in NYC'
  ]);
  assert.ok(buttons.every((button) => button.type === 'button' && button.getAttribute('aria-pressed') !== null));
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'false');
  assert.equal(buttons[2].getAttribute('aria-pressed'), 'false');
  assert.equal(card?.querySelector('.shared-scenario-prompt-copy h3')?.textContent.trim(), 'Plan a school pop-up');
});

test('shared scenarios lead the Overview content and section-jump navigation', () => {
  const sharedScenarios = renderedDocument.getElementById('shared-scenario-card');
  const cashFlowPage = renderedDocument.getElementById('cash-flow-page');
  const budgetStress = renderedDocument.getElementById('budget-stress-title')?.closest('details.overview-collapse');
  const sectionNavigation = renderedDocument.querySelector('.overview-section-nav');

  assert.ok(sharedScenarios, 'the shared learning flow is present');
  assert.ok(cashFlowPage, 'the monthly cash-flow tool has its own destination page');
  assert.ok(cashFlowPage.querySelector('#economy-setup-panel'), 'the cash-flow page hosts the life setup');
  assert.ok(cashFlowPage.querySelector('#economy-advance-button'), 'the cash-flow page hosts the month clock');
  assert.ok(budgetStress, 'the budget stress tool is present');
  const following = renderedDocument.defaultView.Node.DOCUMENT_POSITION_FOLLOWING;
  assert.ok(sharedScenarios.compareDocumentPosition(budgetStress) & following);
  const navLinks = [...sectionNavigation.querySelectorAll('a')].map((link) => link.getAttribute('href'));
  const navButtons = [...sectionNavigation.querySelectorAll('button[data-portal-target]')].map((button) => button.dataset.portalTarget);
  assert.deepEqual(navLinks, [
    '#shared-scenario-title',
    '#budget-stress-title',
    '#wallet-actions-title'
  ]);
  assert.deepEqual(navButtons, ['cash-flow']);
  assert.equal(renderedDocument.querySelectorAll('[data-portal-page="cash-flow"]').length, 1,
    'the cash-flow page is mounted exactly once');
});

test('the single balance hero containing both balances leads the shared learning flow', () => {
  const sharedScenarios = renderedDocument.getElementById('shared-scenario-card');
  const balance = renderedDocument.querySelector('.mh-balance');
  assert.ok(sharedScenarios, 'the shared learning flow is present');
  assert.ok(balance, 'fictional wallet and savings balances remain available in the hero');
  assert.equal(renderedDocument.querySelectorAll('.mh-balance').length, 1, 'Overview keeps one hero balance');
  assert.ok(balance.querySelector('#wallet-balance'), 'the hero includes the local wallet balance');
  assert.ok(balance.querySelector('#savings-balance'), 'the hero includes the local savings balance');
  // Approved Home hierarchy (DESIGN.md / C1): the fictional Orbs balance is the
  // main anchor and comes first, with the shared learning flow right after it.
  const following = renderedDocument.defaultView.Node.DOCUMENT_POSITION_FOLLOWING;
  assert.ok(balance.compareDocumentPosition(sharedScenarios) & following,
    'the balance hero should be encountered before the learning activity');
});

test('Admin settings explain that simulation reset preserves scenario plans and Look Studio settings', () => {
  const resetCard = [...renderedDocument.querySelectorAll('.admin-setting-card')]
    .find((card) => card.querySelector('h3')?.textContent.trim() === 'Reset is available');
  assert.ok(resetCard, 'the Admin settings include reset guidance');
  const guidance = resetCard.querySelector('.admin-module-copy')?.textContent ?? '';
  assert.match(guidance, /reset simulation data/i);
  assert.match(guidance, /saved scenario plans/i);
  assert.match(guidance, /look studio settings.*(?:kept|preserved)/i);
});

test('the opportunity decision and local-only save feedback are clearly labeled', () => {
  const card = renderedDocument.getElementById('shared-scenario-card');
  assert.ok(card, 'the shared scenario card is rendered on Overview');

  const opportunityChoices = [...card.querySelectorAll('input[type="radio"][name="scenario-opportunity"]')];
  assert.equal(opportunityChoices.length, 2);
  assert.ok(opportunityChoices.every((choice) => choice.closest('label')?.textContent.trim().length > 0));
  assert.ok(opportunityChoices.every((choice) => choice.required));
  const opportunityHelp = card.querySelector('.shared-scenario-field-help')?.textContent ?? '';
  assert.match(opportunityHelp, /must record .*decision to see an outcome/i);
  assert.doesNotMatch(opportunityHelp, /optional/i);

  const save = renderedDocument.getElementById('shared-scenario-save');
  assert.equal(save?.textContent.trim(), 'Save and see outcome');
  const status = renderedDocument.getElementById('shared-scenario-message');
  assert.equal(status?.getAttribute('role'), 'status');
  assert.equal(status?.getAttribute('aria-live'), 'polite');
  assert.equal(status?.getAttribute('aria-atomic'), 'true');
  assert.match(card.textContent, /saved only for this profile in this browser/i);
  assert.match(card.textContent, /wallet, savings, and activity stay unchanged/i);
});
