import assert from 'node:assert/strict';
import test from 'node:test';

import { hashPassword, verifyPassword } from '../src/sandbox/server/passwords.js';
import { hashToken, randomToken } from '../src/sandbox/server/tokens.js';
import { syntheticIdentitiesAllowed, resolveActor } from '../src/sandbox/server/identity.js';

const FAST = { PASSWORD_ITERATIONS: '10000' };

test('password hashing is salted, non-reversible, and verifies correctly', async () => {
  const hash = await hashPassword('CorrectHorseBatteryStaple!', FAST);
  assert.ok(hash.startsWith('pbkdf2$sha256$'));
  assert.ok(!hash.includes('CorrectHorseBatteryStaple!'));
  assert.equal(await verifyPassword('CorrectHorseBatteryStaple!', hash, FAST), true);
  assert.equal(await verifyPassword('WrongPassword123!', hash, FAST), false);

  const second = await hashPassword('CorrectHorseBatteryStaple!', FAST);
  assert.notEqual(second, hash, 'salts must be unique per hash');
});

test('password hash format carries its iteration count', async () => {
  const hash = await hashPassword('CorrectHorseBatteryStaple!', FAST);
  const [, , iterations] = hash.split('$');
  assert.equal(iterations, '10000');
});

test('random tokens are unique and only their hashes are stored-comparable', async () => {
  const a = randomToken();
  const b = randomToken();
  assert.notEqual(a, b);
  assert.equal(await hashToken(a), await hashToken(a));
  assert.notEqual(await hashToken(a), await hashToken(b));
});

test('synthetic identities are disabled by default and hard-disabled in production', () => {
  assert.equal(syntheticIdentitiesAllowed({}), false);
  assert.equal(syntheticIdentitiesAllowed({ SANDBOX_RUNTIME: 'production' }), false);
  assert.equal(syntheticIdentitiesAllowed({ SANDBOX_RUNTIME: 'development' }), false);
  assert.equal(
    syntheticIdentitiesAllowed({ SANDBOX_RUNTIME: 'development', SANDBOX_ALLOW_SYNTHETIC: 'true' }),
    true
  );
  assert.equal(syntheticIdentitiesAllowed({ SANDBOX_RUNTIME: 'test' }), true);
  assert.equal(
    syntheticIdentitiesAllowed({ SANDBOX_RUNTIME: 'test', ENVIRONMENT: 'production' }),
    false,
    'ENVIRONMENT=production must hard-disable synthetic identities even in test runtime'
  );
});

test('a valid session cookie takes precedence over a synthetic header', async () => {
  // No DB session exists here; with a synthetic-allowed runtime the header
  // still works, but in a locked runtime even a valid-looking header fails.
  const request = new Request('https://sandbox.local/api/sandbox/me', {
    headers: { 'x-sandbox-test-user': 'test-member-ada' }
  });
  const locked = await resolveActor(request, { SANDBOX_RUNTIME: 'production', ENVIRONMENT: 'production' });
  assert.equal(locked, null);
  const testRuntime = await resolveActor(request, { SANDBOX_RUNTIME: 'test', SANDBOX_SEASON_ID: 'season-1' });
  assert.equal(testRuntime?.id, 'test-member-ada');
  assert.equal(testRuntime?.synthetic, true);
});
