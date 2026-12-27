// Deterministic simulated-day calculation. All period math is done in UTC
// milliseconds; display in America/New_York is a formatting concern only, so
// daylight-saving transitions never change period length or ordering.

export const DEFAULT_DAYS_PER_REAL_DAY = 3.5;
export const DEFAULT_DAY_LENGTH_HOURS = 24 / DEFAULT_DAYS_PER_REAL_DAY;
export const LEGACY_DAY_LENGTH_HOURS = 24;
const HOUR_MS = 3600 * 1000;
const REAL_DAY_MS = 24 * HOUR_MS;

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new TypeError(`"${field}" must be an ISO timestamp or epoch milliseconds`);
  }
  return ms;
}

function toWholeMs(value, field) {
  // Date and ISO timestamps have millisecond precision. Truncating an epoch
  // number here makes the conversion explicit and keeps all later math exact.
  return BigInt(Math.trunc(toMs(value, field)));
}

function gcd(a, b) {
  while (b !== 0n) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

// Convert the decimal representation of a JS number to an exact rational.
// In particular, 3.5 becomes 7/2 rather than an approximate binary fraction.
function rationalFromNumber(value, field) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${field} must be a positive number`);
  }
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw new RangeError(`${field} must be a positive finite number`);
  const fraction = match[2] ?? '';
  let numerator = BigInt(`${match[1]}${fraction}`);
  let denominator = 10n ** BigInt(fraction.length);
  const exponent = Number(match[3] ?? 0);
  if (exponent > 0) numerator *= 10n ** BigInt(exponent);
  if (exponent < 0) denominator *= 10n ** BigInt(-exponent);
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function makePeriod(numerator, denominator) {
  const divisor = gcd(numerator, denominator);
  const period = { numerator: numerator / divisor, denominator: denominator / divisor };
  // A zero-millisecond period would make catch-up unable to advance. Real
  // economy policies are far above this limit; reject pathological rates rather
  // than looping forever or emitting duplicate timestamps.
  if (period.numerator < period.denominator) {
    throw new RangeError('simulated day must be at least one millisecond');
  }
  return period;
}

function periodForDaysPerRealDay(value) {
  const rate = rationalFromNumber(value, 'daysPerRealDay');
  // If rate = p/q simulated days per real day, one simulated day lasts
  // REAL_DAY_MS*q/p real milliseconds.
  return makePeriod(BigInt(REAL_DAY_MS) * rate.denominator, rate.numerator);
}

function offsetForDay(day, period) {
  if (!Number.isSafeInteger(day) || day < 0) {
    throw new RangeError('simulated day must be a nonnegative safe integer');
  }
  // Round an exact boundary up to the next representable millisecond. This
  // never completes a period early; differences of these offsets still
  // telescope exactly over a full rational rate cycle.
  return (BigInt(day) * period.numerator + period.denominator - 1n) / period.denominator;
}

function isoFromMs(value) {
  return new Date(Number(value)).toISOString();
}

// Preserve the original fixed-duration policy calculation exactly. In
// particular, do not rationalize an explicitly stored fractional dayLengthHours
// value: historical policies must keep their existing period boundaries.
function dueLegacyDays({ nowUtc, lastCompletedAt, dayLengthHours, startDay, maxDays }) {
  if (!Number.isFinite(dayLengthHours) || dayLengthHours <= 0) {
    throw new RangeError('dayLengthHours must be a positive number');
  }
  if (lastCompletedAt === null || lastCompletedAt === undefined) return [];
  const nowMs = toMs(nowUtc, 'nowUtc');
  const anchorMs = toMs(lastCompletedAt, 'lastCompletedAt');
  const dayMs = dayLengthHours * HOUR_MS;
  const days = [];
  let day = startDay;
  let endMs = anchorMs + dayMs;
  while (endMs <= nowMs && days.length < maxDays) {
    days.push({
      day,
      startUtc: new Date(endMs - dayMs).toISOString(),
      endUtc: new Date(endMs).toISOString()
    });
    day += 1;
    endMs += dayMs;
  }
  return days;
}

function dueDaysAtPeriod({ nowMs, anchorMs, period, startDay, maxDays }) {
  const days = [];
  let cursorMs = anchorMs;
  let day = startDay;
  while (days.length < maxDays) {
    // Date cannot represent the fractional millisecond in a 3.5x period.
    // Use differences of exact rational boundary offsets instead of rounding
    // each duration independently; otherwise rounding drift accumulates across
    // catch-up ticks and a replay can produce different period timestamps.
    const durationMs = offsetForDay(day, period) - offsetForDay(day - 1, period);
    const endMs = cursorMs + durationMs;
    if (endMs > nowMs) break;
    days.push({
      day,
      startUtc: isoFromMs(cursorMs),
      endUtc: isoFromMs(endMs)
    });
    cursorMs = endMs;
    day += 1;
  }
  return days;
}

// Returns ordered UTC period descriptors for every simulated day that has
// ended by nowUtc, starting at startDay. Periods are contiguous and never
// skipped. `daysPerRealDay` is the continuous-rate policy; when it is absent,
// an explicit legacy `dayLengthHours` policy retains its fixed real duration.
// With neither option, the approved continuous default is used.
export function simulationDayPeriod({ dayLengthHours, daysPerRealDay } = {}) {
  const hasContinuousRate = daysPerRealDay !== undefined && daysPerRealDay !== null;
  const hasLegacyDayLength = dayLengthHours !== undefined && dayLengthHours !== null;
  if (!hasContinuousRate && hasLegacyDayLength) {
    const hours = rationalFromNumber(dayLengthHours, 'dayLengthHours');
    return makePeriod(BigInt(HOUR_MS) * hours.numerator, hours.denominator);
  }
  return periodForDaysPerRealDay(hasContinuousRate ? daysPerRealDay : DEFAULT_DAYS_PER_REAL_DAY);
}

export function realMillisecondsForSimulationDays({ days, dayLengthHours, daysPerRealDay } = {}) {
  if (!Number.isSafeInteger(days) || days < 0) throw new RangeError('days must be a nonnegative safe integer');
  const period = simulationDayPeriod({ dayLengthHours, daysPerRealDay });
  const numerator = BigInt(days) * period.numerator;
  return (numerator + period.denominator - 1n) / period.denominator;
}

function floorDiv(numerator, denominator) {
  let quotient = numerator / denominator;
  if (numerator < 0n && numerator % denominator !== 0n) quotient -= 1n;
  return quotient;
}

export function simulationDayAtTimestamp({
  timestamp,
  lastCompletedAt,
  lastCompletedDay = 0,
  dayLengthHours,
  daysPerRealDay
} = {}) {
  if (lastCompletedAt === null || lastCompletedAt === undefined) return null;
  if (!Number.isSafeInteger(lastCompletedDay) || lastCompletedDay < 0) return null;
  const elapsed = toWholeMs(timestamp, 'timestamp') - toWholeMs(lastCompletedAt, 'lastCompletedAt');
  const period = simulationDayPeriod({ dayLengthHours, daysPerRealDay });
  const offset = floorDiv(elapsed * period.denominator, period.numerator);
  const day = BigInt(lastCompletedDay) + offset;
  if (day < 0n || day > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(day);
}

export function dueSimulationDays({
  nowUtc,
  lastCompletedAt,
  dayLengthHours,
  daysPerRealDay,
  startDay = 1,
  maxDays = Number.POSITIVE_INFINITY
}) {
  if (Number.isNaN(maxDays) || maxDays < 0) {
    throw new RangeError('maxDays must be a nonnegative number');
  }
  const hasContinuousRate = daysPerRealDay !== undefined && daysPerRealDay !== null;
  const hasLegacyDayLength = dayLengthHours !== undefined;
  // A serialized continuous policy may include dayLengthHours as a
  // compatibility projection. The exact continuous rate is authoritative when
  // both fields are present. Otherwise, an explicitly stored legacy value uses
  // the original fixed-duration calculation unchanged.
  if (!hasContinuousRate && hasLegacyDayLength) {
    return dueLegacyDays({ nowUtc, lastCompletedAt, dayLengthHours, startDay, maxDays });
  }
  if (!Number.isSafeInteger(startDay) || startDay < 1) {
    throw new RangeError('startDay must be a positive integer');
  }
  const period = periodForDaysPerRealDay(hasContinuousRate ? daysPerRealDay : DEFAULT_DAYS_PER_REAL_DAY);
  if (lastCompletedAt === null || lastCompletedAt === undefined) return [];
  const nowMs = toWholeMs(nowUtc, 'nowUtc');
  const anchorMs = toWholeMs(lastCompletedAt, 'lastCompletedAt');
  return dueDaysAtPeriod({ nowMs, anchorMs, period, startDay, maxDays });
}
