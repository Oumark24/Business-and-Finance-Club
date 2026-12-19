import assert from 'node:assert/strict';
import test from 'node:test';

import { assertOrbAmount } from '../src/sandbox/domain/money.js';
import { createReversalEntry, validateJournalEntry } from '../src/sandbox/domain/ledger.js';

const balancedEntry = () => ({
  id: 'entry-1',
  seasonId: 'season-1',
  idempotencyKey: 'tick-season-1-day-1-wage-member-1',
  memo: 'Day 1 wage',
  occurredAt: '2026-12-19T00:00:00.000Z',
  lines: [
    { accountId: 'acc-treasury-cash', description: 'Treasury cash out', debit: 0, credit: 500 },
    { accountId: 'acc-member-cash', description: 'Member cash in', debit: 500, credit: 0 }
  ]
});

test('assertOrbAmount rejects fractional negative and unsafe Orb amounts', () => {
  assert.throws(() => assertOrbAmount(1.5), RangeError);
  assert.throws(() => assertOrbAmount(-5), RangeError);
  assert.throws(() => assertOrbAmount(Number.MAX_SAFE_INTEGER + 1), RangeError);
  assert.throws(() => assertOrbAmount(Number.NaN), RangeError);
  assert.throws(() => assertOrbAmount('100'), RangeError);
  assert.throws(() => assertOrbAmount(Number.POSITIVE_INFINITY), RangeError);
});

test('assertOrbAmount accepts safe integers and honors allowZero', () => {
  assert.equal(assertOrbAmount(0), 0);
  assert.equal(assertOrbAmount(500), 500);
  assert.equal(assertOrbAmount(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  assert.throws(() => assertOrbAmount(0, { allowZero: false }), RangeError);
  assert.equal(assertOrbAmount(1, { allowZero: false }), 1);
});

test('validateJournalEntry requires one side per line and an exactly balanced journal', () => {
  const bothSides = balancedEntry();
  bothSides.lines[0] = { accountId: 'acc-treasury-cash', debit: 500, credit: 500 };
  assert.throws(() => validateJournalEntry(bothSides), /exactly one/);

  const noSide = balancedEntry();
  noSide.lines[0] = { accountId: 'acc-treasury-cash' };
  assert.throws(() => validateJournalEntry(noSide), /exactly one/);

  const unbalanced = balancedEntry();
  unbalanced.lines[1].debit = 400;
  assert.throws(() => validateJournalEntry(unbalanced), /must equal credits/);

  const negative = balancedEntry();
  negative.lines[1].debit = -500;
  assert.throws(() => validateJournalEntry(negative), RangeError);

  const fractional = balancedEntry();
  fractional.lines[1].debit = 500.5;
  fractional.lines[0].credit = 500.5;
  assert.throws(() => validateJournalEntry(fractional), RangeError);
});

test('validateJournalEntry returns a normalized copy without mutating the input', () => {
  const entry = balancedEntry();
  const snapshot = structuredClone(entry);
  const normalized = validateJournalEntry(entry);
  assert.deepEqual(entry, snapshot, 'input entry must not be mutated');
  assert.notEqual(normalized, entry);
  assert.equal(normalized.lines.length, 2);
  const totals = normalized.lines.reduce(
    (acc, line) => ({ debit: acc.debit + line.debit, credit: acc.credit + line.credit }),
    { debit: 0, credit: 0 }
  );
  assert.equal(totals.debit, 500);
  assert.equal(totals.credit, 500);
  // Missing optional sides normalize to explicit zeroes.
  const sparse = balancedEntry();
  sparse.lines[0] = { accountId: 'acc-treasury-cash', credit: 500 };
  const normalizedSparse = validateJournalEntry(sparse);
  assert.equal(normalizedSparse.lines[0].debit, 0);
  assert.equal(normalizedSparse.lines[0].credit, 500);
});

test('validateJournalEntry rejects entries without lines or with zero total', () => {
  const empty = balancedEntry();
  empty.lines = [];
  assert.throws(() => validateJournalEntry(empty));

  const zeroTotal = balancedEntry();
  zeroTotal.lines = [{ accountId: 'acc-a', debit: 0, credit: 0 }];
  assert.throws(() => validateJournalEntry(zeroTotal));
});

test('createReversalEntry swaps debit and credit sides without mutating its original', () => {
  const original = balancedEntry();
  const snapshot = structuredClone(original);
  const reversal = createReversalEntry(original, {
    id: 'entry-1-reversal',
    idempotencyKey: 'reversal-entry-1',
    occurredAt: '2026-12-20T00:00:00.000Z'
  });

  assert.deepEqual(original, snapshot, 'original entry must not be mutated');
  assert.equal(reversal.id, 'entry-1-reversal');
  assert.equal(reversal.idempotencyKey, 'reversal-entry-1');
  assert.equal(reversal.occurredAt, '2026-12-20T00:00:00.000Z');
  assert.equal(reversal.seasonId, original.seasonId);
  assert.equal(reversal.reversesEntryId, original.id);
  assert.equal(reversal.lines[0].debit, original.lines[0].credit);
  assert.equal(reversal.lines[0].credit, original.lines[0].debit);
  assert.equal(reversal.lines[1].debit, original.lines[1].credit);
  assert.equal(reversal.lines[1].credit, original.lines[1].debit);
  // The reversal itself is a valid balanced entry.
  assert.doesNotThrow(() => validateJournalEntry(reversal));
});
