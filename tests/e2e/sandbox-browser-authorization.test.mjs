import assert from 'node:assert/strict';
import test from 'node:test';

import { chromium } from '@playwright/test';

import { hashPassword } from '../../src/sandbox/server/passwords.js';
import {
  completeAliasPath,
  completeDayReview,
  completeStartingAllocation
} from '../../src/sandbox/server/onboarding-service.js';
import { createVenture } from '../../src/sandbox/server/venture-service.js';
import {
  E2E_SEASON_ID,
  createSandboxBrowserHarness
} from './sandbox-browser-harness.mjs';

const PASSWORD = 'BrowserPassword123!';
const OTHER_SEASON_ID = 'season-browser-other';
const OTHER_SCHOOL_ID = 'school-browser-other';

async function seedMember(db, { id, username, role = 'member', seasonId = E2E_SEASON_ID, schoolId, now }) {
  const passwordHash = await hashPassword(PASSWORD, { PASSWORD_ITERATIONS: '10000' });
  await db.batch([
    {
      sql: `INSERT INTO members
              (id, alias, username, email, password_hash, email_verified_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [id, username, username, `${username}@example.test`, passwordHash, now, now]
    },
    {
      sql: `INSERT INTO memberships (id, member_id, season_id, school_id, role, status)
            VALUES (?, ?, ?, ?, ?, 'active')`,
      params: [`membership:${id}:${seasonId}`, id, seasonId, schoolId, role]
    }
  ]);
  return { id, alias: username, role, seasonId };
}

async function onboard(harness, actor, occurredAt) {
  const env = {
    DB: harness.db,
    SANDBOX_SEASON_ID: E2E_SEASON_ID,
    SANDBOX_RUNTIME: 'test',
    ENVIRONMENT: 'test'
  };
  await completeAliasPath({
    db: harness.db, env, actor, alias: actor.alias, path: 'earner', occurredAt
  });
  await completeStartingAllocation({ db: harness.db, env, actor, occurredAt });
  await completeDayReview({ db: harness.db, env, actor, occurredAt });
}

async function activeResidentId(db, memberId) {
  const row = await db.get(
    "SELECT resident_id FROM resident_assignments WHERE season_id = ? AND member_id = ? AND status = 'active'",
    [E2E_SEASON_ID, memberId]
  );
  assert.ok(row?.resident_id, `missing active resident for ${memberId}`);
  return row.resident_id;
}

test('real browser sessions enforce member, business, leadership, and school authorization', { timeout: 300000 }, async (t) => {
  const harness = await createSandboxBrowserHarness(t);
  const now = `${harness.calendar.input.retrievedOn}T12:00:00.000Z`;
  const schoolId = harness.season.school_id;

  // A second school/economy makes cross-tenant requests observable without
  // touching any production or shared development data.
  await harness.db.batch([
    {
      sql: `INSERT INTO schools (id, name, access_code, status, active_economy_id, created_at)
            VALUES (?, ?, ?, 'active', NULL, ?)`,
      params: [OTHER_SCHOOL_ID, 'Other Browser School', '654321', now]
    },
    {
      sql: `INSERT INTO seasons (id, name, status, opening_supply, created_at, school_id)
            VALUES (?, ?, 'active', 0, ?, ?)`,
      params: [OTHER_SEASON_ID, 'Other Browser Economy', now, OTHER_SCHOOL_ID]
    },
    {
      sql: 'UPDATE schools SET active_economy_id = ? WHERE id = ?',
      params: [OTHER_SEASON_ID, OTHER_SCHOOL_ID]
    }
  ]);

  const ordinary = await seedMember(harness.db, {
    id: 'e2e-auth-ordinary', username: 'e2eordinary', schoolId, now
  });
  const owner = await seedMember(harness.db, {
    id: 'e2e-auth-owner', username: 'e2eowner', schoolId, now
  });
  const employee = await seedMember(harness.db, {
    id: 'e2e-auth-employee', username: 'e2eemployee', schoolId, now
  });
  const steward = await seedMember(harness.db, {
    id: 'e2e-auth-steward', username: 'e2esteward', role: 'steward', schoolId, now
  });
  const teacher = await seedMember(harness.db, {
    id: 'e2e-auth-teacher', username: 'e2eteacher', role: 'teacher', schoolId, now
  });
  const outsider = await seedMember(harness.db, {
    id: 'e2e-auth-outsider', username: 'e2eoutsider', seasonId: OTHER_SEASON_ID,
    schoolId: OTHER_SCHOOL_ID, now
  });

  for (const actor of [ordinary, owner, employee, steward, teacher]) {
    await onboard(harness, actor, now);
  }
  const ordinaryResidentId = await activeResidentId(harness.db, ordinary.id);
  const ownerResidentId = await activeResidentId(harness.db, owner.id);

  const created = await createVenture({
    db: harness.db,
    actor: owner,
    input: {
      seasonId: E2E_SEASON_ID,
      name: 'Browser Authorization Cafe',
      sector: 'food',
      borough: 'manhattan',
      offer: 'Coffee',
      price: 10.5,
      unitCost: 2.25,
      operatingCosts: 1,
      status: 'active'
    },
    idempotencyKey: 'e2e-authorization-venture',
    occurredAt: now
  });
  const ventureId = created.ventureId;

  const browser = await chromium.launch({ headless: true });
  const contexts = [];
  t.after(async () => {
    for (const context of contexts) await context.close();
    await browser.close();
  });

  async function login(actor) {
    const context = await browser.newContext();
    contexts.push(context);
    const response = await context.request.post(`${harness.baseUrl}/api/sandbox/auth/login`, {
      data: { identifier: actor.alias, password: PASSWORD },
      headers: { Origin: harness.baseUrl }
    });
    const text = await response.text();
    assert.equal(response.status(), 200, `login failed for ${actor.alias}: ${response.status()} ${text}`);
    return context;
  }

  async function call(context, method, path, body = null, headers = {}) {
    const response = await context.request.fetch(`${harness.baseUrl}${path}`, {
      method,
      headers: { Origin: harness.baseUrl, ...headers },
      ...(body === null ? {} : { data: body })
    });
    const text = await response.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch { payload = text; }
    return { status: response.status(), body: payload };
  }

  const ordinaryContext = await login(ordinary);
  const ownerContext = await login(owner);
  const employeeContext = await login(employee);
  const stewardContext = await login(steward);
  const teacherContext = await login(teacher);
  const outsiderContext = await login(outsider);

  const ownFinances = await call(ordinaryContext, 'GET', '/api/sandbox/finances?owner=active');
  assert.equal(ownFinances.status, 200, JSON.stringify(ownFinances.body));
  assert.equal(ownFinances.body.subjectResidentId, ordinaryResidentId);

  const otherFinances = await call(
    ordinaryContext, 'GET', `/api/sandbox/finances?owner=${encodeURIComponent(ownerResidentId)}`
  );
  assert.equal(otherFinances.status, 403, JSON.stringify(otherFinances.body));
  const spoofedOwner = await call(
    ordinaryContext, 'GET', `/api/sandbox/finances?owner=${encodeURIComponent(owner.id)}`
  );
  assert.equal(spoofedOwner.status, 403, JSON.stringify(spoofedOwner.body));

  const escalation = await call(
    ordinaryContext, 'POST', `/api/sandbox/admin/members/${ordinary.id}/role`, { role: 'admin' }
  );
  assert.equal(escalation.status, 403, JSON.stringify(escalation.body));
  assert.equal((await harness.db.get('SELECT role FROM memberships WHERE member_id = ? AND season_id = ?', [ordinary.id, E2E_SEASON_ID])).role, 'member');

  const ownerTerms = await call(ownerContext, 'POST', `/api/sandbox/ventures/${ventureId}/terms`, {
    offer: 'Updated coffee', price: 12.25, unitCost: 2.5, operatingCosts: 1,
    idempotencyKey: 'e2e-owner-terms'
  });
  assert.equal(ownerTerms.status, 200, JSON.stringify(ownerTerms.body));

  const hired = await call(ownerContext, 'POST', `/api/sandbox/ventures/${ventureId}/employees`, {
    memberId: employee.id, wage: 2.5, idempotencyKey: 'e2e-hire-employee'
  });
  assert.equal(hired.status, 201, JSON.stringify(hired.body));

  const employeeTerms = await call(employeeContext, 'POST', `/api/sandbox/ventures/${ventureId}/terms`, {
    price: 1, idempotencyKey: 'e2e-employee-terms-denied'
  });
  assert.equal(employeeTerms.status, 403, JSON.stringify(employeeTerms.body));
  const ordinaryTerms = await call(ordinaryContext, 'POST', `/api/sandbox/ventures/${ventureId}/terms`, {
    price: 1, idempotencyKey: 'e2e-ordinary-terms-denied'
  });
  assert.equal(ordinaryTerms.status, 403, JSON.stringify(ordinaryTerms.body));

  for (const [label, context] of [['steward', stewardContext], ['teacher', teacherContext]]) {
    const overview = await call(context, 'GET', '/api/sandbox/steward/overview');
    assert.equal(overview.status, 200, `${label} aggregate overview: ${JSON.stringify(overview.body)}`);
    const privateFinances = await call(
      context, 'GET', `/api/sandbox/finances?owner=${encodeURIComponent(ownerResidentId)}`
    );
    assert.equal(privateFinances.status, 403, `${label} private finances: ${JSON.stringify(privateFinances.body)}`);
  }

  const crossSchool = await call(
    outsiderContext, 'GET', '/api/sandbox/finances?owner=active', null,
    { 'x-sandbox-season-id': E2E_SEASON_ID }
  );
  assert.equal(crossSchool.status, 403, JSON.stringify(crossSchool.body));
  const crossSchoolWrite = await call(
    ordinaryContext, 'POST', `/api/sandbox/ventures/${ventureId}/terms`,
    { price: 1, idempotencyKey: 'e2e-cross-school-denied' },
    { 'x-sandbox-season-id': OTHER_SEASON_ID }
  );
  assert.equal(crossSchoolWrite.status, 403, JSON.stringify(crossSchoolWrite.body));

  // Confirm the ordinary role also reaches the real rendered Home experience
  // with its own HttpOnly session, not just the API fixture.
  const page = await ordinaryContext.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${harness.baseUrl}/sandbox/#/overview`);
  await page.getByText('Your cash', { exact: true }).waitFor();
  assert.deepEqual(pageErrors, [], `authorization browser page errors: ${pageErrors.join('; ')}`);
  await page.close();
});
