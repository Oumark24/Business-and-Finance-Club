// Integer Orb money primitives. Every amount is a safe integer number of
// whole Orbs; floating point is never used for posting or totals.

export function assertOrbAmount(value, { allowZero = true } = {}) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`Orb amount must be a safe integer, received: ${String(value)}`);
  }
  if (value < 0) {
    throw new RangeError(`Orb amount must be nonnegative, received: ${value}`);
  }
  if (!allowZero && value === 0) {
    throw new RangeError('Orb amount must be greater than zero');
  }
  return value;
}
