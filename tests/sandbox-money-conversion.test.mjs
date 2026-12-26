import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertOrbAmount,
  formatMinorUnits,
  minorUnitsToOrbs,
  parseOrbAmount
} from '../src/sandbox/domain/money.js';
import {
  orbInputToStorage,
  storageToOrbOutput
} from '../src/sandbox/domain/money-conversion.js';
import { formatOrbs, sandboxFetch } from '../src/sandbox/api-client.js';

test('decimal Orbs parse exactly into integer hundredths', () => {
  assert.equal(parseOrbAmount('10.50'), 1050);
  assert.equal(parseOrbAmount(0.29), 29);
  assert.equal(parseOrbAmount('0.01'), 1);
  assert.equal(assertOrbAmount(10.5, { scale: 100 }), 1050);
  assert.equal(formatMinorUnits(1050), '10.50');
  assert.equal(minorUnitsToOrbs(1050), 10.5);
  assert.throws(() => parseOrbAmount('1.234'), /two decimal/);
  assert.throws(() => parseOrbAmount('-1'), /nonnegative/);
  assert.throws(() => parseOrbAmount(0.1 + 0.2), /two decimal/);
  assert.throws(() => assertOrbAmount(1.5), RangeError, 'legacy validator remains whole-Orb only');
});

test('API conversion preserves quantities, shares, and nested policy money', () => {
  const input = {
    price: 10.5,
    quantity: 2,
    requestedShare: 50,
    config: { paths: { earner: { wage: 99.5, livingCost: 0 } } }
  };
  assert.deepEqual(orbInputToStorage(input, 100), {
    price: 1050,
    quantity: 2,
    requestedShare: 50,
    config: { paths: { earner: { wage: 9950, livingCost: 0 } } }
  });
  assert.deepEqual(orbInputToStorage(input, 1), input);
  assert.deepEqual(storageToOrbOutput({ availableCash: 1050, lines: [{ debit: 250, credit: 0 }] }, 100), {
    availableCash: 10.5,
    lines: [{ debit: 2.5, credit: 0 }]
  });
  assert.deepEqual(storageToOrbOutput({
    savingsBalance: 1000,
    positions: [{ costBasis: 2412, positionValue: 2000, positionGainLoss: -412, shares: 2 }],
    trades: [{ gross: 2400, fee: 12, realizedPl: 784 }]
  }, 100), {
    savingsBalance: 10,
    positions: [{ costBasis: 24.12, positionValue: 20, positionGainLoss: -4.12, shares: 2 }],
    trades: [{ gross: 24, fee: 0.12, realizedPl: 7.84 }]
  });
});

test('formatOrbs presents fractional values without authoritative float math', () => {
  assert.equal(formatOrbs(10.5), '+10.5 Orbs');
  assert.equal(formatOrbs(0), '0 Orbs');
  assert.equal(formatOrbs(-2.25), '-2.25 Orbs');
});

test('sandboxFetch sends decimal Orbs once and presents storage responses as Orbs', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let captured;
  globalThis.fetch = async (path, options) => {
    captured = { path, options };
    return new Response(JSON.stringify({
      moneyScale: 100,
      availableCash: 1050,
      lines: [{ debit: 250, credit: 0 }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await sandboxFetch('/api/sandbox/ventures', { moneyScale: 100 }, {
    method: 'POST',
    body: { price: 10.5, quantity: 2 }
  });
  assert.equal(JSON.parse(captured.options.body).price, 10.5);
  assert.equal(JSON.parse(captured.options.body).quantity, 2);
  assert.equal(result.availableCash, 10.5);
  assert.equal(result.lines[0].debit, 2.5);
});
