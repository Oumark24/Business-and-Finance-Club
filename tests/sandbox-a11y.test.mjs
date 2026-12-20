// Static regression coverage for sandbox accessibility and submission-safety
// behavior. These tests read component sources and assert the patterns that
// keep keyboard focus, live-region feedback, and duplicate-submission guards
// in place; they complement (never replace) hosted browser verification.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (relativePath) => readFile(join(projectRoot, relativePath), 'utf8');

test('TransactionReview moves focus to the review when it opens', async () => {
  const source = await read('src/sandbox/components/TransactionReview.svelte');
  // The review renders above its triggering form in DOM order, so it must
  // take focus explicitly or keyboard users cannot reach it by tabbing.
  assert.match(source, /tabindex="-1"/, 'review section must be programmatically focusable');
  assert.match(source, /aria-labelledby="review-title"/, 'review must keep its accessible name');
  assert.match(source, /\{@attach focusOnAttach\}/, 'review must focus itself when attached');
  assert.match(source, /function focusOnAttach\(element\) \{\s*element\.focus\(\)/, 'attachment must move focus to the review');
});

test('TransactionReview keeps confirm focusable while a post is in flight', async () => {
  const source = await read('src/sandbox/components/TransactionReview.svelte');
  // aria-disabled (unlike disabled) retains focus on the confirm button, so a
  // failed request can be retried without focus falling back to the body.
  assert.match(source, /aria-disabled=\{busy\}/, 'confirm button must use aria-disabled while busy');
  assert.match(source, /disabled=\{busy\}>Cancel/, 'cancel stays disabled during a post');
});

test('MarketPage restores focus when a review is cancelled or confirmed', async () => {
  const source = await read('src/sandbox/pages/MarketPage.svelte');
  assert.match(source, /reviewReturnFocus = document\.activeElement/, 'review must capture its trigger element');
  assert.match(source, /reviewReturnFocus\?\.isConnected\) reviewReturnFocus\.focus/, 'cancel must restore focus to the trigger');
  assert.match(source, /id="market-heading" tabindex="-1"/, 'page heading must be a focus fallback target');
  assert.match(source, /focusMarketHeading\(\)/, 'confirm success must move focus to a stable target');
});

test('MarketPage guards duplicate submissions and keeps retry keys stable', async () => {
  const source = await read('src/sandbox/pages/MarketPage.svelte');
  assert.match(source, /if \(!review \|\| busy\) return;/, 'confirmReview must ignore repeats while busy');
  assert.match(source, /if \(ventureBusy\) return;/, 'submitVenture must ignore repeats while busy');
  assert.match(source, /if \(busy\) return;\n    busy = true;\n    error = null;\n    notice = '';\n    const target/, 'respondToGrant must ignore repeats while busy');
  // A failed create-venture request keeps its idempotency key so a retry
  // dedupes; editing the form starts a new logical submission.
  assert.match(source, /if \(!ventureSubmitKey\) ventureSubmitKey = key\(\);/, 'venture submit key must be retained across retries');
  assert.match(source, /oninput=\{resetVentureSubmitKey\}/, 'editing the form must reset the retained key');
});

test('MarketPage announces posted transactions through a live region', async () => {
  const source = await read('src/sandbox/pages/MarketPage.svelte');
  assert.match(source, /\{#if notice\}\s*<p role="status">\{notice\}<\/p>/, 'success feedback must use role="status"');
  assert.match(source, /notice = `\$\{REVIEW_LABELS\[kind\]/, 'confirm success must set a readable notice');
});

test('onboarding flow guards repeat stage runs and restores focus to its heading', async () => {
  const source = await read('src/sandbox/features/onboarding/OnboardingFlow.svelte');
  assert.match(source, /if \(busy\) return;\n    busy = true;/, 'runStage must ignore repeats while busy');
  assert.match(source, /id="onboarding-heading" tabindex="-1"/, 'flow heading must be focusable');
  assert.match(source, /getElementById\('onboarding-heading'\)\?\.focus\(\)/, 'stage completion must return focus to the heading');
});

test('session expiry explains the redirect to sign-in', async () => {
  const app = await read('src/sandbox/App.svelte');
  assert.match(app, /authNotice = 'Your session expired or is no longer valid/, 'unauthorized handler must explain the redirect');
  assert.match(app, /window\.addEventListener\('sandbox:unauthorized', handleUnauthorized\)/, 'unauthorized listener must be registered');
  assert.match(app, /return \(\) => window\.removeEventListener\('sandbox:unauthorized', handleUnauthorized\)/, 'unauthorized listener must be cleaned up');
  assert.match(app, /<LoginPage onLoggedIn=\{handleLoggedIn\} notice=\{authNotice\} \/>/, 'login page must receive the expiry notice');

  const login = await read('src/sandbox/pages/auth/LoginPage.svelte');
  assert.match(login, /let \{ onLoggedIn, notice = '' \} = \$props\(\)/, 'login page must accept the notice prop');
  assert.match(login, /\{#if notice\}\s*<p role="status">\{notice\}<\/p>/, 'expiry notice must use a live region');
  assert.match(login, /if \(busy\) return;/, 'login submit must ignore repeats while busy');
});

test('research page guards duplicate note and comment submissions', async () => {
  const source = await read('src/sandbox/pages/ResearchPage.svelte');
  assert.match(source, /if \(saving\) return;/, 'saveNote must ignore repeats while saving');
  assert.match(source, /if \(!body \|\| commentBusy\) return;/, 'submitComment must ignore repeats while busy');
});

test('sandbox pages keep errors and loading state in live regions', async () => {
  const pages = [
    'src/sandbox/pages/MarketPage.svelte',
    'src/sandbox/pages/FinancesPage.svelte',
    'src/sandbox/pages/EconomyPage.svelte',
    'src/sandbox/pages/ResearchPage.svelte',
    'src/sandbox/pages/StewardRoomPage.svelte',
    'src/sandbox/pages/OverviewPage.svelte'
  ];
  for (const page of pages) {
    const source = await read(page);
    assert.match(source, /role="alert"/, `${page} must announce errors with role="alert"`);
    assert.match(source, /role="status"/, `${page} must announce status with role="status"`);
  }
});

test('sandbox styles honor reduced motion and expose visible focus', async () => {
  const source = await read('src/sandbox/styles.css');
  assert.match(source, /@media \(prefers-reduced-motion: reduce\)/, 'reduced-motion media query must exist');
  assert.match(source, /:focus-visible/, 'focus-visible outlines must exist');
  assert.match(source, /\.skip-link/, 'skip link must exist');
});
