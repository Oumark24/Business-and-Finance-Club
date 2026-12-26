// Orbs money primitives. Legacy schemas store safe integer whole Orbs;
// fractional schemas store safe integer hundredths (1 Orb = 100 minor units).
// Decimal input is parsed as text/decimal components, never multiplied as a
// floating-point approximation.

export const ORB_SCALE = 100;
export const LEGACY_ORB_SCALE = 1;

export function assertOrbAmount(value, { allowZero = true, scale = LEGACY_ORB_SCALE } = {}) {
  if (scale === ORB_SCALE) return parseOrbAmount(value, { allowZero });
  if (scale !== LEGACY_ORB_SCALE) throw new RangeError(`Unsupported Orb scale: ${String(scale)}`);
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

function decimalToMinorUnits(value, { allowNegative = false } = {}) {
  let text;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError(`Orb amount must be finite, received: ${String(value)}`);
    text = String(value);
  } else if (typeof value === 'string') {
    text = value.trim();
  } else {
    throw new RangeError(`Orb amount must be a number or decimal string, received: ${String(value)}`);
  }

  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new RangeError(`Orb amount must be a decimal with at most two places: ${text}`);
  if (match[1] && !allowNegative) throw new RangeError(`Orb amount must be nonnegative, received: ${text}`);
  const fraction = match[3] ?? '';
  if (fraction.length > 2) throw new RangeError('Orb amount supports at most two decimal places');
  const whole = BigInt(match[2]);
  const absoluteMinor = whole * BigInt(ORB_SCALE) + BigInt(fraction.padEnd(2, '0') || '0');
  const minor = match[1] ? -absoluteMinor : absoluteMinor;
  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < BigInt(-Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Orb amount exceeds the safe integer range');
  }
  return Number(minor);
}

export function parseOrbAmount(value, { allowZero = true } = {}) {
  const minor = decimalToMinorUnits(value);
  if (!allowZero && minor === 0) throw new RangeError('Orb amount must be greater than zero');
  return minor;
}

// Signed variant used only when normalizing historical evidence snapshots.
// Authoritative journal lines remain nonnegative debit/credit values and use
// parseOrbAmount/assertOrbAmount instead.
export function parseSignedOrbAmount(value) {
  return decimalToMinorUnits(value, { allowNegative: true });
}

// Internal services and the ledger exchange safe integer storage units. This
// validator deliberately does not parse decimal Orbs: decimal parsing belongs
// at the external API boundary, before a value enters the authoritative layer.
export function assertStorageOrbAmount(value, { allowZero = true } = {}) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`Storage Orb amount must be a safe integer, received: ${String(value)}`);
  }
  if (value < 0) throw new RangeError(`Storage Orb amount must be nonnegative, received: ${value}`);
  if (!allowZero && value === 0) throw new RangeError('Storage Orb amount must be greater than zero');
  return value;
}

export function formatMinorUnits(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`Minor Orb amount must be a safe integer, received: ${String(value)}`);
  }
  const sign = value < 0 ? '-' : '';
  const absolute = BigInt(Math.abs(value));
  const whole = absolute / BigInt(ORB_SCALE);
  const fraction = String(absolute % BigInt(ORB_SCALE)).padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

// Used only at the browser/display boundary after authoritative integer math.
export function minorUnitsToOrbs(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`Minor Orb amount must be a safe integer, received: ${String(value)}`);
  }
  return value / ORB_SCALE;
}
