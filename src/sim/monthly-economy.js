import { calculatePropertyMonthlyCosts, simulatePropertyMonth } from './property-economy.js';

export const DEFAULT_GAME_MONTH_ID = '2026-11';
export const DEFAULT_BOROUGH_ID = 'bronx';
export const DEFAULT_JOB_ID = 'cafe-assistant';
export const DEFAULT_APARTMENT_ID = 'shared-room';
export const TAX_WITHHOLDING_BPS = 1000;

export const SAVINGS_APR_BPS = 200;
const SAVINGS_INTEREST_DENOMINATOR = 10000n * 12n;

export const CAREER_COURSES = Object.freeze([
  Object.freeze({
    id: 'business-foundations',
    name: 'Business foundations',
    monthsRequired: 2,
    unlocksJobId: 'operations-coordinator',
    description: 'Practice planning, communication, and day-to-day business operations.'
  }),
  Object.freeze({
    id: 'applied-finance',
    name: 'Applied finance',
    monthsRequired: 3,
    prerequisiteCourseId: 'business-foundations',
    unlocksJobId: 'finance-assistant',
    description: 'Build on the first course with budgeting, records, and financial analysis.'
  })
]);

export const DEFAULT_CAREER_PROGRESS = Object.freeze({
  activeCourseId: null,
  activeMonths: 0,
  completedCourseIds: Object.freeze([])
});

export const JOB_OPTIONS = Object.freeze([
  Object.freeze({ id: 'cafe-assistant', name: 'Café assistant', hoursPerMonth: 80, hourlyRateCents: 2000 }),
  Object.freeze({ id: 'grocery-clerk', name: 'Grocery clerk', hoursPerMonth: 80, hourlyRateCents: 2200 }),
  Object.freeze({ id: 'library-aide', name: 'Library aide', hoursPerMonth: 64, hourlyRateCents: 2250 }),
  Object.freeze({ id: 'bike-courier', name: 'Bike courier', hoursPerMonth: 72, hourlyRateCents: 2100 }),
  Object.freeze({
    id: 'operations-coordinator', name: 'Operations coordinator', hoursPerMonth: 80, hourlyRateCents: 2800,
    requiredCourseId: 'business-foundations'
  }),
  Object.freeze({
    id: 'finance-assistant', name: 'Finance assistant', hoursPerMonth: 80, hourlyRateCents: 3600,
    requiredCourseId: 'applied-finance'
  })
]);

export const STARTER_JOB = JOB_OPTIONS.find(({ id }) => id === DEFAULT_JOB_ID);

export const APARTMENT_OPTIONS = Object.freeze([
  Object.freeze({ id: 'shared-room', name: 'Shared room', rentMultiplierBps: 10000 }),
  Object.freeze({ id: 'private-room', name: 'Private room', rentMultiplierBps: 14500 }),
  Object.freeze({ id: 'studio-apartment', name: 'Studio apartment', rentMultiplierBps: 19000 })
]);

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
const jobById = new Map(JOB_OPTIONS.map((job) => [job.id, job]));
const apartmentById = new Map(APARTMENT_OPTIONS.map((apartment) => [apartment.id, apartment]));
const careerCourseById = new Map(CAREER_COURSES.map((course) => [course.id, course]));

export function normalizeCareerProgress(value) {
  const requestedCompletedIds = new Set(Array.isArray(value?.completedCourseIds)
    ? value.completedCourseIds.filter((id) => careerCourseById.has(id)) : []);
  const completedCourseIds = [];
  for (const course of CAREER_COURSES) {
    if (requestedCompletedIds.has(course.id)
      && (!course.prerequisiteCourseId || completedCourseIds.includes(course.prerequisiteCourseId))) {
      completedCourseIds.push(course.id);
    }
  }

  const activeCourse = careerCourseById.get(value?.activeCourseId);
  const prerequisitesComplete = activeCourse
    && (!activeCourse.prerequisiteCourseId || completedCourseIds.includes(activeCourse.prerequisiteCourseId));
  const activeMonths = value?.activeMonths;
  if (!activeCourse || !prerequisitesComplete || completedCourseIds.includes(activeCourse.id)
    || !Number.isSafeInteger(activeMonths) || activeMonths < 0 || activeMonths >= activeCourse.monthsRequired) {
    return { activeCourseId: null, activeMonths: 0, completedCourseIds };
  }
  return { activeCourseId: activeCourse.id, activeMonths, completedCourseIds };
}

export function isJobUnlocked(jobId, career = DEFAULT_CAREER_PROGRESS) {
  const job = jobById.get(jobId);
  if (!job) return false;
  if (!job.requiredCourseId) return true;
  return normalizeCareerProgress(career).completedCourseIds.includes(job.requiredCourseId);
}

export function canStartCareerCourse(courseId, career = DEFAULT_CAREER_PROGRESS) {
  const course = careerCourseById.get(courseId);
  if (!course) return false;
  const progress = normalizeCareerProgress(career);
  return !progress.activeCourseId
    && !progress.completedCourseIds.includes(course.id)
    && (!course.prerequisiteCourseId || progress.completedCourseIds.includes(course.prerequisiteCourseId));
}

export function startCareerCourse(courseId, career = DEFAULT_CAREER_PROGRESS) {
  if (!canStartCareerCourse(courseId, career)) {
    throw new RangeError('Choose an available in-app career training course.');
  }
  return { ...normalizeCareerProgress(career), activeCourseId: courseId, activeMonths: 0 };
}

