'use strict';

const MAX_CENTS = Number.MAX_SAFE_INTEGER;

function assertCents(value, label = 'amountCents') {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_CENTS) {
    throw new TypeError(`${label} must be a non-negative safe integer number of cents`);
  }
  return value;
}

function assertPositiveCents(value, label = 'amountCents') {
  assertCents(value, label);
  if (value === 0) throw new RangeError(`${label} must be greater than zero`);
  return value;
}

function validateLegs(legs) {
  if (!Array.isArray(legs) || legs.length < 2) {
    throw new TypeError('A ledger entry must contain at least two legs');
  }
  const accounts = new Set();
  let sum = 0;
  for (const leg of legs) {
    if (!leg || typeof leg.accountId !== 'string' || leg.accountId.length === 0) {
      throw new TypeError('Every ledger leg must name an account');
    }
    if (accounts.has(leg.accountId)) throw new TypeError('Ledger legs must use distinct accounts');
    accounts.add(leg.accountId);
    if (!Number.isSafeInteger(leg.deltaCents) || leg.deltaCents === 0) {
      throw new TypeError('Every ledger delta must be a non-zero safe integer number of cents');
    }
    sum += leg.deltaCents;
    if (!Number.isSafeInteger(sum)) throw new RangeError('Ledger total exceeds the safe integer range');
  }
  if (sum !== 0) throw new RangeError('Ledger entry is not balanced');
  return legs;
}

function planTransfer({ fromAccountId, toAccountId, amountCents, fromBalanceCents }) {
  assertPositiveCents(amountCents);
  assertCents(fromBalanceCents, 'fromBalanceCents');
  if (typeof fromAccountId !== 'string' || typeof toAccountId !== 'string' || fromAccountId === toAccountId) {
    throw new TypeError('A transfer needs two distinct accounts');
  }
  if (fromBalanceCents < amountCents) throw new RangeError('insufficient_funds');
  const legs = validateLegs([
    { accountId: fromAccountId, deltaCents: -amountCents },
    { accountId: toAccountId, deltaCents: amountCents }
  ]);
  return { kind: 'transfer', legs, senderBalanceCents: fromBalanceCents - amountCents };
}

function planMove({ direction, walletAccountId, savingsAccountId, amountCents, walletBalanceCents, savingsBalanceCents }) {
  assertPositiveCents(amountCents);
  assertCents(walletBalanceCents, 'walletBalanceCents');
  assertCents(savingsBalanceCents, 'savingsBalanceCents');
  if (walletAccountId === savingsAccountId) throw new TypeError('Wallet and savings accounts must differ');

  let legs;
  let walletAfterCents;
  let savingsAfterCents;
  if (direction === 'wallet_to_savings') {
    if (walletBalanceCents < amountCents) throw new RangeError('insufficient_funds');
    legs = [
      { accountId: walletAccountId, deltaCents: -amountCents },
      { accountId: savingsAccountId, deltaCents: amountCents }
    ];
    walletAfterCents = walletBalanceCents - amountCents;
    savingsAfterCents = savingsBalanceCents + amountCents;
  } else if (direction === 'savings_to_wallet') {
    if (savingsBalanceCents < amountCents) throw new RangeError('insufficient_funds');
    legs = [
      { accountId: savingsAccountId, deltaCents: -amountCents },
      { accountId: walletAccountId, deltaCents: amountCents }
    ];
    walletAfterCents = walletBalanceCents + amountCents;
    savingsAfterCents = savingsBalanceCents - amountCents;
  } else {
    throw new TypeError('direction must be wallet_to_savings or savings_to_wallet');
  }
  assertCents(walletAfterCents, 'walletAfterCents');
  assertCents(savingsAfterCents, 'savingsAfterCents');
  return {
    kind: 'move',
    legs: validateLegs(legs),
    walletBalanceCents: walletAfterCents,
    savingsBalanceCents: savingsAfterCents
  };
}

function sumAccountBalance(entries, accountId) {
  let balance = 0;
  for (const entry of entries) {
    if (!entry || !Array.isArray(entry.legs)) throw new TypeError('Malformed ledger entry');
    for (const leg of entry.legs) {
      if (leg.accountId !== accountId) continue;
      if (!Number.isSafeInteger(leg.deltaCents)) throw new TypeError('Malformed ledger delta');
      balance += leg.deltaCents;
      if (!Number.isSafeInteger(balance)) throw new RangeError('Derived balance exceeds the safe integer range');
    }
  }
  return balance;
}

module.exports = {
  assertCents,
  assertPositiveCents,
  validateLegs,
  planTransfer,
  planMove,
  sumAccountBalance
};
