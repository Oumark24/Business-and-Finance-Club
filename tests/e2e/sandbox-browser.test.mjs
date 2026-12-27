import assert from 'node:assert/strict';
import test from 'node:test';

import { chromium } from '@playwright/test';

import {
  E2E_SCHOOL_CODE,
  createSandboxBrowserHarness,
  readOutbox
} from './sandbox-browser-harness.mjs';

const PASSWORD = 'BrowserPassword123!';

async function installTurnstileBrowserDouble(page) {
  // The real registration form loads Cloudflare's script and sends the token
  // to the Worker. Only the browser script and the Worker's outbound verifier
  // are doubled; the server still performs its real form verification request.
  await page.route(/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        globalThis.turnstile = {
          render(container, options) {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = 'cf-turnstile-response';
            input.value = 'valid-e2e-token';
            container.appendChild(input);
            if (options.callback) options.callback('valid-e2e-token');
          },
          getResponse() { return 'valid-e2e-token'; }
        };
      `
    });
  });
}

async function clickDestination(page, route) {
  await page.locator(`a[href="#/${route}"]:visible`).first().click();
}

async function assertNoPageOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  assert.ok(
    dimensions.scrollWidth <= dimensions.innerWidth + 1,
    `${label} overflows horizontally: ${JSON.stringify(dimensions)}`
  );
}

test('real browser member journey persists the assigned resident financial life', { timeout: 300000 }, async (t) => {
  const harness = await createSandboxBrowserHarness(t);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('/api/sandbox/')) console.log(`E2E request ${request.method()} ${request.url()}`);
  });
  page.on('requestfailed', (request) => {
    if (request.url().includes('/api/sandbox/')) console.log(`E2E request failed ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on('response', async (response) => {
    if (!response.url().includes('/api/sandbox/')) return;
    console.log(`E2E response ${response.status()} ${response.url()}`);
    if (response.status() >= 400) {
      const body = await response.text().catch(() => '<unavailable>');
      console.log(`E2E error response ${response.status()} ${response.url()} ${body}`);
    }
  });
  await installTurnstileBrowserDouble(page);
  console.log('E2E step: open registration');

  const username = 'browsermember';
  const email = 'browsermember@example.test';
  await page.goto(`${harness.baseUrl}/sandbox/#/register`);
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="passwordConfirmation"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.getByRole('heading', { name: 'Account created' }).waitFor();
  console.log('E2E step: registration created');

  const messages = await readOutbox(harness.baseUrl, harness.outboxToken);
  const verificationMessage = messages.filter((message) => message.to === email).at(-1);
  assert.ok(verificationMessage, 'registration must send a verification email');
  const tokenMatch = verificationMessage.text.match(/verify-email\?token=([A-Za-z0-9_-]+)/);
  assert.ok(tokenMatch, 'verification email must contain a usable link');
  await page.goto(`${harness.baseUrl}/sandbox/verify-email?token=${tokenMatch[1]}`);
  await page.getByText('Your email address is verified. You can now sign in.').waitFor();
  console.log('E2E step: email verified');

  await page.goto(`${harness.baseUrl}/sandbox/#/login`);
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.getByText('School access code', { exact: true }).waitFor();
  const memberBeforeJoin = await page.evaluate(async () => {
    const response = await fetch('/api/sandbox/auth/me');
    return response.json();
  });
  assert.equal(memberBeforeJoin.member.membershipStatus, 'none', 'registration must not auto-enroll');
  console.log('E2E step: signed in without school membership');

  await page.locator('input[name="schoolCode"]').fill(E2E_SCHOOL_CODE);
  const joinForm = page.locator('form').filter({ has: page.locator('input[name="schoolCode"]') });
  const joinFormState = await joinForm.evaluate((form) => ({
    valid: form.checkValidity(),
    buttonDisabled: form.querySelector('button[type="submit"]')?.disabled,
    value: form.querySelector('input[name="schoolCode"]')?.value,
    inputValid: form.querySelector('input[name="schoolCode"]')?.checkValidity(),
    pattern: form.querySelector('input[name="schoolCode"]')?.pattern
  }));
  assert.equal(joinFormState.pattern, '[0-9]+', 'the compiled school-code pattern must preserve digit validation');
  assert.ok(joinFormState.valid && joinFormState.inputValid && !joinFormState.buttonDisabled, `Join form is not submittable: ${JSON.stringify(joinFormState)}`);
  console.log(`E2E step: join form valid ${JSON.stringify(joinFormState)}`);
  const joinResponsePromise = page.waitForResponse((response) => response.url().includes('/api/sandbox/auth/join-school'), { timeout: 10000 });
  await page.getByRole('button', { name: 'Join school', exact: true }).click();
  const joinResponse = await joinResponsePromise;
  const joinBody = await joinResponse.text();
  assert.equal(joinResponse.status(), 200, `school join failed: ${joinResponse.status()} ${joinBody}`);
  console.log(`E2E step: join response ${joinResponse.status()} ${joinBody}`);
  await page.locator('input[autocomplete="nickname"]').waitFor({ timeout: 10000 }).catch(async (error) => {
    throw new Error(`Onboarding did not render after join: ${await page.locator('body').innerText()}; page errors: ${pageErrors.join('; ')}; ${error.message}`);
  });
  await page.locator('input[autocomplete="nickname"]').fill('Browser Resident');
  await page.locator('select').first().selectOption('earner');
  await page.getByRole('button', { name: 'Save path and preview' }).click();
  const allocationResponsePromise = page.waitForResponse((response) => response.url().includes('/api/sandbox/onboarding/starting-allocation'));
  await page.getByRole('button', { name: 'Receive starting Orbs' }).click();
  const allocationResponse = await allocationResponsePromise;
  const allocationBody = await allocationResponse.text();
  if (allocationResponse.status() !== 200) {
    const periods = await harness.db.all('SELECT id, starts_on, ends_on FROM academic_periods WHERE season_id = ?', [harness.season.id]);
    const calendar = await harness.db.get(`SELECT COUNT(*) AS rows,
      SUM(CASE WHEN is_session = 1 THEN 1 ELSE 0 END) AS sessions,
      MIN(date) AS first_date, MAX(date) AS last_date
      FROM school_calendar_days WHERE season_id = ?`, [harness.season.id]);
    const assignments = await harness.db.all('SELECT id, resident_id, academic_period_id, school_session_days, status, assigned_at FROM resident_assignments WHERE season_id = ?', [harness.season.id]);
    const periodLinks = await harness.db.all('SELECT academic_period_id, COUNT(*) AS rows FROM school_calendar_days WHERE season_id = ? GROUP BY academic_period_id', [harness.season.id]);
    const period = periods[0];
    const allocationCounts = period ? {
      total: await harness.db.get(`SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = ? AND is_session = 1 AND date >= ? AND date <= ? AND (academic_period_id IS NULL OR academic_period_id = ?)`, [harness.season.id, period.starts_on, period.ends_on, period.id]),
      available: await harness.db.get(`SELECT COUNT(*) AS n FROM school_calendar_days WHERE season_id = ? AND is_session = 1 AND date >= ? AND date <= ? AND (academic_period_id IS NULL OR academic_period_id = ?)`, [harness.season.id, '2026-12-27', period.ends_on, period.id])
    } : null;
    console.log(`E2E allocation diagnostics ${JSON.stringify({ periods, calendar, periodLinks, allocationCounts, assignments, allocationBody })}`);
  }
  assert.equal(allocationResponse.status(), 200, `starting allocation failed: ${allocationResponse.status()} ${allocationBody}`);
  const dayReviewResponsePromise = page.waitForResponse((response) => response.url().includes('/api/sandbox/onboarding/day-review'));
  await page.getByRole('button', { name: 'Complete guided day review' }).click();
  const dayReviewResponse = await dayReviewResponsePromise;
  assert.equal(dayReviewResponse.status(), 200, `day review failed: ${dayReviewResponse.status()} ${await dayReviewResponse.text()}`);
  await page.getByText('Your cash', { exact: true }).waitFor();
  console.log('E2E step: onboarding complete and Home loaded');
  assert.match(await page.locator('body').innerText(), /Available cash · derived from the immutable ledger/);

  await clickDestination(page, 'finances');
  const savings = page.locator('section[aria-labelledby="savings-heading"]');
  await savings.getByRole('heading', { name: 'Savings & goals' }).waitFor();
  await savings.locator('input[type="number"]').first().fill('10');
  await savings.getByRole('button', { name: 'Move funds' }).click();
  await savings.getByText('Savings transfer posted.').waitFor();
  await page.reload();
  await savings.getByRole('heading', { name: 'Savings & goals' }).waitFor();
  await savings.getByText('Simulated savings transfer', { exact: false }).first().waitFor();
  await savings.getByText('General savings', { exact: false }).first().waitFor();
  assert.match(await savings.innerText(), /General savings[\s\S]*\+10 Orbs/);

  await clickDestination(page, 'market');
  await page.getByRole('heading', { name: 'Business', exact: true }).waitFor();
  await clickDestination(page, 'economy');
  await page.getByRole('heading', { name: 'The Economy', exact: true }).waitFor();
  await clickDestination(page, 'profile');
  await page.getByRole('heading', { name: 'My Profile', exact: true }).waitFor();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.getByText('Your cash', { exact: true }).waitFor();
  await clickDestination(page, 'finances');
  const savingsAfterSignIn = page.locator('section[aria-labelledby="savings-heading"]');
  await savingsAfterSignIn.getByText('Simulated savings transfer', { exact: false }).first().waitFor();
  await savingsAfterSignIn.getByText('General savings', { exact: false }).first().waitFor();
  assert.match(await savingsAfterSignIn.innerText(), /General savings[\s\S]*\+10 Orbs/);

  // Check the real rendered layouts at the required narrow and desktop widths.
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['overview', 'finances', 'market', 'economy', 'profile']) {
      await page.goto(`${harness.baseUrl}/sandbox/#/${route}`);
      await page.locator('#portal-view').waitFor();
      await assertNoPageOverflow(page, `${route} at ${width}px`);
    }
  }
  assert.deepEqual(pageErrors, [], `browser page errors: ${pageErrors.join('; ')}`);
});
