'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  planTransfer,
  planMove,
  sumAccountBalance,
  validateLegs
} = require('../ledger');

test('transfer produces a balanced double-entry posting in integer cents', () => {
  const plan = planTransfer({
    fromAccountId: 'wallet:member-a',
    toAccountId: 'wallet:member-b',
    amountCents: 1250,
    fromBalanceCents: 5000
  });
  assert.equal(plan.kind, 'transfer');
  assert.equal(plan.senderBalanceCents, 3750);
  assert.equal(plan.legs.reduce((sum, leg) => sum + leg.deltaCents, 0), 0);
  assert.deepEqual(plan.legs.map(leg => leg.deltaCents), [-1250, 1250]);
});

test('transfer refuses an overdraft and rejects fractional cents', () => {
  assert.throws(() => planTransfer({
    fromAccountId: 'wallet:a', toAccountId: 'wallet:b', amountCents: 1001, fromBalanceCents: 1000
  }), /insufficient_funds/);
  assert.throws(() => planTransfer({
    fromAccountId: 'wallet:a', toAccountId: 'wallet:b', amountCents: 10.5, fromBalanceCents: 1000
  }), /safe integer/);
});

test('wallet to savings is a neutral, balanced move', () => {
  const plan = planMove({
    direction: 'wallet_to_savings',
    walletAccountId: 'wallet:a',
    savingsAccountId: 'savings:a',
    amountCents: 300,
    walletBalanceCents: 1000,
    savingsBalanceCents: 200
  });
  assert.equal(plan.kind, 'move');
  assert.equal(plan.walletBalanceCents, 700);
  assert.equal(plan.savingsBalanceCents, 500);
  assert.deepEqual(plan.legs.map(leg => leg.deltaCents), [-300, 300]);
});

test('savings to wallet refuses to make savings negative', () => {
  assert.throws(() => planMove({
    direction: 'savings_to_wallet',
    walletAccountId: 'wallet:a',
    savingsAccountId: 'savings:a',
    amountCents: 201,
    walletBalanceCents: 1000,
    savingsBalanceCents: 200
  }), /insufficient_funds/);
});

test('balances are derived by summing immutable ledger legs', () => {
  const entries = [
    { legs: [{ accountId: 'wallet:a', deltaCents: 1000 }, { accountId: 'treasury', deltaCents: -1000 }] },
    { legs: [{ accountId: 'wallet:a', deltaCents: -250 }, { accountId: 'wallet:b', deltaCents: 250 }] }
  ];
  assert.equal(sumAccountBalance(entries, 'wallet:a'), 750);
  assert.equal(sumAccountBalance(entries, 'wallet:b'), 250);
});

test('ledger validation rejects unbalanced and duplicate-account entries', () => {
  assert.throws(() => validateLegs([
    { accountId: 'wallet:a', deltaCents: -100 },
    { accountId: 'wallet:b', deltaCents: 99 }
  ]), /not balanced/);
  assert.throws(() => validateLegs([
    { accountId: 'wallet:a', deltaCents: -100 },
    { accountId: 'wallet:a', deltaCents: 100 }
  ]), /distinct accounts/);
});
