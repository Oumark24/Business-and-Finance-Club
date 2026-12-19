import assert from 'node:assert/strict';
import test from 'node:test';

import { verifyPassword } from '../src/sandbox/server/passwords.js';
import {
  callApi,
  createAuthContext,
  latestOutboxToken,
  loginAs
} from './sandbox-auth-test-helpers.mjs';

// Force two requests to complete their initial token read before either can
// continue to the write batch. This makes the race deterministic rather than
// relying on scheduler timing.
function barrierOnTokenRead(db, fragment) {
  const originalGet = db.get.bind(db);
  let reads = 0;
  let release;
  const bothRead = new Promise((resolve) => {
    release = resolve;
  });
  db.get = async (sql, params) => {
    const row = await originalGet(sql, params);
    if (sql.includes(fragment)) {
      reads += 1;
      if (reads === 2) release();
      await bothRead;
    }
    return row;
  };
}

test('concurrent password-reset redemption has exactly one winner and revokes sessions', async (t) => {
  const { db, env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', 'AlicePassword123!');
  await callApi(env, '/api/sandbox/auth/forgot-password', {
    method: 'POST',
    body: { identifier: 'alice' }
  });
  const token = latestOutboxToken(env, 'alice@test.local', 'reset-password');
  barrierOnTokenRead(db, 'FROM password_resets WHERE token_hash');

  const firstPassword = 'FirstConcurrentPassword123!';
  const secondPassword = 'SecondConcurrentPassword456!';
  const makeBody = (newPassword) => ({
    token,
    newPassword,
    passwordConfirmation: newPassword
  });
  const results = await Promise.all([
    callApi(env, '/api/sandbox/auth/reset-password', { method: 'POST', body: makeBody(firstPassword) }),
    callApi(env, '/api/sandbox/auth/reset-password', { method: 'POST', body: makeBody(secondPassword) })
  ]);

  assert.deepEqual(results.map((result) => result.status).sort(), [200, 400]);
  const member = await db.get('SELECT password_hash FROM members WHERE id = ?', ['member-alice']);
  const firstWorks = await verifyPassword(firstPassword, member.password_hash, env);
  const secondWorks = await verifyPassword(secondPassword, member.password_hash, env);
  assert.notEqual(firstWorks, secondWorks, 'exactly one requested password may be stored');
  assert.equal((firstWorks || secondWorks), true);

  const reset = await db.get('SELECT used_at, redemption_id FROM password_resets WHERE token_hash IS NOT NULL');
  assert.ok(reset.used_at);
  assert.ok(reset.redemption_id);
  const session = await db.get('SELECT revoked_at FROM sessions WHERE member_id = ?', ['member-alice']);
  assert.ok(session.revoked_at, 'reset must revoke the existing session');
  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 401);
});

test('concurrent email-verification redemption has exactly one winner', async (t) => {
  const { db, env } = await createAuthContext(t);
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'race-member',
      email: 'race-member@test.local',
      password: 'RaceMemberPassword123!',
      passwordConfirmation: 'RaceMemberPassword123!'
    }
  });
  assert.equal(registration.status, 201);
  const token = latestOutboxToken(env, 'race-member@test.local');
  barrierOnTokenRead(db, 'FROM email_verifications WHERE token_hash');

  const results = await Promise.all([
    callApi(env, '/api/sandbox/auth/verify-email', { method: 'POST', body: { token } }),
    callApi(env, '/api/sandbox/auth/verify-email', { method: 'POST', body: { token } })
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 400]);
  const member = await db.get('SELECT email_verified_at FROM members WHERE id = ?', [registration.body.memberId]);
  assert.ok(member.email_verified_at);
  const verification = await db.get('SELECT used_at, redemption_id FROM email_verifications WHERE member_id = ?', [registration.body.memberId]);
  assert.ok(verification.used_at);
  assert.ok(verification.redemption_id);
});
