import assert from 'node:assert/strict';
import test from 'node:test';

import {
  callApi,
  createAuthContext,
  lastOutboxMessage,
  latestOutboxToken,
  loginAs
} from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };
const NEW_PASSWORD = 'AliceRecoveredPassword456!';

test('member-initiated recovery emails a single-use reset link; member chooses the new password', async (t) => {
  const { env } = await createAuthContext(t);
  const forgot = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  assert.equal(forgot.status, 200);
  assert.match(forgot.body.message, /If the account exists/);

  const message = lastOutboxMessage(env, 'alice@test.local');
  assert.match(message.subject, /Reset/);
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');

  const reset = await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.reset, true);

  const oldLogin = await callApi(env, '/api/sandbox/auth/login', { method: 'POST', body: ALICE });
  assert.equal(oldLogin.status, 401, 'old password must stop working');
  const newLogin = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'alice', password: NEW_PASSWORD }
  });
  assert.equal(newLogin.status, 200);
});

test('reset token cannot be reused', async (t) => {
  const { env } = await createAuthContext(t);
  await callApi(env, '/api/sandbox/auth/forgot-password', { method: 'POST', body: { identifier: 'alice' } });
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');
  const body = { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };
  const first = await callApi(env, '/api/sandbox/auth/reset-password', { method: 'POST', body });
  assert.equal(first.status, 200);
  const reuse = await callApi(env, '/api/sandbox/auth/reset-password', { method: 'POST', body });
  assert.equal(reuse.status, 400);
  assert.equal(reuse.body.error, 'invalid_or_expired_token');
});

test('invalid and expired reset tokens are rejected', async (t) => {
  const { db, env } = await createAuthContext(t);
  const invalid = await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token: 'bogus', newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  assert.equal(invalid.status, 400);

  await callApi(env, '/api/sandbox/auth/forgot-password', { method: 'POST', body: { identifier: 'alice' } });
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');
  db.sqlite.exec("UPDATE password_resets SET expires_at = '2020-01-01T00:00:00.000Z'");
  const expired = await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  assert.equal(expired.status, 400);
  assert.equal(expired.body.error, 'invalid_or_expired_token');
});

test('a reset token only affects its own account', async (t) => {
  const { env } = await createAuthContext(t);
  await callApi(env, '/api/sandbox/auth/forgot-password', { method: 'POST', body: { identifier: 'alice' } });
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');
  await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  // Bob's password is untouched.
  const bobLogin = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'bob', password: 'BobPassword12345!' }
  });
  assert.equal(bobLogin.status, 200);
});

test('password reset invalidates all existing sessions', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  await callApi(env, '/api/sandbox/auth/forgot-password', { method: 'POST', body: { identifier: 'alice' } });
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');
  // Reset without a session cookie: every session must be revoked.
  const reset = await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  assert.equal(reset.status, 200);
  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 401);
});

test('forgot-password response is generic and does not enumerate accounts', async (t) => {
  const { env } = await createAuthContext(t);
  const known = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  const unknown = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'ghost@test.local' }
  });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.body, unknown.body);
});

test('recovery fails closed (503 email_not_configured) when no email provider is configured', async (t) => {
  const { env } = await createAuthContext(t);
  delete env.EMAIL_PROVIDER;
  const result = await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'email_not_configured');
  assert.ok(result.body.emailSetup.length > 0, 'setup instructions must be provided');
});

test('admin-initiated recovery emails the member; admin never sees or sets the password', async (t) => {
  const { db, env } = await createAuthContext(t);
  const adminCookie = await loginAs(env, 'admin', 'AdminPassword123!');

  const initiate = await callApi(env, '/api/sandbox/admin/members/member-alice/password-reset', {
    method: 'POST',
    cookie: adminCookie
  });
  assert.equal(initiate.status, 200);
  const responseText = JSON.stringify(initiate.body);
  assert.ok(!responseText.includes('pbkdf2$'), 'admin response must never contain a password hash');
  assert.ok(!('password' in initiate.body) && !('newPassword' in initiate.body));

  // The member receives the email and chooses their own password.
  const message = lastOutboxMessage(env, 'alice@test.local');
  assert.match(message.subject, /administrator/);
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');

  const reset = await callApi(env, '/api/sandbox/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  });
  assert.equal(reset.status, 200);

  const hash = db.get('SELECT password_hash FROM members WHERE id = ?', ['member-alice']);
  assert.ok(hash.password_hash.startsWith('pbkdf2$sha256$'));
  assert.ok(!JSON.stringify(hash).includes(NEW_PASSWORD));

  // The reset was recorded as admin-initiated in the DB (not exposed via API).
  const record = db.get("SELECT * FROM password_resets WHERE requested_by = 'admin'");
  assert.ok(record, 'expected an admin-initiated reset row');
  assert.equal(record.requested_by_admin_id, 'member-admin');

  // Audit event recorded.
  const audit = db.get("SELECT * FROM admin_audit_events WHERE action = 'password_reset_initiated'");
  assert.ok(audit, 'expected an audit event');
});

test('non-admin cannot initiate an admin password reset', async (t) => {
  const { env } = await createAuthContext(t);
  const memberCookie = await loginAs(env, 'alice', ALICE.password);
  const result = await callApi(env, '/api/sandbox/admin/members/member-bob/password-reset', {
    method: 'POST',
    cookie: memberCookie
  });
  assert.equal(result.status, 403);
});
