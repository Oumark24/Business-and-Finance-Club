import assert from 'node:assert/strict';
import test from 'node:test';

import {
  callApi,
  createAuthContext,
  loginAs,
  sessionCookieFrom
} from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };

test('login with correct credentials creates an HttpOnly session cookie and /me returns the member', async (t) => {
  const { env } = await createAuthContext(t);
  const login = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(login.status, 200);
  assert.equal(login.body.member.username, 'alice');
  assert.equal(login.body.member.role, 'member');
  assert.match(login.setCookie, /sb_session=/);
  assert.match(login.setCookie, /HttpOnly/);
  assert.match(login.setCookie, /SameSite=Lax/);

  const cookie = sessionCookieFrom(login.setCookie);
  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.body.member.id, 'member-alice');
  assert.equal(me.body.member.alias, 'Alice Alias');
  assert.equal(me.body.member.emailVerified, true);
});

test('login works with email address as identifier', async (t) => {
  const { env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'Alice@TEST.local', password: ALICE.password }
  });
  assert.equal(result.status, 200);
});

test('wrong password and unknown username return the same generic 401 (no enumeration)', async (t) => {
  const { env } = await createAuthContext(t);
  const wrongPassword = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'alice', password: 'WrongPassword123!' }
  });
  const unknown = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'nosuchuser', password: 'WhateverPassword1!' }
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrongPassword.body, { error: 'invalid_credentials' });
  assert.deepEqual(unknown.body, { error: 'invalid_credentials' });
});

test('/me without a session is 401; logout revokes the session and clears the cookie', async (t) => {
  const { env } = await createAuthContext(t);
  const anonymous = await callApi(env, '/api/sandbox/auth/me');
  assert.equal(anonymous.status, 401);

  const cookie = await loginAs(env, 'alice', ALICE.password);
  const logout = await callApi(env, '/api/sandbox/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.match(logout.setCookie, /Max-Age=0/);

  const meAfter = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(meAfter.status, 401, 'revoked session must not authenticate');
});

test('expired session is rejected', async (t) => {
  const { db, env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  db.sqlite.exec("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'");
  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 401);
});

test('forged client identity headers cannot authenticate in production runtime', async (t) => {
  const { env } = await createAuthContext(t);
  const forged = await callApi(env, '/api/sandbox/auth/me', {
    headers: { 'x-sandbox-test-user': 'test-member-ada', 'x-user-id': 'member-alice' }
  });
  assert.equal(forged.status, 401);
});

test('brute-force protection: repeated failed logins are rate limited', async (t) => {
  const { env } = await createAuthContext(t);
  let lastStatus = 0;
  for (let i = 0; i < 6; i += 1) {
    const result = await callApi(env, '/api/sandbox/auth/login', {
      method: 'POST',
      body: { identifier: 'alice', password: 'WrongPassword123!' }
    });
    lastStatus = result.status;
  }
  assert.equal(lastStatus, 429, 'expected rate limiting after repeated failures');
});

test('password change requires current password and revokes other sessions', async (t) => {
  const { env } = await createAuthContext(t);
  const cookieA = await loginAs(env, 'alice', ALICE.password);
  const cookieB = await loginAs(env, 'alice', ALICE.password);

  const wrongCurrent = await callApi(env, '/api/sandbox/auth/change-password', {
    method: 'POST',
    cookie: cookieA,
    body: { currentPassword: 'NotThePassword1!', newPassword: 'AliceNewPassword123!', passwordConfirmation: 'AliceNewPassword123!' }
  });
  assert.equal(wrongCurrent.status, 401);

  const changed = await callApi(env, '/api/sandbox/auth/change-password', {
    method: 'POST',
    cookie: cookieA,
    body: { currentPassword: ALICE.password, newPassword: 'AliceNewPassword123!', passwordConfirmation: 'AliceNewPassword123!' }
  });
  assert.equal(changed.status, 200);

  // Current session survives; the other session was revoked.
  const meCurrent = await callApi(env, '/api/sandbox/auth/me', { cookie: cookieA });
  assert.equal(meCurrent.status, 200);
  const meOther = await callApi(env, '/api/sandbox/auth/me', { cookie: cookieB });
  assert.equal(meOther.status, 401);

  // Old password no longer works; new password does.
  const oldLogin = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(oldLogin.status, 401);
  const newLogin = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'alice', password: 'AliceNewPassword123!' }
  });
  assert.equal(newLogin.status, 200);
});

test('change-password requires authentication', async (t) => {
  const { env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/change-password', {
    method: 'POST',
    body: { currentPassword: 'x', newPassword: 'Y'.repeat(12), passwordConfirmation: 'Y'.repeat(12) }
  });
  assert.equal(result.status, 401);
});

test('suspended member cannot log in and existing sessions are rejected', async (t) => {
  const { db, env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  db.sqlite.exec("UPDATE memberships SET status = 'suspended' WHERE member_id = 'member-alice'");

  const login = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(login.status, 403);
  assert.equal(login.body.error, 'account_suspended');

  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 200, '/me still reports status so the client can react');
  assert.equal(me.body.member.membershipStatus, 'suspended');

  const finances = await callApi(env, '/api/sandbox/finances?owner=member-alice', { cookie });
  assert.equal(finances.status, 403);
  assert.equal(finances.body.error, 'account_suspended');
});
