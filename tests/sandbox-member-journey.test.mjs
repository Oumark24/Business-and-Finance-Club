import assert from 'node:assert/strict';
import test from 'node:test';

import {
  callApi,
  createAuthContext,
  latestOutboxToken,
  loginAs,
  sessionCookieFrom
} from './sandbox-auth-test-helpers.mjs';
import { loadMigration } from './sandbox-test-db.mjs';

const NEW_MEMBER = {
  username: 'journey-member',
  email: 'journey-member@test.local',
  password: 'JourneyPassword123!',
  passwordConfirmation: 'JourneyPassword123!'
};

async function journeyContext(t) {
  const context = await createAuthContext(t);
  const { db, env } = context;
  db.sqlite.exec(loadMigration('0014_sandbox_schools.sql'));
  db.sqlite.exec(loadMigration('0015_sandbox_session_schools.sql'));
  db.sqlite.exec(`
    UPDATE seasons SET access_code = '123456' WHERE id = 'season-1';
    INSERT INTO seasons (id, name, status, opening_supply, created_at, access_code)
      VALUES
        ('season-2', 'School Two', 'active', 0, '2026-01-02T00:00:00.000Z', '654321'),
        ('season-3', 'Other School', 'active', 0, '2026-01-03T00:00:00.000Z', '999999'),
        ('season-closed', 'Closed School', 'closed', 0, '2026-01-04T00:00:00.000Z', '000000');
  `);
  return context;
}

async function registerVerifyAndLogin(env) {
  const registration = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: NEW_MEMBER
  });
  assert.equal(registration.status, 201, JSON.stringify(registration.body));
  const verification = await callApi(env, '/api/sandbox/auth/verify-email', {
    method: 'POST',
    body: { token: latestOutboxToken(env, NEW_MEMBER.email) }
  });
  assert.equal(verification.status, 200);
  const login = await callApi(env, '/api/sandbox/auth/login', {
    method: 'POST',
    body: { identifier: NEW_MEMBER.username, password: NEW_MEMBER.password }
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return {
    memberId: registration.body.memberId,
    member: login.body.member,
    cookie: sessionCookieFrom(login.setCookie)
  };
}

test('account, school join, school selection, persistence, and isolation work end to end', async (t) => {
  const { db, env } = await journeyContext(t);
  const { memberId, member, cookie } = await registerVerifyAndLogin(env);

  assert.equal(member.membershipStatus, 'none');
  assert.deepEqual(member.memberships, []);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM memberships WHERE member_id = ?', [memberId]).n, 0);

  const beforeJoin = await callApi(env, `/api/sandbox/finances?owner=${memberId}`, { cookie });
  assert.equal(beforeJoin.status, 403);
  assert.equal(beforeJoin.body.error, 'no_membership');

  const invalid = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '12' }
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, 'invalid_school_code');

  const closed = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '000000' }
  });
  assert.equal(closed.status, 400);
  assert.equal(closed.body.error, 'invalid_school_code');

  const joined = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '123456', role: 'admin' }
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.membership.role, 'member');
  assert.equal(db.get('SELECT role FROM memberships WHERE member_id = ? AND season_id = ?', [memberId, 'season-1']).role, 'member');
  assert.equal(db.get('SELECT season_id FROM sessions WHERE member_id = ?', [memberId]).season_id, 'season-1');

  const me = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.body.member.membershipStatus, 'active');
  assert.equal(me.body.member.seasonId, 'season-1');
  assert.equal(me.body.member.memberships.length, 1);

  const finances = await callApi(env, `/api/sandbox/finances?owner=${memberId}`, { cookie });
  assert.equal(finances.status, 200);
  assert.equal(finances.body.availableCash, 0);

  const joinedSecond = await callApi(env, '/api/sandbox/auth/join-school', {
    method: 'POST', cookie, body: { schoolCode: '654321' }
  });
  assert.equal(joinedSecond.status, 200);

  const selectFirst = await callApi(env, '/api/sandbox/auth/select-school', {
    method: 'POST', cookie, body: { seasonId: 'season-1' }
  });
  assert.equal(selectFirst.status, 200);
  assert.equal(db.get('SELECT season_id FROM sessions WHERE member_id = ?', [memberId]).season_id, 'season-1');

  const selectSecond = await callApi(env, '/api/sandbox/auth/select-school', {
    method: 'POST', cookie, body: { seasonId: 'season-2' }
  });
  assert.equal(selectSecond.status, 200);
  assert.equal(db.get('SELECT season_id FROM sessions WHERE member_id = ?', [memberId]).season_id, 'season-2');

  const refreshed = await callApi(env, '/api/sandbox/auth/me', { cookie });
  assert.equal(refreshed.body.member.seasonId, 'season-2');
  assert.equal(refreshed.body.member.memberships.length, 2);

  const crossSchool = await callApi(env, `/api/sandbox/finances?owner=${memberId}`, {
    cookie,
    headers: { 'x-sandbox-school-code': '999999' }
  });
  assert.equal(crossSchool.status, 403);

  const aliceCookie = await loginAs(env, 'alice', 'AlicePassword123!');
  const privateRead = await callApi(env, `/api/sandbox/finances?owner=${memberId}`, { cookie: aliceCookie });
  assert.equal(privateRead.status, 403);
});

test('school-code joining has failed-attempt rate limiting', async (t) => {
  const { env } = await journeyContext(t);
  const cookie = await loginAs(env, 'alice', 'AlicePassword123!');
  let last;
  for (let attempt = 0; attempt < 11; attempt += 1) {
    last = await callApi(env, '/api/sandbox/auth/join-school', {
      method: 'POST', cookie, body: { schoolCode: 'not-a-code' }
    });
  }
  assert.equal(last.status, 429);
  assert.equal(last.body.error, 'rate_limited');
  assert.ok(last.body.retryAfterMs >= 0);
});
