import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';

const transferStorageKey = 'mh-orbs:financial-request-id:v1:transfer';

class MemoryStorage {
  values = new Map();

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

function idSequence(prefix = 'request') {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

async function createRegistry(options) {
  let registryModule;
  try {
    registryModule = await import('../src/lib/financial-request-ids.js');
  } catch (error) {
    assert.fail(`financial request-ID registry behavior is not implemented: ${error.code || error.message}`);
  }
  return registryModule.createFinancialRequestIds(options);
}

const transferPayload = Object.freeze({
  recipient: 'member-private-uuid-0042',
  amountCents: 12875,
  note: 'private reimbursement memo'
});
const memberId = 'member-private-uuid-0001';

test('reuses the pending identifier across registry recreation and stores only hashed metadata', async () => {
  const storage = new MemoryStorage();
  const firstIds = await createRegistry({ storage, crypto: webcrypto, makeId: idSequence('transfer') });
  const first = await firstIds.get('transfer', memberId, transferPayload);
  assert.deepEqual(first, { requestId: 'transfer-1', persisted: true });

  const raw = storage.getItem(transferStorageKey);
  assert.ok(raw, 'a successful persistence must leave a same-tab retry record');
  const record = JSON.parse(raw);
  assert.deepEqual(Object.keys(record).sort(), [
    'memberIdHash', 'operation', 'payloadHash', 'requestId', 'version'
  ]);
  assert.equal(record.version, 1);
  assert.equal(record.operation, 'transfer');
  assert.equal(record.requestId, first.requestId);
  assert.match(record.memberIdHash, /^[a-f0-9]{64}$/);
  assert.match(record.payloadHash, /^[a-f0-9]{64}$/);
  for (const privateValue of [memberId, transferPayload.recipient, transferPayload.note]) {
    assert.equal(raw.includes(privateValue), false, `session storage must not contain ${privateValue}`);
  }
  assert.equal(raw.includes(String(transferPayload.amountCents)), false, 'raw amount must not be persisted');

  let secondIdCalls = 0;
  const recreatedIds = await createRegistry({
    storage,
    crypto: webcrypto,
    makeId: () => { secondIdCalls += 1; return 'unexpected-new-id'; }
  });
  const retried = await recreatedIds.get('transfer', memberId, {
    note: 'private reimbursement memo',
    recipient: 'member-private-uuid-0042',
    amountCents: 12875
  });

  assert.deepEqual(retried, { requestId: 'transfer-1', persisted: true });
  assert.equal(secondIdCalls, 0, 'a persisted retry must not mint a new identifier');
});

test('changed payload or member gets a new identifier, while equivalent object-key order reuses one', async () => {
  const ids = await createRegistry({ storage: new MemoryStorage(), crypto: webcrypto, makeId: idSequence() });
  const first = await ids.get('transfer', memberId, { amountCents: 1000, note: 'Club dues' });
  const same = await ids.get('transfer', memberId, { note: 'Club dues', amountCents: 1000 });
  const changedPayload = await ids.get('transfer', memberId, { amountCents: 1001, note: 'Club dues' });
  const changedMember = await ids.get('transfer', 'member-private-uuid-0002', { amountCents: 1000, note: 'Club dues' });
  const changedOperation = await ids.get('move', memberId, { amountCents: 1000, note: 'Club dues' });

  assert.equal(same.requestId, first.requestId);
  assert.notEqual(changedPayload.requestId, first.requestId);
  assert.notEqual(changedMember.requestId, first.requestId);
  assert.notEqual(changedOperation.requestId, first.requestId);
  for (const result of [first, same, changedPayload, changedMember, changedOperation]) {
    assert.equal(result.persisted, true);
  }
});

test('clearing one operation leaves other pending requests intact and permits a fresh identical action', async () => {
  const storage = new MemoryStorage();
  const ids = await createRegistry({ storage, crypto: webcrypto, makeId: idSequence('id') });
  const transfer = await ids.get('transfer', memberId, transferPayload);
  const move = await ids.get('move', memberId, { direction: 'wallet_to_savings', amountCents: 500 });

  ids.clear('transfer');

  const newTransfer = await ids.get('transfer', memberId, transferPayload);
  const sameMove = await ids.get('move', memberId, { direction: 'wallet_to_savings', amountCents: 500 });
  assert.notEqual(newTransfer.requestId, transfer.requestId, 'a confirmed action can later be intentionally repeated');
  assert.equal(sameMove.requestId, move.requestId, 'clearing transfer must not erase the move retry ID');
  assert.equal(newTransfer.persisted, true);
  assert.equal(sameMove.persisted, true);
});

test('corrupt session data fails closed and reuses one memory-only ID for same-tab retries', async () => {
  const storage = new MemoryStorage();
  storage.setItem(transferStorageKey, '{broken-json');
  const ids = await createRegistry({ storage, crypto: webcrypto, makeId: idSequence('memory') });

  const first = await ids.get('transfer', memberId, transferPayload);
  const retry = await ids.get('transfer', memberId, transferPayload);

  assert.equal(first.persisted, false);
  assert.equal(retry.persisted, false);
  assert.equal(retry.requestId, first.requestId);
  assert.equal(storage.getItem(transferStorageKey), '{broken-json', 'corrupt state must not be overwritten with a new possibly unsafe ID');
});

test('unavailable session storage fails closed but keeps the same in-memory ID for the tab', async () => {
  const unavailableStorage = {
    getItem() { throw new Error('storage denied'); },
    setItem() { throw new Error('storage denied'); },
    removeItem() { throw new Error('storage denied'); }
  };
  const ids = await createRegistry({ storage: unavailableStorage, crypto: webcrypto, makeId: idSequence('memory') });

  const first = await ids.get('trade', memberId, { symbol: 'FIXTURE-ORB', side: 'buy', shares: 4 });
  const retry = await ids.get('trade', memberId, { symbol: 'FIXTURE-ORB', side: 'buy', shares: 4 });

  assert.equal(first.persisted, false);
  assert.equal(retry.persisted, false);
  assert.equal(retry.requestId, first.requestId);
});

test('unavailable Web Crypto never writes raw inputs and keeps the request memory-only', async () => {
  const storage = new MemoryStorage();
  const blockedCrypto = { subtle: { digest: async () => { throw new Error('crypto unavailable'); } } };
  const ids = await createRegistry({ storage, crypto: blockedCrypto, makeId: idSequence('memory') });
  const payload = { symbol: 'PRIVATE-QUOTE-SYMBOL', shares: 731, side: 'sell' };

  const first = await ids.get('trade', memberId, payload);
  const retry = await ids.get('trade', memberId, payload);

  assert.equal(first.persisted, false);
  assert.equal(retry.persisted, false);
  assert.equal(retry.requestId, first.requestId);
  assert.equal(storage.values.size, 0, 'a request without a hash must not be persisted');
});
