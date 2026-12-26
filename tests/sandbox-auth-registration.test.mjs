import assert from 'node:assert/strict';
import test from 'node:test';

import {
  callApi,
  createAuthContext,
  lastOutboxMessage,
  latestOutboxToken
} from './sandbox-auth-test-helpers.mjs';

const NEW_MEMBER = {
  username: 'newmember',
  email: 'newmember@test.local',
  password: 'NewMemberPassword123!',
  passwordConfirmation: 'NewMemberPassword123!'
};

test('successful registration creates an account without school membership and sends verification email', async (t) => {
  const { db, env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: { ...NEW_MEMBER, role: 'admin' } // client role injection must be ignored
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.role, 'member');
  assert.equal(result.body.emailVerified, false);
  assert.equal(result.body.emailSent, true);

  const member = db.get('SELECT * FROM members WHERE id = ?', [result.body.memberId]);
  assert.equal(member.username, 'newmember');
  assert.equal(member.email, 'newmember@test.local');
  assert.equal(member.email_verified_at, null);
  assert.ok(member.password_hash.startsWith('pbkdf2$sha256$'));
  assert.ok(!member.password_hash.includes(NEW_MEMBER.password), 'password must never be stored in plaintext');

  const memberships = db.all('SELECT * FROM memberships WHERE member_id = ?', [result.body.memberId]);
  assert.equal(memberships.length, 0, 'registration must not create a school membership');
  assert.equal(result.body.membershipRequired, true);
  assert.equal(result.body.membershipStatus, 'none');

  const message = lastOutboxMessage(env, 'newmember@test.local');
  assert.match(message.subject, /Verify/);
});

test('duplicate username and duplicate email are rejected with 409', async (t) => {
  const { env } = await createAuthContext(t);
  const dupUsername = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: { ...NEW_MEMBER, username: 'Alice', email: 'unique@test.local' }
  });
  assert.equal(dupUsername.status, 409);
  assert.equal(dupUsername.body.field, 'username');

  const dupEmail = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: { ...NEW_MEMBER, username: 'uniqueuser', email: 'Alice@TEST.local' }
  });
  assert.equal(dupEmail.status, 409);
  assert.equal(dupEmail.body.field, 'email');
});

test('invalid input is rejected: bad username, bad email, short password, mismatched confirmation', async (t) => {
  const { env } = await createAuthContext(t);
  const cases = [
    { ...NEW_MEMBER, username: 'ab' },
    { ...NEW_MEMBER, username: 'has spaces!' },
    { ...NEW_MEMBER, email: 'not-an-email' },
    { ...NEW_MEMBER, password: 'short', passwordConfirmation: 'short' },
    { ...NEW_MEMBER, passwordConfirmation: 'DifferentPassword123!' }
  ];
  for (const body of cases) {
    const result = await callApi(env, '/api/sandbox/auth/register', { method: 'POST', body });
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body.error, 'validation_failed');
  }
});

test('unverified email cannot log in until verified; verify-email token is single-use', async (t) => {
  const { env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: NEW_MEMBER
  });
  assert.equal(registration.status, 201);

  const loginBefore = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'newmember', password: NEW_MEMBER.password }
  });
  assert.equal(loginBefore.status, 403);
  assert.equal(loginBefore.body.error, 'email_not_verified');

  const token = latestOutboxToken(env, 'newmember@test.local');
  const verify = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token }
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.verified, true);

  const reuse = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token }
  });
  assert.equal(reuse.status, 400);
  assert.equal(reuse.body.error, 'invalid_or_expired_token');

  const loginAfter = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: 'newmember', password: NEW_MEMBER.password }
  });
  assert.equal(loginAfter.status, 200);
  assert.ok(loginAfter.setCookie.includes('sb_session='));
  assert.match(loginAfter.setCookie, /HttpOnly/);
});

test('invalid verification token is rejected', async (t) => {
  const { env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: 'not-a-real-token' }
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_or_expired_token');
});

test('repeated registration with the same Idempotency-Key does not duplicate the member', async (t) => {
  const { db, env } = await createAuthContext(t);
  const first = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { 'idempotency-key': 'registration-attempt-1' },
    body: NEW_MEMBER
  });
  assert.equal(first.status, 201);

  const second = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { 'idempotency-key': 'registration-attempt-1' },
    body: NEW_MEMBER
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(second.body.memberId, first.body.memberId);

  const count = db.get("SELECT COUNT(*) AS n FROM members WHERE username = 'newmember'");
  assert.equal(count.n, 1);
});

test('registration does not require an active season or create a membership', async (t) => {
  const { db, env } = await createAuthContext(t);
  db.sqlite.exec("UPDATE seasons SET status = 'closed' WHERE id = 'season-1'");
  const result = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: NEW_MEMBER
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.membershipRequired, true);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM memberships WHERE member_id = ?', [result.body.memberId]).n, 0);
});

test('resend-verification sends a fresh token and invalidates the previous one', async (t) => {
  const { env } = await createAuthContext(t);
  await callApi(env, '/api/sandbox/auth/register', { method: 'POST', body: NEW_MEMBER });
  const firstToken = latestOutboxToken(env, 'newmember@test.local');

  const resend = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'newmember' }
  });
  assert.equal(resend.status, 200);
  const secondToken = latestOutboxToken(env, 'newmember@test.local');
  assert.notEqual(secondToken, firstToken);

  const oldUsed = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: firstToken }
  });
  assert.equal(oldUsed.status, 400);

  const fresh = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: secondToken }
  });
  assert.equal(fresh.status, 200);
});

test('resend-verification response is generic for unknown identifiers', async (t) => {
  const { env } = await createAuthContext(t);
  const result = await callApi(env, '/api/sandbox/auth/resend-verification', {
    method: 'POST',
    body: { identifier: 'nobody@test.local' }
  });
  assert.equal(result.status, 200);
  assert.equal(env.EMAIL_OUTBOX.length, 0);
});
