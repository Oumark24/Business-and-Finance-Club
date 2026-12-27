import assert from 'node:assert/strict';
import test from 'node:test';

import { callApi, createAuthContext, loginAs } from './sandbox-auth-test-helpers.mjs';

test('same-school member directory supports alias-based business workflows', async (t) => {
  const { env } = await createAuthContext(t);
  const cookie = await loginAs(env, 'alice', 'AlicePassword123!');
  const result = await callApi(env, '/api/sandbox/members/directory', { cookie });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.members.map((member) => member.alias).sort(), ['Admin Alias', 'Alice Alias', 'Bob Alias']);
  assert.ok(result.body.members.every((member) => typeof member.id === 'string' && member.id.length > 0));
});
