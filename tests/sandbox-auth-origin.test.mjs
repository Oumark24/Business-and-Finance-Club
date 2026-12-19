import assert from 'node:assert/strict';
import test from 'node:test';

import { handleSandboxApi } from '../src/sandbox/server/api.js';
import {
  apiRequest,
  callApi,
  createAuthContext,
  loginAs
} from './sandbox-auth-test-helpers.mjs';

const ALICE = { identifier: 'alice', password: 'AlicePassword123!' };

test('cross-origin cookie mutations are rejected without changing the session', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const malicious = await callApi(env, '/api/sandbox/auth/logout', {
    method: 'POST',
    cookie,
    headers: { origin: 'https://evil.example' }
  });
  assert.equal(malicious.status, 403);
  assert.equal(malicious.body.error, 'cross_origin_request');

  const legitimate = await callApi(env, '/api/sandbox/auth/logout', {
    method: 'POST',
    cookie,
    headers: { origin: 'https://sandbox.local' }
  });
  assert.equal(legitimate.status, 200);
});

test('cookie mutations require Origin when fetch metadata is absent', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  const request = apiRequest('/api/sandbox/auth/logout', { method: 'POST', cookie });
  request.headers.delete('origin');
  const missing = await handleSandboxApi(request, env, {});
  assert.equal(missing.status, 403);
  assert.deepEqual(await missing.json(), { error: 'origin_required' });

  const crossSite = await callApi(env, '/api/sandbox/auth/logout', {
    method: 'POST',
    cookie,
    headers: { 'sec-fetch-site': 'cross-site' }
  });
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.body.error, 'cross_origin_request');
});

test('configured trusted origins work without hardcoding a production domain', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', ALICE.password);
  env.APP_BASE_URL = 'https://login.example.test';
  const request = new Request('https://api.example.test/api/sandbox/auth/logout', {
    method: 'POST',
    headers: { cookie, origin: 'https://login.example.test' }
  });
  const response = await handleSandboxApi(request, env, {});
  assert.equal(response.status, 200);
});

test('public auth mutations reject malicious origins but work without Origin', async (t) => {
  const { env } = await createAuthContext(t);
  const malicious = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    headers: { origin: 'https://evil.example' },
    body: {
      username: 'origin-member',
      email: 'origin-member@test.local',
      password: 'OriginMemberPassword123!',
      passwordConfirmation: 'OriginMemberPassword123!'
    }
  });
  assert.equal(malicious.status, 403);

  const legitimate = await callApi(env, '/api/sandbox/auth/register', {
    method: 'POST',
    body: {
      username: 'origin-member',
      email: 'origin-member@test.local',
      password: 'OriginMemberPassword123!',
      passwordConfirmation: 'OriginMemberPassword123!'
    }
  });
  assert.equal(legitimate.status, 201);
});
