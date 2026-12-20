// Deterministic simulated-day calculation. All period math is done in UTC
// milliseconds; display in America/New_York is a formatting concern only, so
// daylight-saving transitions never change period length or ordering.

export const DEFAULT_DAY_LENGTH_HOURS = 24;
const HOUR_MS = 3600 * 1000;

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new TypeError(`"${field}" must be an ISO timestamp or epoch milliseconds`);
  }
  return ms;
}

// Returns ordered UTC period descriptors for every simulated day that has
// ended by nowUtc, starting at startDay. Periods are contiguous and never
// skipped: day N covers (lastCompletedAt + (N-startDay)*dayLength,
// lastCompletedAt + (N-startDay+1)*dayLength].
export function dueSimulationDays({
  nowUtc,
  lastCompletedAt,
  dayLengthHours = DEFAULT_DAY_LENGTH_HOURS,
  startDay = 1,
  maxDays = Number.POSITIVE_INFINITY
}) {
  if (!Number.isFinite(dayLengthHours) || dayLengthHours <= 0) {
    throw new RangeError('dayLengthHours must be a positive number');
  }
  if (Number.isNaN(maxDays) || maxDays < 0) {
    throw new RangeError('maxDays must be a nonnegative number');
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