export function advanceCareerProgress(career = DEFAULT_CAREER_PROGRESS) {
  const progress = normalizeCareerProgress(career);
  if (!progress.activeCourseId) return { career: progress, completedCourse: null };
  const course = careerCourseById.get(progress.activeCourseId);
  const activeMonths = progress.activeMonths + 1;
  if (activeMonths < course.monthsRequired) {
    return { career: { ...progress, activeMonths }, completedCourse: null };
  }
  return {
    career: normalizeCareerProgress({
      ...progress,
      activeCourseId: null,
      activeMonths: 0,
      completedCourseIds: [...progress.completedCourseIds, course.id]
    }),
    completedCourse: course
  };
}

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

export function calculateMonthlySavingsInterestCents(savingsCents) {
  if (!Number.isSafeInteger(savingsCents) || savingsCents < 0) {
    throw new RangeError('Savings balance must be a non-negative integer number of cents.');
  }
  const numerator = BigInt(savingsCents) * BigInt(SAVINGS_APR_BPS);
  // APR is divided evenly across 12 game months; positive fractional cents round half up.
  const roundedCents = (numerator + SAVINGS_INTEREST_DENOMINATOR / 2n) / SAVINGS_INTEREST_DENOMINATOR;
  const interestCents = Number(roundedCents);
  if (!Number.isSafeInteger(interestCents)) throw new RangeError('The savings interest estimate is outside the supported range.');
  return interestCents;
}

export function calculateMonthlyPolicy(
  boroughId = DEFAULT_BOROUGH_ID,
  jobId = DEFAULT_JOB_ID,
  apartmentId = DEFAULT_APARTMENT_ID,
  property = null,
  career = DEFAULT_CAREER_PROGRESS
) {
  const borough = boroughById.get(boroughId);
  const job = jobById.get(jobId);
  const apartment = apartmentById.get(apartmentId);
  if (!borough) throw new RangeError('Choose one of the five boroughs in the in-app policy.');
  if (!job) throw new RangeError('Choose one of the fictional jobs in the in-app policy.');
  if (!isJobUnlocked(jobId, career)) throw new RangeError('Complete the required in-app training before choosing this fictional job.');
  if (!apartment) throw new RangeError('Choose one of the fictional apartment types in the in-app policy.');

  const grossPayCents = job.hoursPerMonth * job.hourlyRateCents;
  const taxWithheldCents = Math.round(grossPayCents * TAX_WITHHOLDING_BPS / 10000);
  const netPayCents = grossPayCents - taxWithheldCents;
  const rentCents = property ? 0 : Math.round(borough.roomRentCents * apartment.rentMultiplierBps / 10000);
  const propertyCosts = property ? calculatePropertyMonthlyCosts(property) : null;
  const housingCostCents = propertyCosts?.totalHousingCostCents ?? rentCents;
  const totalBillsCents = housingCostCents
    + MONTHLY_BILL_POLICY.transitCents
    + MONTHLY_BILL_POLICY.foodCents
    + MONTHLY_BILL_POLICY.utilitiesCents;

  return {
    boroughId: borough.id,
    boroughName: borough.name,
    jobId: job.id,
    jobName: job.name,
    hoursPerMonth: job.hoursPerMonth,
    hourlyRateCents: job.hourlyRateCents,
    apartmentId: apartment.id,
    apartmentName: apartment.name,
    taxRateBps: TAX_WITHHOLDING_BPS,
    grossPayCents,
    taxWithheldCents,
    netPayCents,
    rentCents,
    housingCostCents,
    mortgagePaymentCents: propertyCosts?.mortgagePaymentCents ?? 0,
    propertyInterestCents: propertyCosts?.interestCents ?? 0,
    propertyPrincipalPaidCents: propertyCosts?.principalPaidCents ?? 0,
    propertyTaxCents: propertyCosts?.propertyTaxCents ?? 0,
    maintenanceCents: propertyCosts?.maintenanceCents ?? 0,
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
  jobId = DEFAULT_JOB_ID,
  apartmentId = DEFAULT_APARTMENT_ID,
  walletCents,
  savingsCents = 0,
  property = null,
  career = DEFAULT_CAREER_PROGRESS
}) {
  if (!Number.isSafeInteger(walletCents)) throw new RangeError('The wallet balance must be stored as integer cents.');
  if (!Number.isSafeInteger(savingsCents) || savingsCents < 0) throw new RangeError('The savings balance must be a non-negative integer number of cents.');
  const monthId = nextGameMonthId(currentMonthId);
  const policy = calculateMonthlyPolicy(boroughId, jobId, apartmentId, property, career);
  const propertyResult = property ? simulatePropertyMonth({ property, monthId }) : null;
  if (propertyResult && !propertyResult.ok) {
    if (propertyResult.reason === 'already-settled') throw new RangeError('This property month was already settled.');
    throw new RangeError('The property month is not in the expected game-month sequence.');
  }
  const closingWalletCents = walletCents + policy.netCashFlowCents;
  const interestCreditCents = calculateMonthlySavingsInterestCents(savingsCents);
  const closingSavingsCents = savingsCents + interestCreditCents;
  if (!Number.isSafeInteger(closingWalletCents)) throw new RangeError('The simulated wallet balance is outside the supported range.');
  if (!Number.isSafeInteger(closingSavingsCents)) throw new RangeError('The simulated savings balance is outside the supported range.');
  const careerProgress = advanceCareerProgress(career);

  return {
    monthId,
    openingWalletCents: walletCents,
    closingWalletCents,
    openingSavingsCents: savingsCents,
    interestCreditCents,
    closingSavingsCents,
    ...policy,
    career: careerProgress.career,
    completedCareerCourse: careerProgress.completedCourse,
    ...(propertyResult ? { property: propertyResult.property, propertySettlement: propertyResult.settlement } : {})
  };
}
