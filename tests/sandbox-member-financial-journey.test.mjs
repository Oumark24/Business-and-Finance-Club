import assert from 'node:assert/strict';
import test from 'node:test';

import {
  callApi,
  createAuthContext,
  latestOutboxToken,
  loginAs,
  sessionCookieFrom
} from './sandbox-auth-test-helpers.mjs';
import { provisionAcademicPeriod } from './sandbox-academic-fixtures.mjs';

const NEW_MEMBER = {
  username: 'financial-journey-member',
  email: 'financial-journey-member@test.local',
  password: 'JourneyPassword123!',
  passwordConfirmation: 'JourneyPassword123!'
};

async function registerVerifyAndLogin(env) {
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST', body: NEW_MEMBER
  });
  assert.equal(registration.status, 201, JSON.stringify(registration.body));
  const verification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST', body: { token: latestOutboxToken(env, NEW_MEMBER.email) }
  });
  assert.equal(verification.status, 200);
  const login = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST', body: { identifier: NEW_MEMBER.username, password: NEW_MEMBER.password }
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return {
    memberId: registration.body.memberId,
    cookie: sessionCookieFrom(login.setCookie)
  };
}

async function balance(db, residentId, code) {
  const account = await db.get(
    "SELECT id FROM accounts WHERE season_id = 'season-1' AND owner_type = 'member' AND owner_id = ? AND code = ?",
    [residentId, code]
  );
  if (!account) return 0;
  const row = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [account.id]);
  return row ? row.debit_total - row.credit_total : 0;
}

test('registered member completes resident onboarding and a persistent savings workflow', async (t) => {
  const { db, env } = await createAuthContext(t, { full: true });
  provisionAcademicPeriod(db, { periodId: 'period-journey', startsOn: '2020-01-01', endsOn: '2099-12-31' });
  const { memberId, cookie } = await registerVerifyAndLogin(env);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM memberships WHERE member_id = ?', [memberId])).n, 0);

  const joined = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '123456', role: 'admin' }
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.membership.role, 'member');

  const alias = await callApi(env, '/api/sandbox/onboarding/alias-path', {
    method: 'POST', cookie, body: { alias: 'Journey Resident', path: 'earner' }
  });
  assert.equal(alias.status, 200, JSON.stringify(alias.body));
  const allocation = await callApi(env, '/api/sandbox/onboarding/starting-allocation', {
    method: 'POST', cookie, body: {}
  });
  assert.equal(allocation.status, 200, JSON.stringify(allocation.body));
  const residentId = allocation.body.residentAssignment?.residentId;
  assert.ok(residentId, 'starting allocation assigns an economic resident');
  const review = await callApi(env, '/api/sandbox/onboarding/day-review', {
    method: 'POST', cookie, body: {}
  });
  assert.equal(review.status, 200, JSON.stringify(review.body));

  const assignment = await callApi(env, '/api/sandbox/residents/assignment', { cookie });
  assert.equal(assignment.status, 200, JSON.stringify(assignment.body));
  assert.equal(assignment.body.assignment.resident.residentId, residentId);
  assert.equal(assignment.body.assignment.resident.availableCash, 50000);

  const finances = await callApi(env, '/api/sandbox/finances?owner=active', { cookie });
  assert.equal(finances.status, 200, JSON.stringify(finances.body));
  assert.equal(finances.body.ownerId, residentId);
  assert.equal(finances.body.subjectResidentId, residentId);
  assert.equal(finances.body.moneyScale, 100);

  const transferred = await callApi(env, '/api/sandbox/finances/savings/transfer', {
    method: 'POST', cookie,
    body: { direction: 'wallet_to_savings', amount: 10, idempotencyKey: 'journey-save-1' }
  });
  assert.equal(transferred.status, 201, JSON.stringify(transferred.body));
  assert.equal(await balance(db, residentId, 'resident-cash'), 49000);
  assert.equal(await balance(db, residentId, 'savings-cash'), 1000);

  const entry = await db.get("SELECT * FROM journal_entries WHERE idempotency_key LIKE '%journey-save-1%'");
  assert.ok(entry);
  const lines = await db.all('SELECT account_id, debit, credit FROM journal_lines WHERE entry_id = ?', [entry.id]);
  assert.equal(lines.reduce((sum, line) => sum + line.debit, 0), 1000);
  assert.equal(lines.reduce((sum, line) => sum + line.credit, 0), 1000);
  const journalCount = (await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n;

  const duplicate = await callApi(env, '/api/sandbox/finances/savings/transfer', {
    method: 'POST', cookie,
    body: { direction: 'wallet_to_savings', amount: 10, idempotencyKey: 'journey-save-1' }
  });
  assert.equal(duplicate.status, 200, JSON.stringify(duplicate.body));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM journal_entries')).n, journalCount);
  assert.equal(await balance(db, residentId, 'resident-cash'), 49000);
  assert.equal(await balance(db, residentId, 'savings-cash'), 1000);

  const reread = await callApi(env, '/api/sandbox/finances?owner=active', { cookie });
  assert.equal(reread.status, 200);
  assert.equal(reread.body.ownerId, residentId);
  const aliceCookie = await loginAs(env, 'alice', 'AlicePassword123!');
  const privateRead = await callApi(env, `/api/sandbox/finances?owner=${residentId}`, { cookie: aliceCookie });
  assert.equal(privateRead.status, 403);
});
