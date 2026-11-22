export const DEFAULT_GAME_MONTH_ID = '2026-11';
export const DEFAULT_BOROUGH_ID = 'bronx';
export const TAX_WITHHOLDING_BPS = 1000;

export const STARTER_JOB = Object.freeze({
  id: 'cafe-assistant',
  name: 'Café assistant',
  hoursPerMonth: 80,
  hourlyRateCents: 2000
});

export const MONTHLY_BILL_POLICY = Object.freeze({
  transitCents: 10000,
  foodCents: 25000,
  utilitiesCents: 7500
});

export const BOROUGH_POLICIES = Object.freeze([
  Object.freeze({ id: 'bronx', name: 'Bronx', roomRentCents: 60000 }),
  Object.freeze({ id: 'brooklyn', name: 'Brooklyn', roomRentCents: 85000 }),
  Object.freeze({ id: 'manhattan', name: 'Manhattan', roomRentCents: 110000 }),
  Object.freeze({ id: 'queens', name: 'Queens', roomRentCents: 72500 }),
  Object.freeze({ id: 'staten-island', name: 'Staten Island', roomRentCents: 65000 })
]);

const boroughById = new Map(BOROUGH_POLICIES.map((borough) => [borough.id, borough]));

export function isValidGameMonthId(monthId) {
  if (typeof monthId !== 'string') return false;
  const match = /^(\d{4})-(\d{2})$/.exec(monthId);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12;
}

export function nextGameMonthId(monthId) {
  if (!isValidGameMonthId(monthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');
  const [year, month] = monthId.split('-').map(Number);
  if (year === 9999 && month === 12) throw new RangeError('The game clock has reached its supported limit.');
  return month === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
}

export function formatGameMonth(monthId) {
  if (!isValidGameMonthId(monthId)) throw new RangeError('Use a valid game month in YYYY-MM format.');
  const [year, month] = monthId.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, 1);
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(date);
  return `${monthName} ${String(year).padStart(4, '0')}`;
}

export function calculateMonthlyPolicy(boroughId = DEFAULT_BOROUGH_ID) {
  const borough = boroughById.get(boroughId);
  if (!borough) throw new RangeError('Choose one of the five boroughs in the in-app policy.');

  const grossPayCents = STARTER_JOB.hoursPerMonth * STARTER_JOB.hourlyRateCents;
  const taxWithheldCents = Math.round(grossPayCents * TAX_WITHHOLDING_BPS / 10000);
  const netPayCents = grossPayCents - taxWithheldCents;
  const totalBillsCents = borough.roomRentCents
    + MONTHLY_BILL_POLICY.transitCents
    + MONTHLY_BILL_POLICY.foodCents
    + MONTHLY_BILL_POLICY.utilitiesCents;

  return {
    boroughId: borough.id,
    boroughName: borough.name,
    jobId: STARTER_JOB.id,
    jobName: STARTER_JOB.name,
    hoursPerMonth: STARTER_JOB.hoursPerMonth,
    hourlyRateCents: STARTER_JOB.hourlyRateCents,
    taxRateBps: TAX_WITHHOLDING_BPS,
    grossPayCents,
    taxWithheldCents,
    netPayCents,
    rentCents: borough.roomRentCents,
    transitCents: MONTHLY_BILL_POLICY.transitCents,
    foodCents: MONTHLY_BILL_POLICY.foodCents,
    utilitiesCents: MONTHLY_BILL_POLICY.utilitiesCents,
    totalBillsCents,
    netCashFlowCents: netPayCents - totalBillsCents
  };
}

export function simulateNextMonth({
  currentMonthId = DEFAULT_GAME_MONTH_ID,
  boroughId = DEFAULT_BOROUGH_ID,
  walletCents
}) {
  if (!Number.isSafeInteger(walletCents)) throw new RangeError('The wallet balance must be stored as integer cents.');
  const monthId = nextGameMonthId(currentMonthId);
  const policy = calculateMonthlyPolicy(boroughId);
  const closingWalletCents = walletCents + policy.netCashFlowCents;
  if (!Number.isSafeInteger(closingWalletCents)) throw new RangeError('The simulated wallet balance is outside the supported range.');

  return {
    monthId,
    openingWalletCents: walletCents,
    closingWalletCents,
    ...policy
  };
}
