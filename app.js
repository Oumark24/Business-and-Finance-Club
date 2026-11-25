import { ArrowLeftRight, ArrowRightLeft, Banknote, ChartNoAxesCombined, createIcons, House, Receipt, ShoppingBasket, TrainFront } from 'lucide';
import { mountPageRouter, pageFromUrl, urlWithPage } from './src/lib/page-routes.js';
import {
  BOROUGH_POLICIES,
  DEFAULT_BOROUGH_ID,
  DEFAULT_GAME_MONTH_ID,
  DEFAULT_JOB_ID,
  DEFAULT_APARTMENT_ID,
  JOB_OPTIONS,
  APARTMENT_OPTIONS,
  CAREER_COURSES,
  canStartCareerCourse,
  isJobUnlocked,
  normalizeCareerProgress,
  startCareerCourse,
  calculateMonthlyPolicy,
  calculateMonthlySavingsInterestCents,
  formatGameMonth,
  isValidGameMonthId,
  nextGameMonthId,
  simulateNextMonth,
  SAVINGS_APR_BPS
} from './src/sim/monthly-economy.js';
import {
  PROPERTY_POLICY,
  calculatePropertyEquityCents,
  calculatePropertyMonthlyCosts,
  calculatePropertyProjection,
  createPropertyProfile,
  normalizePropertyProfile
} from './src/sim/property-economy.js';
import {
  DEFAULT_BUSINESS_PLAN,
  calculateBusinessMonthlyResult,
  createBusinessProfile,
  normalizeBusinessProfile,
  simulateBusinessMonth,
  validateBusinessPlan
} from './src/sim/small-business.js';
import {
  FICTIONAL_MARKET_ASSETS,
  advanceFictionalMarket,
  calculatePortfolioTotalsCents,
  calculatePositionGainLossCents,
  calculatePositionValueCents,
  calculateRealizedGainLossCents,
  createFictionalMarket,
  normalizeFictionalMarket
} from './src/sim/investing-economy.js';
import { calculateMemberWealth } from './src/sim/wealth-economy.js';
import { calculateSavingsPlan } from './src/sim/savings-planner.js';
import {
  PUBLIC_ROSTER_ROLE_OPTIONS,
  addPublicRosterEntry,
  createEmptyPublicRoster,
  loadPublicRosterState,
  removePublicRosterEntry,
  savePublicRoster
} from './src/features/public-roster/store.js';

const STORAGE_KEY = 'mh-orbs-local-demo-v1';
const roles = [
  { value: 'member', label: 'Member' },
  { value: 'officer', label: 'Officer' },
  { value: 'treasurer', label: 'Treasurer' },
  { value: 'admin', label: 'Admin' }
];
const roleLabel = Object.fromEntries(roles.map(({ value, label }) => [value, label]));
const boroughIds = new Set(BOROUGH_POLICIES.map(({ id }) => id));
const jobIds = new Set(JOB_OPTIONS.map(({ id }) => id));
const apartmentIds = new Set(APARTMENT_OPTIONS.map(({ id }) => id));
const economyHistoryFields = [
  'grossPayCents', 'taxWithheldCents', 'netPayCents', 'rentCents', 'transitCents',
  'foodCents', 'utilitiesCents', 'totalBillsCents', 'netCashFlowCents',
  'openingWalletCents', 'closingWalletCents'
];
const economySavingsHistoryFields = ['openingSavingsCents', 'interestCreditCents', 'closingSavingsCents'];
const economyPropertyHistoryFields = [
  'housingCostCents', 'mortgagePaymentCents', 'propertyInterestCents', 'propertyPrincipalPaidCents',
  'propertyTaxCents', 'maintenanceCents', 'openingLoanCents', 'closingLoanCents'
];
const $ = (id) => document.getElementById(id);
const createOption = (label, value) => {
  const option = document.createElement('option');
  option.textContent = label;
  option.value = value;
  return option;
};
const getBrowserStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const state = {
  demo: null,
  member: null,
  accounts: [],
  balances: new Map(),
  market: createFictionalMarket(),
  marketAssets: FICTIONAL_MARKET_ASSETS,
  quoteBySymbol: new Map(),
  positions: [],
  recentTrades: [],
  tradeFeeBps: 50,
  savingsGoals: [],
  proposals: [],
  adminMembers: [],
  publicRoster: createEmptyPublicRoster(),
  publicRosterStatus: 'empty',
  editingGoalId: null,
  adminActivePanel: 'overview',
  storageAvailable: true
};
let activePortalPage = 'overview';
let economySetupOpen = false;
let businessDraft = null;
let businessDraftMemberId = null;

function createId(prefix = 'demo') {
  try {
    if (window.crypto?.randomUUID) return `${prefix}-${window.crypto.randomUUID()}`;
  } catch { /* A random fallback is sufficient for browser-local test records. */ }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function freshEconomyProfile() {
  return {
    currentMonthId: DEFAULT_GAME_MONTH_ID,
    boroughId: DEFAULT_BOROUGH_ID,
    jobId: DEFAULT_JOB_ID,
    apartmentId: DEFAULT_APARTMENT_ID,
    career: normalizeCareerProgress(),
    setupStatus: 'new',
    lastSettledMonthId: null,
    history: [],
    property: null
  };
}

function normalizeEconomyProfile(value) {
  const currentMonthId = isValidGameMonthId(value?.currentMonthId) ? value.currentMonthId : DEFAULT_GAME_MONTH_ID;
  const boroughId = boroughIds.has(value?.boroughId) ? value.boroughId : DEFAULT_BOROUGH_ID;
  const career = normalizeCareerProgress(value?.career);
  const candidateJobId = jobIds.has(value?.jobId) ? value.jobId : DEFAULT_JOB_ID;
  const jobId = isJobUnlocked(candidateJobId, career) ? candidateJobId : DEFAULT_JOB_ID;
  const apartmentId = apartmentIds.has(value?.apartmentId) ? value.apartmentId : DEFAULT_APARTMENT_ID;
  const setupStatus = ['complete', 'skipped'].includes(value?.setupStatus) ? value.setupStatus : 'new';
  const lastSettledMonthId = isValidGameMonthId(value?.lastSettledMonthId) ? value.lastSettledMonthId : null;
  const candidateProperty = normalizePropertyProfile(value?.property);
  const property = candidateProperty
    && candidateProperty.boroughId === boroughId
    && candidateProperty.apartmentId === apartmentId
    ? candidateProperty : null;
  const history = Array.isArray(value?.history)
    ? value.history.filter((entry) => entry
      && isValidGameMonthId(entry.monthId)
      && boroughIds.has(entry.boroughId)
      && economyHistoryFields.every((field) => Number.isSafeInteger(entry[field])))
      .slice(0, 12)
      .map((entry) => ({
        monthId: entry.monthId,
        boroughId: entry.boroughId,
        ...(jobIds.has(entry.jobId) ? { jobId: entry.jobId } : {}),
        ...(apartmentIds.has(entry.apartmentId) ? { apartmentId: entry.apartmentId } : {}),
        ...Object.fromEntries(economyHistoryFields.map((field) => [field, entry[field]])),
        ...(economySavingsHistoryFields.every((field) => Number.isSafeInteger(entry[field]))
          ? Object.fromEntries(economySavingsHistoryFields.map((field) => [field, entry[field]])) : {}),
        ...(economyPropertyHistoryFields.every((field) => Number.isSafeInteger(entry[field]) && entry[field] >= 0)
          ? Object.fromEntries(economyPropertyHistoryFields.map((field) => [field, entry[field]])) : {}),
        processedAt: typeof entry.processedAt === 'string' && Number.isFinite(Date.parse(entry.processedAt))
          ? entry.processedAt : ''
      }))
    : [];
  return { currentMonthId, boroughId, jobId, apartmentId, career, setupStatus, lastSettledMonthId, history, property };
}

function freshDemoState() {
  const now = new Date().toISOString();
  const members = [
    { id: 'test-student', display_name: 'Test Student', role: 'member', wallet_cents: 150000, savings_cents: 0 },
    { id: 'test-admin', display_name: 'Test Admin', role: 'admin', wallet_cents: 150000, savings_cents: 0 },
    { id: 'sample-jordan', display_name: 'Sample Jordan', role: 'member', wallet_cents: 125000, savings_cents: 12000 },
    { id: 'sample-riley', display_name: 'Sample Riley', role: 'officer', wallet_cents: 98000, savings_cents: 25000 },
    { id: 'sample-casey', display_name: 'Sample Casey', role: 'treasurer', wallet_cents: 112500, savings_cents: 5000 }
  ].map((member, index) => ({
    ...member,
    created_at: new Date(Date.now() - index * 86400000).toISOString(),
    goals: [],
    positions: [],
    trades: [],
    realized_investment_pl_cents: 0,
    proposals: [],
    business: null,
    economy: freshEconomyProfile(),
    activity: [{
      id: `sample-opening-${member.id}`,
      kind: 'opening',
      memo: 'Fictional starting balance',
      amount_cents: member.wallet_cents,
      created_at: now
    }]
  }));
  return { version: 1, active_member_id: 'test-student', members, market: createFictionalMarket() };
}

function setStorageNotice() {
  const node = $('demo-storage-status');
  if (!node) return;
  node.textContent = state.storageAvailable
    ? 'Changes are stored only in this browser. They are not shared with the club or synced to a server.'
    : 'Browser storage is unavailable. Changes work in memory for this page only and will disappear when it closes.';
}

function saveDemoState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.demo));
    state.storageAvailable = true;
  } catch {
    state.storageAvailable = false;
  }
  setStorageNotice();
  return state.storageAvailable;
}

function normalizeDemoState(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.members)) return null;
  const members = value.members.filter((member) => member && typeof member.id === 'string');
  for (const member of members) {
    if (member.id === 'demo-student') member.id = 'test-student';
    if (member.id === 'demo-admin') member.id = 'test-admin';
  }
  if (!members.some((member) => member.id === 'test-student') || !members.some((member) => member.id === 'test-admin')) return null;
  for (const member of members) {
    member.display_name = String(member.display_name || 'Sample Member');
    if (member.id === 'test-student' && member.display_name === 'Demo Student') member.display_name = 'Test Student';
    if (member.id === 'test-admin' && member.display_name === 'Demo Admin') member.display_name = 'Test Admin';
    member.role = roleLabel[member.role] ? member.role : 'member';
    member.wallet_cents = Number.isSafeInteger(member.wallet_cents) ? member.wallet_cents : 0;
    member.savings_cents = Number.isSafeInteger(member.savings_cents) ? member.savings_cents : 0;
    member.created_at ||= new Date().toISOString();
    member.goals = Array.isArray(member.goals) ? member.goals : [];
    member.positions = Array.isArray(member.positions) ? member.positions : [];
    member.trades = Array.isArray(member.trades) ? member.trades : [];
    member.realized_investment_pl_cents = Number.isSafeInteger(member.realized_investment_pl_cents)
      ? member.realized_investment_pl_cents : 0;
    member.proposals = Array.isArray(member.proposals) ? member.proposals : [];
    member.activity = Array.isArray(member.activity) ? member.activity : [];
    member.economy = normalizeEconomyProfile(member.economy);
    member.business = normalizeBusinessProfile(member.business);
  }
  const storedActiveId = value.active_member_id === 'demo-student' ? 'test-student'
    : value.active_member_id === 'demo-admin' ? 'test-admin' : value.active_member_id;
  const activeMemberId = members.some((member) => member.id === storedActiveId) ? storedActiveId : 'test-student';
  return {
    version: 1,
    active_member_id: activeMemberId,
    members,
    market: normalizeFictionalMarket(value.market)
  };
}

function loadDemoState() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const normalized = normalizeDemoState(JSON.parse(saved));
      if (normalized) {
        state.demo = normalized;
        state.storageAvailable = true;
        return;
      }
    }
  } catch { state.storageAvailable = false; }
  state.demo = freshDemoState();
  saveDemoState();
}

function activeMember() {
  return state.demo.members.find((member) => member.id === state.demo.active_member_id)
    || state.demo.members.find((member) => member.id === 'test-student');
}

function syncStateFromDemo() {
  state.member = activeMember();
  economySetupOpen = false;
  state.accounts = [
    { id: `${state.member.id}-wallet`, member_id: state.member.id, kind: 'wallet' },
    { id: `${state.member.id}-savings`, member_id: state.member.id, kind: 'savings' }
  ];
  state.balances = new Map([
    [`${state.member.id}-wallet`, state.member.wallet_cents],
    [`${state.member.id}-savings`, state.member.savings_cents]
  ]);
  state.savingsGoals = state.member.goals;
  state.proposals = state.member.proposals;
  state.positions = state.member.positions;
  state.recentTrades = state.member.trades;
  state.market = state.demo.market;
  state.quoteBySymbol = new Map(state.market.quotes.map((quote) => [quote.symbol, quote]));
  state.adminMembers = state.demo.members.map((member) => ({
    member_id: member.id,
    member_role: member.role,
    display_name: member.display_name,
    created_at: member.created_at
  }));
}

function setMessage(id, message, kind = '') {
  const node = $(id);
  if (!node) return;
  node.textContent = message;
  node.className = `form-message${kind ? ` ${kind}` : ''}`;
}

function formatOrbs(value) {
  const cents = Number(value ?? 0);
  if (!Number.isSafeInteger(cents)) return '—';
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  return `◈${sign}${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
}

function formatSignedOrbs(value) {
  return `${value < 0 ? '−' : '+'}${formatOrbs(Math.abs(value))}`;
}

function formatSignedPercentBps(value) {
  const sign = value < 0 ? '−' : value > 0 ? '+' : '';
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}%`;
}

function parseCents(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a positive amount with no more than two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (cents <= 0n || cents > 9007199254740991n) throw new Error('Enter an amount greater than zero and within the supported range.');
  return Number(cents);
}


function parseNonNegativeCents(value, label) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error(`${label} must be a non-negative amount with no more than two decimal places.`);
  const [whole, fraction = ''] = text.split('.');
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${label} is outside the supported range.`);
  return Number(cents);
}

function parseBusinessCount(value, label, max) {
  const text = String(value ?? '').trim();
  if (!/^(?:0|[1-9]\d*)$/.test(text)) throw new Error(`${label} must be a whole number from 0 to ${max}.`);
  const count = Number(text);
  if (!Number.isSafeInteger(count) || count > max) throw new Error(`${label} must be a whole number from 0 to ${max}.`);
  return count;
}

function readBusinessPlanFromForm() {
  return validateBusinessPlan({
    name: $('business-name').value,
    startupCostCents: parseNonNegativeCents($('business-startup-cost').value, 'Startup cost'),
    permitFeeCents: parseNonNegativeCents($('business-permit-fee').value, 'Permit fee'),
    monthlyRentCents: parseNonNegativeCents($('business-monthly-rent').value, 'Monthly rent'),
    supplyCostPerSaleCents: parseNonNegativeCents($('business-supply-cost').value, 'Supply cost per sale'),
    sellingPriceCents: parseNonNegativeCents($('business-selling-price').value, 'Selling price'),
    expectedSalesPerMonth: parseBusinessCount($('business-monthly-sales').value, 'Expected monthly sales', 1000000),
    staffCount: parseBusinessCount($('business-staff-count').value, 'Staff count', 10),
    monthlyPayPerStaffCents: parseNonNegativeCents($('business-staff-pay').value, 'Monthly pay per staff member')
  });
}

function orbsInputValue(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function parseShares(value) {
  const text = String(value ?? '').trim();
  if (!/^[1-9]\d{0,6}$/.test(text)) throw new Error('Enter a whole-share quantity from 1 to 1,000,000.');
  const shares = Number(text);
  if (!Number.isSafeInteger(shares) || shares > 1000000) throw new Error('Enter a whole-share quantity from 1 to 1,000,000.');
  return shares;
}

function localSavedMessage() {
  return state.storageAvailable
    ? 'Saved in this browser only; no shared club record was changed.'
    : 'Updated in this page’s memory only; browser storage is unavailable, so it will not persist after closing.';
}

function addActivity(member, kind, memo, amountCents = 0) {
  member.activity.unshift({
    id: createId('activity'), kind, memo, amount_cents: amountCents, created_at: new Date().toISOString()
  });
  member.activity = member.activity.slice(0, 50);
}

function setPortalNavigation() {
  document.querySelectorAll('[data-member-only]').forEach((button) => { button.hidden = false; });
  document.querySelectorAll('[data-member-nav-group]').forEach((group) => { group.hidden = false; });
  const isAdmin = state.member?.role === 'admin';
  const adminGroup = $('admin-nav-group');
  if (adminGroup) adminGroup.hidden = !isAdmin;
  const adminTab = $('admin-nav-tab');
  if (adminTab) adminTab.hidden = !isAdmin;
  if (!isAdmin && activePortalPage === 'admin') showPortalPage('overview');
}

function setMobileNav(open, { restoreFocus = false } = {}) {
  const nav = $('portal-nav');
  const toggle = document.getElementById('nav-toggle');
  const mobileMore = $('mobile-nav-more');
  const bottomNav = $('mobile-bottom-nav');
  if (!nav || !bottomNav) return;
  const wasOpen = nav.dataset.open === 'true';
  const isMobile = window.matchMedia?.('(max-width: 760px)')?.matches ?? false;
  const isOpen = Boolean(open && isMobile);
  nav.dataset.open = String(isOpen);
  nav.style.transform = '';
  nav.style.opacity = '';
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  }
  if (mobileMore) mobileMore.setAttribute('aria-expanded', String(isOpen));
  $('nav-backdrop').hidden = !isOpen;
  document.body.classList.toggle('menu-open', isOpen);
  if (isOpen) {
    bottomNav.setAttribute('inert', '');
    bottomNav.setAttribute('aria-hidden', 'true');
  } else {
    bottomNav.removeAttribute('inert');
    bottomNav.removeAttribute('aria-hidden');
  }
  document.querySelectorAll('#portal-view > .portal-page, #portal-status').forEach((region) => {
    if (isOpen) { region.setAttribute('inert', ''); region.setAttribute('aria-hidden', 'true'); }
    else { region.removeAttribute('inert'); region.removeAttribute('aria-hidden'); }
  });
  if (isMobile && !isOpen) nav.setAttribute('inert', '');
  else nav.removeAttribute('inert');
  if (isOpen && !wasOpen) {
    window.requestAnimationFrame?.(() => window.setTimeout(() => nav.querySelector('button[data-portal-target]:not([hidden])')?.focus({ preventScroll: true }), 0));
  } else if (!isOpen && wasOpen && restoreFocus) (toggle || mobileMore || document.querySelector('.mobile-nav-tab'))?.focus({ preventScroll: true });
}

function showPortalPage(page = 'overview') {
  const valid = new Set(['overview', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio']);
  const requested = valid.has(page) ? page : 'overview';
  const target = requested === 'admin' && state.member?.role !== 'admin' ? 'overview' : requested;
  activePortalPage = target;
  document.querySelectorAll('[data-portal-page]').forEach((view) => { view.hidden = view.dataset.portalPage !== target; });
  document.querySelectorAll('[data-portal-target]').forEach((button) => {
    if (button.dataset.portalTarget === target) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.documentElement.dataset.currentPage = target;
  const targetUrl = urlWithPage(window.location.href, target);
  if (targetUrl !== window.location.href) window.history.replaceState({ page: target }, '', targetUrl);
  window.dispatchEvent(new window.CustomEvent('mh-orbs:page-change', { detail: { page: target } }));
  setMobileNav(false);
}

function showAdminPanel(panelName = 'overview') {
  if (state.member?.role !== 'admin') return;
  const allowed = new Set(['overview', 'members', 'modules', 'settings']);
  state.adminActivePanel = allowed.has(panelName) ? panelName : 'overview';
  document.querySelectorAll('[data-admin-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.adminPanel !== state.adminActivePanel;
  });
  document.querySelectorAll('[data-admin-target]').forEach((tab) => {
    const active = tab.dataset.adminTarget === state.adminActivePanel;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
}

function renderBalances() {
  const wallet = state.member.wallet_cents;
  const savings = state.member.savings_cents;
  $('wallet-balance').textContent = formatOrbs(wallet);
  $('savings-balance').textContent = formatOrbs(savings);
  $('wallet-label').textContent = 'Local wallet · fictional balance';
  $('savings-label').textContent = 'Local savings · fictional balance';
  $('wallet-caption').textContent = 'Fictional Orbs saved only in this browser';
  $('savings-caption').textContent = 'A local testing balance; not a real account';
}

function renderCareer(economy) {
  const career = normalizeCareerProgress(economy.career);
  const currentJob = JOB_OPTIONS.find(({ id }) => id === economy.jobId);
  const activeCourse = CAREER_COURSES.find(({ id }) => id === career.activeCourseId);
  $('career-current-role').textContent = `Current job: ${currentJob?.name ?? 'No job selected'}. Choose another unlocked role in setup to use its pay in future months.`;
  $('career-progress-summary').textContent = activeCourse
    ? `${activeCourse.name}: ${career.activeMonths} of ${activeCourse.monthsRequired} successfully posted payroll months complete.`
    : career.completedCourseIds.length
      ? `${career.completedCourseIds.length} training course${career.completedCourseIds.length === 1 ? '' : 's'} completed. New roles are available in the in-app job selector.`
      : 'No training in progress. Start Business foundations to begin your first career path.';

  const cards = CAREER_COURSES.map((course) => {
    const completed = career.completedCourseIds.includes(course.id);
    const active = career.activeCourseId === course.id;
    const available = canStartCareerCourse(course.id, career);
    const prerequisite = CAREER_COURSES.find(({ id }) => id === course.prerequisiteCourseId);
    const unlockedJob = JOB_OPTIONS.find(({ id }) => id === course.unlocksJobId);
    const prerequisiteComplete = !course.prerequisiteCourseId || career.completedCourseIds.includes(course.prerequisiteCourseId);
    const article = document.createElement('article');
    article.className = 'property-case';

    const title = document.createElement('h4');
    title.textContent = course.name;
    const description = document.createElement('p');
    description.className = 'muted small';
    description.textContent = course.description;
    const outcome = document.createElement('p');
    outcome.className = 'muted small';
    outcome.textContent = completed
      ? `Completed · ${unlockedJob?.name ?? 'a new role'} unlocked`
      : `${course.monthsRequired} successful payroll months · unlocks ${unlockedJob?.name ?? 'a new role'}`;
    article.append(title, description, outcome);

    if (active) {
      const progress = document.createElement('progress');
      progress.className = 'full';
      progress.max = course.monthsRequired;
      progress.value = career.activeMonths;
      progress.setAttribute('aria-label', `${course.name} progress`);
      const progressLabel = document.createElement('p');
      progressLabel.className = 'muted small';
      progressLabel.textContent = `${career.activeMonths} of ${course.monthsRequired} successful payroll months complete.`;
      article.append(progress, progressLabel);
    }

    const actions = document.createElement('div');
    actions.className = 'property-actions';
    const button = document.createElement('button');
    button.className = available ? 'btn btn-primary' : 'btn btn-secondary';
    button.type = 'button';
    button.dataset.careerCourse = course.id;
    button.disabled = !available;
    button.textContent = completed ? 'Completed'
      : active ? 'Training in progress'
        : available ? 'Start training'
          : !prerequisiteComplete ? `Complete ${prerequisite?.name ?? 'the earlier course'} first`
            : 'Finish your current course first';
    actions.append(button);
    article.append(actions);
    return article;
  });
  $('career-course-list').replaceChildren(...cards);
}

function renderEconomy() {
  const economy = normalizeEconomyProfile(state.member.economy);
  state.member.economy = economy;
  const property = economy.property;
  const boroughId = property?.boroughId ?? economy.boroughId;
  const apartmentId = property?.apartmentId ?? economy.apartmentId;
  const renterPolicy = calculateMonthlyPolicy(boroughId, economy.jobId, apartmentId, null, economy.career);
  const propertyPreview = property || createPropertyProfile({
    id: 'property-preview', monthId: economy.currentMonthId, boroughId, apartmentId, monthlyRentCents: renterPolicy.rentCents
  });
  const policy = calculateMonthlyPolicy(boroughId, economy.jobId, apartmentId, property, economy.career);
  const ownerPolicy = calculateMonthlyPolicy(boroughId, economy.jobId, apartmentId, propertyPreview, economy.career);
  const ownerCosts = calculatePropertyMonthlyCosts(propertyPreview);
  const projection = calculatePropertyProjection({ property: propertyPreview, months: PROPERTY_POLICY.comparisonMonths });
  const projectedRentCents = renterPolicy.rentCents * projection.monthsProjected;
  const currentEquityCents = calculatePropertyEquityCents(propertyPreview);
  const requiredWalletCents = property ? 0 : propertyPreview.downPaymentCents + Math.max(0, -ownerPolicy.netCashFlowCents);
  const purchaseShortfallCents = Math.max(0, requiredWalletCents - state.member.wallet_cents);
  const nextMonthId = economy.currentMonthId === '9999-12' ? null : nextGameMonthId(economy.currentMonthId);
  const borough = BOROUGH_POLICIES.find((item) => item.id === boroughId);
  const apartment = APARTMENT_OPTIONS.find((item) => item.id === apartmentId);
  const showSetup = economySetupOpen || economy.setupStatus === 'new';
  $('economy-setup-panel').hidden = !showSetup;
  $('economy-setup-summary').hidden = showSetup;
  $('economy-setup-dismiss').textContent = economy.setupStatus === 'new' ? 'Skip for now' : 'Cancel';
  $('economy-setup-borough').value = boroughId;
  const jobSelect = $('economy-setup-job');
  jobSelect.replaceChildren(...JOB_OPTIONS.map((job) => {
    const unlocked = isJobUnlocked(job.id, economy.career);
    const prerequisite = CAREER_COURSES.find(({ id }) => id === job.requiredCourseId);
    const option = createOption(unlocked ? job.name : `${job.name} · locked${prerequisite ? `: complete ${prerequisite.name}` : ''}`, job.id);
    option.disabled = !unlocked;
    return option;
  }));
  jobSelect.value = economy.jobId;
  $('economy-setup-apartment').value = apartmentId;
  $('economy-setup-borough').disabled = Boolean(property);
  $('economy-setup-apartment').disabled = Boolean(property);
  renderCareer(economy);
  $('economy-profile-summary').textContent = `${borough.name} · ${policy.jobName} · ${property ? `Owner · ${policy.apartmentName}` : policy.apartmentName}`;
  $('economy-current-month').textContent = formatGameMonth(economy.currentMonthId);
  $('economy-next-month').textContent = nextMonthId ? formatGameMonth(nextMonthId) : 'Game month limit reached';
  $('economy-forecast-title').textContent = nextMonthId ? `${formatGameMonth(nextMonthId)} estimate` : 'Next-month estimate unavailable';
  $('economy-forecast-borough').textContent = `${borough.name} · ${policy.apartmentName} · ${property ? 'owner' : 'renter'} · fictional policy`;
  $('economy-gross-pay').textContent = formatSignedOrbs(policy.grossPayCents);
  $('economy-tax-withheld').textContent = formatSignedOrbs(-policy.taxWithheldCents);
  $('economy-take-home').textContent = formatSignedOrbs(policy.netPayCents);
  $('economy-housing-label').textContent = property ? 'Monthly owner housing cost' : 'Monthly housing rent';
  $('economy-rent').textContent = formatSignedOrbs(-policy.housingCostCents);
  $('economy-transit').textContent = formatSignedOrbs(-policy.transitCents);
  $('economy-food').textContent = formatSignedOrbs(-policy.foodCents);
  $('economy-utilities').textContent = formatSignedOrbs(-policy.utilitiesCents);
  $('economy-net-flow').textContent = formatSignedOrbs(policy.netCashFlowCents);
  $('economy-savings-interest-estimate').textContent = nextMonthId
    ? formatSignedOrbs(calculateMonthlySavingsInterestCents(state.member.savings_cents)) : '—';
  $('economy-net-metric').dataset.sign = policy.netCashFlowCents >= 0 ? 'positive' : 'negative';
  $('economy-advance-button').disabled = !nextMonthId;
  $('economy-advance-button').textContent = nextMonthId ? 'Advance one month' : 'Game month limit reached';
  $('property-location').textContent = `${borough.name} · ${apartment.name} · fixed in-app example`;
  $('property-status').textContent = property ? 'Owner · local' : 'Renter · local';
  $('property-monthly-rent').textContent = formatOrbs(renterPolicy.rentCents);
  $('property-rent-five-year').textContent = formatOrbs(projectedRentCents);
  $('property-purchase-price').textContent = formatOrbs(propertyPreview.purchasePriceCents);
  $('property-down-payment').textContent = formatOrbs(propertyPreview.downPaymentCents);
  $('property-monthly-owner-cost').textContent = formatOrbs(ownerCosts.totalHousingCostCents);
  $('property-owner-five-year-cost').textContent = formatOrbs(projection.totalHousingCostCents);
  $('property-interest-five-year').textContent = formatOrbs(projection.interestPaidCents);
  $('property-principal-five-year').textContent = formatOrbs(projection.principalPaidCents);
  $('property-equity-five-year').textContent = formatOrbs(projection.equityCents);
  $('property-current-loan').textContent = formatOrbs(property?.remainingLoanCents ?? propertyPreview.originalLoanCents);
  $('property-current-equity').textContent = formatOrbs(currentEquityCents);
  document.querySelector('.property-current-equity-row').hidden = !property;
  $('property-buy-button').hidden = Boolean(property);
  $('property-buy-button').disabled = Boolean(property) || !nextMonthId || purchaseShortfallCents > 0;
  $('property-buy-button').textContent = `Buy in simulation · ${formatOrbs(propertyPreview.downPaymentCents)} down`;
  $('property-sell-button').hidden = !property;
  $('property-sell-button').textContent = `Sell at flat value · ${formatOrbs(currentEquityCents)} to wallet`;
  const ownerNextWalletCents = state.member.wallet_cents + ownerPolicy.netCashFlowCents;
  const ownerCashReserveCents = Math.max(0, -ownerPolicy.netCashFlowCents);
  const ownerCashReserveLabel = ownerCashReserveCents > 0
    ? `a one-month cash reserve of ${formatOrbs(ownerCashReserveCents)} for the projected owner-month shortfall`
    : 'no additional reserve, because projected owner-month cash flow is positive';
  const cashNote = property
    ? ownerNextWalletCents < 0
      ? `The next owner month is blocked: the wallet would be short by ${formatOrbs(Math.abs(ownerNextWalletCents))}. Restore enough local wallet funds first; savings is not used automatically.`
      : `Owned in this browser only. Current estimated equity is ${formatOrbs(currentEquityCents)} at the fixed purchase value. Your next owner month is forecast to leave ${formatOrbs(ownerNextWalletCents)} in the wallet before any separate business settlement.`
    : !nextMonthId
      ? 'The game month limit has been reached, so a new property cannot be purchased.'
      : purchaseShortfallCents > 0
        ? `Not affordable yet: the wallet has ${formatOrbs(state.member.wallet_cents)}; purchase needs ${formatOrbs(propertyPreview.downPaymentCents)} down and ${ownerCashReserveLabel}. Short by ${formatOrbs(purchaseShortfallCents)}. Savings and business cash are excluded.`
        : `Affordable from the local wallet: ${formatOrbs(propertyPreview.downPaymentCents)} down and ${ownerCashReserveLabel}. Savings and business cash stay separate.`;
  $('property-cash-note').textContent = cashNote;
  const lastPosted = economy.history[0];
  const ownerHousingThisMonth = Number.isSafeInteger(lastPosted?.housingCostCents) ? ` · owner housing ${formatOrbs(lastPosted.housingCostCents)}` : '';
  const ownerLoanThisMonth = Number.isSafeInteger(lastPosted?.closingLoanCents) ? ` · remaining home loan ${formatOrbs(lastPosted.closingLoanCents)}` : '';
  $('economy-last-posted').textContent = lastPosted
    ? `Last posted: ${formatGameMonth(lastPosted.monthId)} · net cash flow ${formatSignedOrbs(lastPosted.netCashFlowCents)}${ownerHousingThisMonth}${ownerLoanThisMonth} · savings interest ${formatSignedOrbs(lastPosted.interestCreditCents ?? 0)} · wallet ${formatOrbs(lastPosted.closingWalletCents)} · savings ${formatOrbs(state.member.savings_cents)}.`
    : 'No month posted yet. Your wallet, savings, and posted history stay unchanged until you advance the game clock.';
  setMessage('property-message', property ? 'Property and monthly loan history are saved only in this browser. The simulated home value does not rise.' : 'This is a comparison only; no property or payment exists until you choose Buy in simulation.', property ? 'success' : '');
}


function renderBusinessHistory(business) {
  const list = $('business-history-list');
  const entries = business?.settlements || [];
  if (!entries.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No month settled yet.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'business-history-row';
    row.dataset.monthId = entry.monthId;
    const column = (label, value, detail = '') => {
      const node = document.createElement('div');
      const heading = document.createElement('span'); heading.textContent = label;
      const amount = document.createElement('strong'); amount.textContent = value;
      node.append(heading, amount);
      if (detail) { const note = document.createElement('span'); note.textContent = detail; node.append(note); }
      return node;
    };
    row.append(
      column('Game month', formatGameMonth(entry.monthId)),
      column('Revenue', formatOrbs(entry.revenueCents)),
      column('Operating costs', formatOrbs(entry.operatingCostsCents), `Supplies ${formatOrbs(entry.suppliesCents)} · rent ${formatOrbs(entry.rentCents)} · staff ${formatOrbs(entry.staffCostCents)}${entry.ownerContributionCents ? ` · wallet support ${formatOrbs(entry.ownerContributionCents)}` : ''}`)
    );
    const result = column(entry.netProfitCents < 0 ? 'Operating loss' : 'Operating profit', formatSignedOrbs(entry.netProfitCents), `Business cash ${formatOrbs(entry.closingCashCents)}`);
    result.classList.add('business-history-profit');
    result.dataset.sign = entry.netProfitCents >= 0 ? 'positive' : 'negative';
    row.append(result);
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderBusinessForecast(plan, business) {
  const forecast = calculateBusinessMonthlyResult(plan);
  const economy = normalizeEconomyProfile(state.member.economy);
  const nextMonthId = economy.currentMonthId === '9999-12' ? null : nextGameMonthId(economy.currentMonthId);
  $('business-pnl-month').textContent = nextMonthId ? `${formatGameMonth(nextMonthId)} estimate` : 'Monthly estimate';
  $('business-revenue').textContent = formatOrbs(forecast.revenueCents);
  $('business-supplies').textContent = formatSignedOrbs(-forecast.suppliesCents);
  $('business-rent').textContent = formatSignedOrbs(-forecast.rentCents);
  $('business-staff-cost').textContent = formatSignedOrbs(-forecast.staffCostCents);
  $('business-net-profit').textContent = formatSignedOrbs(forecast.netProfitCents);
  $('business-net-row').dataset.sign = forecast.netProfitCents >= 0 ? 'positive' : 'negative';
  $('business-net-row').querySelector('dt').textContent = forecast.netProfitCents < 0 ? 'Estimated operating loss' : 'Estimated operating profit';
  $('business-pnl-warning').textContent = '';
  $('business-pnl-note').textContent = business
    ? 'Pre-tax estimate. Profit stays in separate business cash; a loss uses business cash first, then the wallet only when affordable.'
    : 'Example assumptions only. Startup and permit costs are one-time launch expenses, not part of monthly operating profit.';
  if (!business) return;

  const businessGapCents = Math.max(0, forecast.operatingCostsCents - forecast.revenueCents - business.cashCents);
  let projectedWalletCents = state.member.wallet_cents;
  if (nextMonthId) {
    try {
      projectedWalletCents = simulateNextMonth({
        currentMonthId: economy.currentMonthId,
        boroughId: economy.boroughId,
        jobId: economy.jobId,
        apartmentId: economy.apartmentId,
        walletCents: state.member.wallet_cents,
        savingsCents: state.member.savings_cents,
        property: economy.property,
        career: economy.career
      }).closingWalletCents;
    } catch { /* The advance handler displays the authoritative validation message. */ }
  }
  const uncoveredCents = Math.max(0, businessGapCents - Math.max(0, projectedWalletCents));
  if (uncoveredCents > 0) {
    $('business-pnl-warning').textContent = `Projected funding shortfall: ${formatOrbs(uncoveredCents)} after sales, business cash, and the next household budget. The month will be blocked unless you adjust the plan or restore enough wallet funds.`;
  } else if (forecast.netProfitCents < 0) {
    $('business-pnl-warning').textContent = `Expected operating loss: ${formatOrbs(Math.abs(forecast.netProfitCents))}. Business cash covers it first; any wallet contribution is checked before the month posts.`;
  } else if (forecast.netProfitCents > 0) {
    $('business-pnl-warning').textContent = `Expected profit ${formatOrbs(forecast.netProfitCents)} will remain in business cash, separate from your wallet.`;
  }
}

function renderBusiness() {
  const business = normalizeBusinessProfile(state.member.business);
  state.member.business = business;
  if (business) {
    businessDraft = { ...business };
    businessDraftMemberId = state.member.id;
  } else if (!businessDraft || businessDraftMemberId !== state.member.id) {
    businessDraft = { ...DEFAULT_BUSINESS_PLAN };
    businessDraftMemberId = state.member.id;
  }
  const plan = business || businessDraft;
  $('business-name').value = plan.name;
  $('business-startup-cost').value = orbsInputValue(plan.startupCostCents);
  $('business-permit-fee').value = orbsInputValue(plan.permitFeeCents);
  $('business-monthly-rent').value = orbsInputValue(plan.monthlyRentCents);
  $('business-supply-cost').value = orbsInputValue(plan.supplyCostPerSaleCents);
  $('business-selling-price').value = orbsInputValue(plan.sellingPriceCents);
  $('business-monthly-sales').value = String(plan.expectedSalesPerMonth);
  $('business-staff-count').value = String(plan.staffCount);
  $('business-staff-pay').value = orbsInputValue(plan.monthlyPayPerStaffCents);
  const isActive = Boolean(business);
  const startupTotalCents = plan.startupCostCents + plan.permitFeeCents;
  $('business-startup-fields').hidden = isActive;
  $('business-startup-cost').disabled = isActive;
  $('business-permit-fee').disabled = isActive;
  $('business-launch-summary').hidden = isActive;
  $('business-active-summary').hidden = !isActive;
  $('business-month-link-wrap').hidden = !isActive;
  $('business-history-section').hidden = !isActive;
  $('business-launch-cost').textContent = formatOrbs(startupTotalCents);
  $('business-launch-summary').querySelector('span').textContent = `Launch cost · setup + permit · wallet ${formatOrbs(state.member.wallet_cents)}`;
  $('business-startup-record').textContent = formatOrbs(business ? business.startupCostCents + business.permitFeeCents : startupTotalCents);
  $('business-cash-balance').textContent = formatOrbs(business?.cashCents || 0);
  $('business-created-month').textContent = business ? formatGameMonth(business.createdMonthId) : 'Not started';
  $('business-last-month').textContent = business?.settlements[0]
    ? formatGameMonth(business.settlements[0].monthId) : 'No month posted';
  $('business-submit').textContent = isActive ? 'Save operating plan' : `Launch business · ${formatOrbs(startupTotalCents)}`;
  renderBusinessForecast(plan, business);
  renderBusinessHistory(business);
}

function onBusinessPlanInput() {
  try {
    const plan = readBusinessPlanFromForm();
    if (!state.member.business) {
      businessDraft = plan;
      businessDraftMemberId = state.member.id;
    }
    const startupTotalCents = plan.startupCostCents + plan.permitFeeCents;
    $('business-launch-cost').textContent = formatOrbs(startupTotalCents);
    $('business-launch-summary').querySelector('span').textContent = `Launch cost · setup + permit · wallet ${formatOrbs(state.member.wallet_cents)}`;
    $('business-submit').textContent = state.member.business ? 'Save operating plan' : `Launch business · ${formatOrbs(startupTotalCents)}`;
    renderBusinessForecast(plan, normalizeBusinessProfile(state.member.business));
    setMessage('business-message', '');
  } catch (error) {
    setMessage('business-message', error.message || 'Check the business plan values.', 'error');
  }
}

function renderRecipientOptions() {
  const select = $('recipient-id');
  if (!select) return;
  const previous = select.value;
  const options = [createOption('Choose a sample member', '')];
  for (const member of state.demo.members.filter((item) => item.id !== state.member.id)) {
    options.push(createOption(`${member.display_name} · ${member.id}`, member.id));
  }
  select.replaceChildren(...options);
  if (state.demo.members.some((member) => member.id === previous && member.id !== state.member.id)) select.value = previous;
}

function renderAdminSummary() {
  const counts = { member: 0, officer: 0, treasurer: 0, admin: 0 };
  for (const member of state.adminMembers) if (Object.hasOwn(counts, member.member_role)) counts[member.member_role]++;
  $('admin-count-members').textContent = String(state.adminMembers.length);
  $('admin-count-admins').textContent = String(counts.admin);
  $('admin-count-officers').textContent = String(counts.officer);
  $('admin-count-treasurers').textContent = String(counts.treasurer);
}

function renderAdminMemberList() {
  const list = $('admin-member-list');
  const search = $('admin-member-search').value.trim().toLocaleLowerCase();
  const roleFilter = $('admin-role-filter').value;
  const filtered = state.adminMembers.filter((member) => {
    const role = String(member.member_role || '');
    const matchesRole = roleFilter === 'all' || role === roleFilter;
    const searchable = `${member.display_name || ''} ${member.member_id || ''} ${roleLabel[role] || role}`.toLocaleLowerCase();
    return matchesRole && (!search || searchable.includes(search));
  });
  $('admin-roster-meta').textContent = `Showing ${filtered.length} of ${state.adminMembers.length} fictional sample members · browser-local only`;
  if (!filtered.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No sample members match those filters.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const member of filtered) {
    const isSelf = member.member_id === state.member.id;
    const row = document.createElement('div'); row.className = 'admin-member-row'; row.dataset.self = String(isSelf);
    const info = document.createElement('div'); info.className = 'admin-member-info';
    const name = document.createElement('strong'); name.textContent = `${member.display_name}${isSelf ? ' (testing profile)' : ''}`;
    const detail = document.createElement('span');
    const date = new Date(member.created_at);
    detail.textContent = `Sample ID: ${member.member_id} · ${Number.isNaN(date.getTime()) ? 'sample record' : `Added ${date.toLocaleDateString()}`}`;
    const badge = document.createElement('span'); badge.className = 'admin-member-role'; badge.textContent = roleLabel[member.member_role] || member.member_role;
    info.append(name, detail, badge);
    const controls = document.createElement('div'); controls.className = 'admin-member-controls';
    const select = document.createElement('select'); select.className = 'control';
    select.setAttribute('aria-label', `Local test role for ${member.display_name}`); select.dataset.currentRole = member.member_role;
    for (const role of roles) select.append(createOption(role.label, role.value));
    select.value = member.member_role;
    const save = document.createElement('button'); save.className = 'btn btn-secondary'; save.type = 'button';
    save.textContent = isSelf ? 'Testing profile' : 'Save local role'; save.dataset.memberId = member.member_id;
    save.disabled = isSelf; select.disabled = isSelf;
    controls.append(select, save); row.append(info, controls); fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderPublicRoster() {
  const list = $('public-roster-list');
  const form = $('public-roster-form');
  const meta = $('public-roster-meta');
  if (!list || !form || !meta) return;

  const canEdit = ['empty', 'loaded'].includes(state.publicRosterStatus);
  form.querySelectorAll('input, select, button[type="submit"]').forEach((control) => { control.disabled = !canEdit; });
  if (state.publicRosterStatus === 'invalid') {
    meta.textContent = 'Saved roster data is unreadable and was left unchanged; editing is disabled to avoid overwriting it.';
  } else if (state.publicRosterStatus === 'unavailable') {
    meta.textContent = 'Browser storage is unavailable; this local draft cannot be saved right now.';
  } else {
    const count = state.publicRoster.entries.length;
    meta.textContent = `${count} ${count === 1 ? 'entry' : 'entries'} · saved only in this browser · not shared`;
  }

  if (!state.publicRoster.entries.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), {
      className: 'empty',
      textContent: 'No entries in this browser-local draft yet.'
    }));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const entry of state.publicRoster.entries) {
    const row = document.createElement('div');
    row.className = 'admin-member-row';
    row.dataset.publicRosterId = entry.id;
    const info = document.createElement('div');
    info.className = 'admin-member-info';
    const alias = document.createElement('strong');
    alias.textContent = entry.alias;
    const detail = document.createElement('span');
    detail.textContent = 'Browser-local draft alias · not linked to the fictional sample roster';
    const badge = document.createElement('span');
    badge.className = 'admin-member-role';
    badge.textContent = PUBLIC_ROSTER_ROLE_OPTIONS.find(({ value }) => value === entry.role)?.label || 'Member';
    info.append(alias, detail, badge);

    const controls = document.createElement('div');
    controls.className = 'admin-member-controls';
    const remove = document.createElement('button');
    remove.className = 'btn btn-secondary';
    remove.type = 'button';
    remove.textContent = 'Remove draft entry';
    remove.setAttribute('aria-label', `Remove ${entry.alias} from the browser-local public roster draft`);
    remove.dataset.publicRosterRemove = entry.id;
    remove.disabled = !canEdit;
    controls.append(remove);
    row.append(info, controls);
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function onPublicRosterSubmit(event) {
  event.preventDefault();
  if (state.member.role !== 'admin') return;
  if (!['empty', 'loaded'].includes(state.publicRosterStatus)) {
    setMessage('public-roster-message', 'The saved local draft is unavailable or invalid, so no change was made.', 'error');
    return;
  }

  const result = addPublicRosterEntry(state.publicRoster, {
    id: createId('public-roster'),
    alias: $('public-roster-alias').value,
    role: $('public-roster-role').value
  });
  if (!result.ok) {
    const message = result.error === 'invalid-roster'
      ? 'The saved local draft is invalid, so no change was made.'
      : result.error === 'roster-full'
        ? 'This browser-local draft has reached its entry limit.'
        : result.error === 'duplicate-id'
          ? 'That local draft ID is already in use; please try again.'
          : 'Enter a public alias of 1–40 characters and choose a listed club role.';
    setMessage('public-roster-message', message, 'error');
    return;
  }

  const saved = savePublicRoster(result.roster, getBrowserStorage());
  if (!saved.ok) {
    setMessage('public-roster-message', 'Browser storage could not save this draft; check storage settings and try again.', 'error');
    return;
  }

  state.publicRoster = saved.roster;
  state.publicRosterStatus = 'loaded';
  $('public-roster-form').reset();
  renderPublicRoster();
  setMessage('public-roster-message', 'Saved in this browser only. This draft has not been shared with the club.', 'success');
}

function onPublicRosterRemove(event) {
  const button = event.target.closest('button[data-public-roster-remove]');
  if (!button || state.member.role !== 'admin' || !['empty', 'loaded'].includes(state.publicRosterStatus)) return;
  const entry = state.publicRoster.entries.find(({ id }) => id === button.dataset.publicRosterRemove);
  if (!entry) return;
  if (!window.confirm(`Remove “${entry.alias}” from this browser-local roster draft? This does not change the fictional sample roster or any shared club data.`)) return;

  const updatedRoster = removePublicRosterEntry(state.publicRoster, entry.id);
  if (!updatedRoster) {
    setMessage('public-roster-message', 'The saved local draft is invalid, so no change was made.', 'error');
    return;
  }

  const saved = savePublicRoster(updatedRoster, getBrowserStorage());
  if (!saved.ok) {
    setMessage('public-roster-message', 'Browser storage could not save this change; the draft entry was not removed.', 'error');
    return;
  }

  state.publicRoster = saved.roster;
  state.publicRosterStatus = 'loaded';
  renderPublicRoster();
  setMessage('public-roster-message', 'Removed from this browser-local draft only.', 'success');
}

function renderActivity() {
  const list = $('activity-list');
  const entries = [...state.member.activity].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 12);
  if (!entries.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No local activity yet.' }));
    return;
  }
  const icons = {
    move: 'arrow-left-right', trade: 'chart-no-axes-combined', transfer: 'arrow-right-left', opening: 'arrow-right-left',
    paycheck: 'banknote', tax: 'receipt', rent: 'house', transit: 'train-front', food: 'shopping-basket', utilities: 'receipt',
    'business-startup': 'banknote', 'business-settlement': 'banknote',
    'property-purchase': 'house', 'property-payment': 'house', 'property-sale': 'receipt'
  };
  const iconMap = { ArrowLeftRight, ArrowRightLeft, ChartNoAxesCombined, Banknote, Receipt, House, TrainFront, ShoppingBasket };
  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    const row = document.createElement('div'); row.className = 'activity-row';
    const icon = document.createElement('div'); icon.className = 'activity-icon'; icon.setAttribute('aria-hidden', 'true');
    const iconNode = document.createElement('i'); iconNode.setAttribute('data-lucide', icons[entry.kind] || 'arrow-right-left'); icon.append(iconNode);
    const detail = document.createElement('div'); detail.className = 'activity-detail';
    const title = document.createElement('div'); title.className = 'activity-title'; title.textContent = entry.memo;
    const meta = document.createElement('div'); meta.className = 'activity-meta';
    const date = new Date(entry.created_at);
    const kind = {
      move: 'Local account move', trade: 'Fictional trade', transfer: 'Local testing transfer', opening: 'Sample starting balance',
      paycheck: 'Fictional game paycheck', tax: 'In-app tax withholding', rent: 'Simulated room-share rent',
      transit: 'Simulated transit bill', food: 'Simulated food bill', utilities: 'Simulated utilities bill',
      'business-startup': 'Fictional business launch cost', 'business-settlement': 'Fictional monthly business P&L',
      'property-purchase': 'Fictional local property down payment', 'property-payment': 'Fictional monthly mortgage, tax, and upkeep',
      'property-sale': 'Fictional local property sale'
    }[entry.kind] || 'Local activity';
    meta.textContent = `${kind} · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
    const value = document.createElement('div');
    const amount = Number(entry.amount_cents || 0);
    value.className = `activity-amount ${amount >= 0 ? 'positive' : 'negative'}`;
    value.textContent = entry.kind === 'move' ? formatOrbs(Math.abs(amount)) : `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatOrbs(Math.abs(amount))}`;
    detail.append(title, meta); row.append(icon, detail, value); fragment.append(row);
  }
  list.replaceChildren(fragment);
  createIcons({ icons: iconMap, attrs: { 'stroke-width': '1.8' } });
}

function renderMarket() {
  const table = $('market-table');
  const fragment = document.createDocumentFragment();
  $('market-month').textContent = `Fictional market month: ${formatGameMonth(state.market.currentMonthId)}. Prices move only when a game month successfully posts.`;
  for (const asset of state.marketAssets) {
    const quote = state.quoteBySymbol.get(asset.symbol);
    const row = document.createElement('tr');
    const assetCell = document.createElement('td');
    const assetName = document.createElement('strong'); assetName.textContent = `${asset.name} (${asset.symbol})`;
    const sector = document.createElement('span'); sector.className = 'market-sector'; sector.textContent = `${asset.sector} · Fictional`;
    assetCell.append(assetName, sector);
    const priceCell = document.createElement('td'); priceCell.className = 'market-price';
    const price = document.createElement('strong'); price.textContent = formatOrbs(quote.price_cents);
    const change = document.createElement('span');
    change.className = `market-change${quote.change_bps > 0 ? ' positive' : quote.change_bps < 0 ? ' negative' : ''}`;
    change.textContent = quote.change_bps === 0 ? 'No move this game month' : `${formatSignedPercentBps(quote.change_bps)} this game month`;
    priceCell.append(price, change);
    const scenarioCell = document.createElement('td'); scenarioCell.className = 'market-scenario'; scenarioCell.textContent = quote.scenario_label;
    row.append(assetCell, priceCell, scenarioCell); fragment.append(row);
  }
  table.replaceChildren(fragment);
  const select = $('trade-symbol');
  const selected = select.value;
  select.replaceChildren(...state.marketAssets.map((asset) => createOption(`${asset.name} (${asset.symbol})`, asset.symbol)));
  if (state.marketAssets.some((asset) => asset.symbol === selected)) select.value = selected;
  $('market-fee-note').textContent = 'Practice fee: 0.50% per trade. The amount uses this browser’s current fictional price.';
}

function renderPositions() {
  const list = $('positions-list');
  const summary = $('portfolio-summary');
  try {
    const totals = calculatePortfolioTotalsCents(
      state.positions,
      state.market.quotes,
      state.member.realized_investment_pl_cents
    );
    summary.textContent = `Open value ${formatOrbs(totals.currentValueCents)} · Fee-inclusive cost basis ${formatOrbs(totals.costBasisCents)} · Unrealized ${formatSignedOrbs(totals.unrealizedGainLossCents)} · Realized ${formatSignedOrbs(totals.realizedGainLossCents)}`;
  } catch {
    summary.textContent = 'Portfolio totals are outside the supported local sample range.';
  }
  if (!state.positions.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No sample classroom shares are recorded yet.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const position of state.positions) {
    const row = document.createElement('div'); row.className = 'position-row';
    const detail = document.createElement('div'); detail.className = 'position-detail';
    const asset = state.marketAssets.find((item) => item.symbol === position.symbol);
    const name = document.createElement('strong'); name.textContent = `${asset?.name || position.symbol} (${position.symbol})`;
    const quote = state.quoteBySymbol.get(position.symbol);
    let currentValueCents;
    let gainLossCents;
    try {
      currentValueCents = calculatePositionValueCents(position, quote);
      gainLossCents = calculatePositionGainLossCents(position, quote);
    } catch { continue; }
    const shares = document.createElement('span'); shares.textContent = `${Number(position.shares).toLocaleString('en-US')} ${Number(position.shares) === 1 ? 'share' : 'shares'} · fee-inclusive cost basis ${formatOrbs(position.cost_basis_cents)}`;
    const gainLoss = document.createElement('span');
    gainLoss.className = gainLossCents > 0 ? 'positive' : gainLossCents < 0 ? 'negative' : '';
    gainLoss.textContent = `Open gain/loss ${formatSignedOrbs(gainLossCents)}`;
    detail.append(name, shares, gainLoss);
    const value = document.createElement('strong'); value.textContent = formatOrbs(currentValueCents);
    row.append(detail, value); fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderTrades() {
  const list = $('trade-history');
  if (!state.recentTrades.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No local trades are recorded yet.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const trade of state.recentTrades.slice(0, 8)) {
    const row = document.createElement('div'); row.className = 'trade-history-row';
    const detail = document.createElement('div'); detail.className = 'position-detail';
    const title = document.createElement('strong'); title.textContent = `${trade.side === 'buy' ? 'Bought' : 'Sold'} ${Number(trade.shares).toLocaleString('en-US')} ${trade.symbol}`;
    const meta = document.createElement('span');
    const date = new Date(trade.placed_at);
    const realized = Number.isSafeInteger(trade.realized_pl_cents)
      ? ` · realized ${formatSignedOrbs(trade.realized_pl_cents)}` : '';
    meta.textContent = `${formatOrbs(trade.price_cents)} fictional price · ${formatOrbs(trade.fee_cents)} practice fee${realized} · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
    detail.append(title, meta); row.append(detail); fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function updateTradeEstimate() {
  const quote = state.quoteBySymbol.get($('trade-symbol').value);
  const output = $('trade-estimate');
  if (!quote) { output.textContent = 'Choose a fictional classroom asset.'; return; }
  try {
    const shares = BigInt(parseShares($('trade-shares').value));
    const gross = BigInt(quote.price_cents) * shares;
    const fee = (gross * BigInt(state.tradeFeeBps) + 5000n) / 10000n;
    const total = $('trade-side').value === 'buy' ? gross + fee : gross - fee;
    output.textContent = `Practice estimate: ${formatOrbs(total.toString())} ${$('trade-side').value === 'buy' ? 'wallet cost' : 'wallet proceeds'}, including ${formatOrbs(fee.toString())} fee. No live quote or server is used.`;
  } catch {
    output.textContent = 'Enter a whole-share quantity to preview the fictional local fixture.';
  }
}

function hasGoalSavingsBalance(goal) {
  return Number.isSafeInteger(goal.saved_cents) && goal.saved_cents >= 0;
}

function assignedGoalSavingsCents(member = state.member, exceptGoalId = null) {
  let assigned = 0;
  for (const goal of member.goals) {
    if (goal.id === exceptGoalId || !hasGoalSavingsBalance(goal)) continue;
    assigned += goal.saved_cents;
    if (!Number.isSafeInteger(assigned)) return Number.MAX_SAFE_INTEGER;
  }
  return assigned;
}

function contributionBalanceCents(goal) {
  if (hasGoalSavingsBalance(goal)) return goal.saved_cents;
  return Math.max(0, state.member.savings_cents - assignedGoalSavingsCents(state.member, goal.id));
}

function goalContributionMessage(goalId, message, kind = '') {
  const form = [...$('savings-goal-list').querySelectorAll('form[data-goal-contribution]')]
    .find((item) => item.dataset.goalId === goalId);
  const status = form?.querySelector('[data-goal-message]');
  if (!status) return;
  status.textContent = message;
  status.className = `form-message${kind ? ` ${kind}` : ''}`;
}

function renderSavingsGoals() {
  const list = $('savings-goal-list');
  if (!state.savingsGoals.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No savings targets yet. Add one to get started.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const [index, goal] of state.savingsGoals.entries()) {
    const target = Number(goal.target_cents);
    const isFundedGoal = hasGoalSavingsBalance(goal);
    const balance = isFundedGoal ? goal.saved_cents : state.member.savings_cents;
    const contributionBalance = contributionBalanceCents(goal);
    const remaining = Number.isSafeInteger(target) ? Math.max(0, target - contributionBalance) : 0;
    const contributionLimit = Math.min(remaining, state.member.wallet_cents);
    const progress = target > 0 ? Math.max(0, Math.min(100, Math.round((balance / target) * 100))) : 0;
    const row = document.createElement('article'); row.className = 'goal-row';
    const header = document.createElement('div'); header.className = 'goal-header';
    const title = document.createElement('strong'); title.className = 'goal-name'; title.textContent = goal.goal_name;
    const actions = document.createElement('div'); actions.className = 'goal-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'copy-btn'; edit.dataset.goalAction = 'edit'; edit.dataset.goalId = goal.id; edit.textContent = 'Edit';
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'copy-btn'; remove.dataset.goalAction = 'delete'; remove.dataset.goalId = goal.id; remove.textContent = 'Delete';
    actions.append(edit, remove); header.append(title, actions);
    const detail = document.createElement('div'); detail.className = 'goal-progress-label';
    detail.textContent = `${formatOrbs(balance)} of ${formatOrbs(target)} · ${progress}% · ${isFundedGoal ? 'goal funds reserved' : 'legacy shared savings display'}`;
    const bar = document.createElement('progress'); bar.className = 'goal-progress'; bar.max = 100; bar.value = progress; bar.setAttribute('aria-label', `${goal.goal_name}: ${progress}% of local testing target`);
    const contributionForm = document.createElement('form');
    contributionForm.className = 'goal-contribution-form';
    contributionForm.dataset.goalContribution = 'true';
    contributionForm.dataset.goalId = String(goal.id);
    const contributionLabel = document.createElement('label');
    contributionLabel.htmlFor = `goal-contribution-${index}`;
    contributionLabel.textContent = 'Contribute from wallet';
    const contributionInput = document.createElement('input');
    contributionInput.className = 'control';
    contributionInput.id = `goal-contribution-${index}`;
    contributionInput.name = 'amount';
    contributionInput.type = 'number';
    contributionInput.min = '0.01';
    contributionInput.max = `${Math.floor(contributionLimit / 100)}.${String(contributionLimit % 100).padStart(2, '0')}`;
    contributionInput.step = '0.01';
    contributionInput.inputMode = 'decimal';
    contributionInput.placeholder = '0.00';
    contributionInput.required = true;
    const contributionButton = document.createElement('button');
    contributionButton.className = 'btn btn-secondary';
    contributionButton.type = 'submit';
    contributionButton.textContent = 'Contribute';
    contributionButton.disabled = contributionLimit < 1;
    const contributionHelp = document.createElement('span');
    contributionHelp.className = 'muted small goal-contribution-help';
    contributionHelp.textContent = `Up to ${formatOrbs(contributionLimit)} · wallet ${formatOrbs(state.member.wallet_cents)}`;
    const contributionStatus = document.createElement('div');
    contributionStatus.className = 'form-message goal-contribution-message';
    contributionStatus.dataset.goalMessage = 'true';
    contributionStatus.setAttribute('role', 'status');
    contributionStatus.setAttribute('aria-live', 'polite');
    contributionForm.append(contributionLabel, contributionInput, contributionButton, contributionHelp, contributionStatus);
    row.append(header, detail, bar, contributionForm); fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderProposals() {
  const list = $('proposal-list');
  if (!state.proposals.length) {
    list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No local testing ideas yet. Add one to see how the form works.' }));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const proposal of state.proposals) {
    const row = document.createElement('article'); row.className = 'proposal-row';
    const head = document.createElement('div'); head.className = 'proposal-head';
    const title = document.createElement('strong'); title.className = 'proposal-name'; title.textContent = proposal.business_name;
    const status = document.createElement('span'); status.className = 'proposal-status local-demo'; status.textContent = 'Saved in this browser';
    head.append(title, status);
    const meta = document.createElement('div'); meta.className = 'proposal-meta';
    const date = new Date(proposal.created_at); const category = String(proposal.category || 'other').replaceAll('_', ' ');
    meta.textContent = `${category.charAt(0).toUpperCase()}${category.slice(1)} · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
    const problem = document.createElement('p'); problem.className = 'proposal-copy'; problem.textContent = proposal.problem_statement;
    const details = document.createElement('details'); details.className = 'proposal-details';
    const summary = document.createElement('summary'); summary.textContent = 'View offering and first steps';
    const offering = document.createElement('p'); offering.textContent = `Offering: ${proposal.offering}`;
    const plan = document.createElement('p'); plan.textContent = `First steps: ${proposal.operating_plan}`;
    details.append(summary, offering, plan); row.append(head, meta, problem, details); fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function updateSavingsPlanner() {
  const select = $('savings-planner-goal');
  const output = $('savings-planner-result');
  if (!select || !output) return;
  const goal = state.member.goals.find((item) => item.id === select.value);
  if (!goal) {
    output.textContent = 'Add a savings goal above to preview a fictional local plan.';
    return;
  }
  try {
    const rawAmount = $('savings-planner-contribution').value.trim();
    const amount = rawAmount ? parseCents(rawAmount) : 0;
    const plan = calculateSavingsPlan({
      targetCents: Number(goal.target_cents),
      savedCents: contributionBalanceCents(goal),
      monthlyContributionCents: amount,
      walletCents: state.member.wallet_cents
    });
    if (plan.isComplete) {
      output.textContent = `“${goal.goal_name}” is already funded at ${formatOrbs(plan.remainingCents)} remaining. No contribution is suggested and the local wallet would not change. Fictional estimate only; interest is not included.`;
      return;
    }
    const monthLabel = plan.months === 1 ? 'month' : 'months';
    const firstContributionNote = plan.firstContributionCents < amount
      ? `The first contribution is capped at ${formatOrbs(plan.firstContributionCents)} to finish the goal.`
      : `The first contribution is ${formatOrbs(plan.firstContributionCents)}.`;
    const walletNote = state.member.wallet_cents < 0
      ? `The local wallet is already negative at ${formatOrbs(state.member.wallet_cents)}; after that first contribution it would be ${formatOrbs(plan.walletAfterFirstContributionCents)}. No wallet funds are treated as available.`
      : plan.walletAfterFirstContributionCents < 0
        ? `That first contribution would leave the local wallet at ${formatOrbs(plan.walletAfterFirstContributionCents)}.`
        : `That first contribution would leave ${formatOrbs(plan.walletAfterFirstContributionCents)} in the local wallet (${plan.contributionPercentOfWallet}% of today’s wallet).`;
    output.textContent = `${formatOrbs(amount)} per month could reach “${goal.goal_name}” in about ${plan.months} ${monthLabel}, with ${formatOrbs(plan.remainingCents)} left to fund. ${firstContributionNote} ${walletNote} Fictional estimate only; interest is not included.`;
  } catch (error) {
    output.textContent = error.message || 'Enter a positive monthly contribution to preview this fictional plan.';
  }
}

function renderSavingsPlanner() {
  const select = $('savings-planner-goal');
  if (!select) return;
  const previousGoalId = select.value;
  select.replaceChildren(createOption('Choose a local goal', ''));
  for (const goal of state.member.goals) select.append(createOption(goal.goal_name, goal.id));
  select.value = state.member.goals.some((goal) => goal.id === previousGoalId)
    ? previousGoalId
    : (state.member.goals[0]?.id || '');
  updateSavingsPlanner();
}

function renderProfile() {
  $('member-name').textContent = state.member.display_name;
  $('club-label').textContent = 'Business & Finance Club · local testing';
  $('role-pill').textContent = `${roleLabel[state.member.role] || 'Member'} · local testing`;
  $('profile-name').textContent = state.member.display_name;
  $('profile-role').textContent = `${roleLabel[state.member.role] || 'Member'} (local testing)`;
  $('profile-id').textContent = state.member.id;
  $('account-access-value').textContent = 'Browser-local testing · no account or sign-in';
  $('user-email').textContent = 'Browser-local testing';
  $('user-avatar').textContent = state.member.display_name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || 'D';
  const wealth = calculateMemberWealth({
    walletCents: state.member.wallet_cents,
    savingsCents: state.member.savings_cents,
    positions: state.positions,
    quotes: state.market.quotes,
    property: state.member.economy?.property,
    business: state.member.business
  });
  $('profile-net-worth').textContent = formatOrbs(wealth.netWorthCents);
  $('profile-assets').textContent = formatOrbs(wealth.totalAssetsCents);
  $('profile-liabilities').textContent = formatOrbs(wealth.totalLiabilitiesCents);
  $('profile-wallet').textContent = formatOrbs(wealth.walletCents);
  $('profile-savings').textContent = formatOrbs(wealth.savingsCents);
  $('profile-investments').textContent = formatOrbs(wealth.investmentValueCents);
  $('profile-property-equity').textContent = formatOrbs(wealth.propertyEquityCents);
  $('profile-business-cash').textContent = formatOrbs(wealth.businessCashCents);
  $('profile-wealth-tier').textContent = `Fictional tier · ${wealth.socialClass.label}`;
  $('profile-net-worth-metric').dataset.sign = wealth.netWorthCents < 0 ? 'negative' : 'positive';
  $('profile-wealth-policy').textContent = wealth.socialClassPolicyNote;
}

function renderCashCushion() {
  const overview = $('overview-page');
  let card = overview.querySelector('.cash-cushion-card');
  if (!card) {
    card = document.createElement('section');
    card.className = 'panel economy-card cash-cushion-card';
    card.setAttribute('aria-label', 'Household cash cushion');

    const heading = document.createElement('div');
    heading.className = 'economy-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'economy-kicker';
    kicker.textContent = 'HOUSEHOLD CASH · FICTIONAL';
    const title = document.createElement('h2');
    title.textContent = 'Household cash cushion';
    const intro = document.createElement('p');
    intro.className = 'card-intro';
    intro.textContent = 'See how many months of current household bills your available cash could cover without future income.';
    copy.append(kicker, title, intro);
    const badge = document.createElement('span');
    badge.className = 'pill economy-policy-label';
    badge.textContent = 'Read-only estimate';
    heading.append(copy, badge);

    const metrics = document.createElement('dl');
    metrics.className = 'economy-metrics';
    for (const [label, key] of [
      ['Wallet available', 'wallet'],
      ['Unassigned savings', 'savings'],
      ['Household bills · monthly', 'bills'],
      ['Bills covered', 'coverage']
    ]) {
      const metric = document.createElement('div');
      metric.className = 'economy-metric';
      const term = document.createElement('dt');
      term.textContent = label;
      const value = document.createElement('dd');
      value.dataset.cashCushionValue = key;
      metric.append(term, value);
      metrics.append(metric);
    }

    const progressLabel = document.createElement('p');
    progressLabel.className = 'economy-label';
    progressLabel.textContent = 'Coverage of one month of household bills';
    const progress = document.createElement('progress');
    progress.className = 'goal-progress full';
    progress.max = 100;
    progress.value = 0;
    progress.dataset.cashCushionProgress = 'true';
    progress.setAttribute('aria-label', 'Available cash coverage of one month of household bills');
    const note = document.createElement('p');
    note.className = 'economy-policy-note';
    note.textContent = 'This read-only estimate adds non-negative wallet cash to savings not reserved for funded goals, then compares it with the current fictional household bills. It excludes future paychecks, business cash, and investments; no Orbs are moved.';

    card.append(heading, metrics, progressLabel, progress, note);
    $('economy-title')?.closest('.economy-card')?.after(card);
  }

  const economy = normalizeEconomyProfile(state.member.economy);
  const policy = calculateMonthlyPolicy(
    economy.boroughId, economy.jobId, economy.apartmentId, economy.property, economy.career
  );
  const walletCents = Math.max(0, state.member.wallet_cents);
  const savingsCents = Math.max(0, state.member.savings_cents);
  const unassignedSavingsCents = Math.max(0, savingsCents - assignedGoalSavingsCents(state.member));
  const availableCents = BigInt(walletCents) + BigInt(unassignedSavingsCents);
  const monthsCovered = Number(availableCents) / policy.totalBillsCents;
  const roundedMonths = Math.round(monthsCovered * 10) / 10;
  const coverageLabel = monthsCovered < 0.1
    ? '<0.1 month'
    : `${roundedMonths.toFixed(1)} ${roundedMonths === 1 ? 'month' : 'months'}`;
  const percentOfMonth = Math.min(100, Math.round(monthsCovered * 100));
  const values = Object.fromEntries(
    [...card.querySelectorAll('[data-cash-cushion-value]')]
      .map((node) => [node.dataset.cashCushionValue, node])
  );

  values.wallet.textContent = formatOrbs(walletCents);
  values.savings.textContent = formatOrbs(unassignedSavingsCents);
  values.bills.textContent = formatOrbs(policy.totalBillsCents);
  values.coverage.textContent = coverageLabel;
  const progress = card.querySelector('[data-cash-cushion-progress]');
  progress.value = percentOfMonth;
  progress.setAttribute(
    'aria-label', `${percentOfMonth}% of one month of current household bills covered by available cash`
  );
}

function renderAll() {
  syncStateFromDemo();
  $('portal-view').hidden = false;
  $('user-area').hidden = false;
  $('admin-tools-view').hidden = state.member.role !== 'admin';
  $('investing-view').hidden = false;
  $('proposals-view').hidden = false;
  $('savings-goals-view').hidden = false;
  setPortalNavigation();
  renderProfile();
  renderBalances();
  renderEconomy();
  renderCashCushion();
  renderBusiness();
  renderRecipientOptions();
  renderActivity();
  renderMarket();
  renderPositions();
  renderTrades();
  renderProposals();
  renderSavingsGoals();
  renderSavingsPlanner();
  renderAdminSummary();
  if (state.member.role === 'admin') {
    renderAdminMemberList();
    renderPublicRoster();
  }
  showAdminPanel(state.adminActivePanel);
  $('portal-summary').textContent = 'Fictional data for this browser only · not shared with club members.';
  $('wallet-actions-help').textContent = 'Local actions change only browser-local sample data.';
  $('transfer-intro').textContent = 'Choose a fictional sample member and amount. The change stays in this browser and is not sent to anyone.';
  $('recipient-help').textContent = 'These sample IDs are local testing records, not real member accounts.';
  $('recipient-id').previousElementSibling.textContent = 'Sample recipient';
  $('recipient-id').placeholder = 'Choose a sample member';
  $('move-intro').textContent = 'Try moving fictional Orbs between the local wallet and savings balance. The change is local only.';
  $('goal-list-intro').textContent = 'Goal balances are earmarks within local savings, capped at each target and protected from savings-to-wallet withdrawals. A fictional 2% APR applies to total savings; interest is credited to general savings, not individual goals. Older targets keep their shared-savings display until first funded.';
  $('trade-intro').textContent = 'Whole shares only. This local version uses fixed fictional prices and updates this browser’s sample balance and positions.';
  $('positions-intro').textContent = 'Sample positions in this local testing app only.';
  $('trades-intro').textContent = 'Local records made with fictional fixture prices; no live data or real securities.';
  $('member-profile-intro').textContent = 'This sample profile exists only in the local testing app. Do not share this sample ID as a real club account.';
  $('activity-title').textContent = 'Local activity';
  $('transfer-title').textContent = 'Record a local transfer';
  $('move-title').textContent = 'Move between wallet and savings';
  $('transfer-button').textContent = 'Save local transfer';
  $('move-button').textContent = 'Save local move';
  $('trade-button').disabled = false;
  $('trade-button').textContent = 'Save fictional trade';
  $('proposal-button').textContent = 'Save local testing idea';
  $('market-disclaimer').textContent = 'Local investing practice only: every asset and price is fictional. Trades change only the sample data in this browser; there is no live market, brokerage, bank connection, cash, or real-money transaction.';
  $('proposal-disclaimer').textContent = 'Local testing intake only: an idea is saved in this browser and is not sent for review, approval, funding, or launch.';
  $('proposal-intro').textContent = 'Try entering a fictional business idea. It is stored only in this browser; no club leader receives or reviews it.';
  $('proposal-list-intro').textContent = 'These ideas are saved in this browser; they are not submissions to the club.';
  $('market-fee-note').textContent = 'Practice fee: 0.50% per trade. The amount is calculated locally from a fixed fictional price.';
  $('portal-status').className = 'status-box';
  $('portal-status').textContent = 'SOLO TESTING · LOCAL DATA · Sample Orbs, members, trades, and proposals stay in this browser and do not affect the real club.';
  const persona = $('demo-persona-select');
  if (persona) persona.value = state.member.id;
  setStorageNotice();
}

function resetGoalForm() {
  $('savings-goal-form').reset();
  state.editingGoalId = null;
  $('savings-goal-submit').textContent = 'Create savings goal';
  $('savings-goal-cancel').hidden = true;
  setMessage('savings-goal-message', '');
}

function editGoal(goal) {
  state.editingGoalId = goal.id;
  $('savings-goal-name').value = goal.goal_name;
  const target = Number(goal.target_cents);
  $('savings-goal-target').value = `${Math.floor(target / 100)}.${String(target % 100).padStart(2, '0')}`;
  $('savings-goal-submit').textContent = 'Save local changes';
  $('savings-goal-cancel').hidden = false;
  setMessage('savings-goal-message', 'Editing this browser-local testing goal only.');
  $('savings-goal-name').focus();
}

function renderLocalState(message = localSavedMessage()) {
  saveDemoState();
  renderAll();
  $('portal-status').textContent = message;
}

function onEconomySetupSubmit(event) {
  event.preventDefault();
  const existingEconomy = normalizeEconomyProfile(state.member.economy);
  const boroughId = existingEconomy.property?.boroughId ?? $('economy-setup-borough').value;
  const jobId = $('economy-setup-job').value;
  const apartmentId = existingEconomy.property?.apartmentId ?? $('economy-setup-apartment').value;
  if (!boroughIds.has(boroughId) || !jobIds.has(jobId) || !apartmentIds.has(apartmentId)) {
    setMessage('economy-message', 'Choose a listed borough, in-app job, and apartment type.', 'error');
    return;
  }
  if (!isJobUnlocked(jobId, existingEconomy.career)) {
    setMessage('economy-message', 'Complete the listed in-app training before choosing this fictional job.', 'error');
    return;
  }

  state.member.economy = {
    ...existingEconomy,
    boroughId,
    jobId,
    apartmentId,
    setupStatus: 'complete'
  };
  economySetupOpen = false;
  renderLocalState('Saved your fictional home setup. The forecast changed; balances, history, and game month did not.');
  setMessage('economy-message', 'Choices saved locally. Your forecast updated; no balance or posted history changed.', 'success');
  $('economy-setup-edit').focus();
}

function onEconomySetupDismiss() {
  const economy = normalizeEconomyProfile(state.member.economy);
  economySetupOpen = false;
  if (economy.setupStatus === 'new') {
    state.member.economy = { ...economy, setupStatus: 'skipped' };
    renderLocalState('Setup skipped. The current fictional defaults remain active, and you can edit them any time.');
    setMessage('economy-message', 'Setup skipped. Your current choices remain in place; use Edit choices whenever you want.', 'success');
  } else {
    renderEconomy();
    setMessage('economy-message', 'Editing closed without saving. Your previous choices and forecast remain unchanged.');
  }
  $('economy-setup-edit').focus();
}

function onEconomySetupEdit() {
  economySetupOpen = true;
  renderEconomy();
  $(normalizeEconomyProfile(state.member.economy).property ? 'economy-setup-job' : 'economy-setup-borough').focus();
}

function onCareerCourseStart(event) {
  const button = event.target.closest?.('button[data-career-course]');
  if (!button || button.disabled) return;
  const course = CAREER_COURSES.find(({ id }) => id === button.dataset.careerCourse);
  if (!course) return;
  const economy = normalizeEconomyProfile(state.member.economy);
  try {
    const career = startCareerCourse(course.id, economy.career);
    state.member.economy = { ...economy, career };
    renderLocalState(`Started ${course.name}. This free in-app course progresses only when a monthly paycheck successfully posts.`);
    setMessage('career-message', `${course.name} started. Progress advances only after a successful monthly settlement. No Orbs are charged.`, 'success');
  } catch (error) {
    setMessage('career-message', error.message || 'This in-app training course could not be started.', 'error');
  }
}

function onPropertyPurchase() {
  const economy = normalizeEconomyProfile(state.member.economy);
  if (economy.property) { setMessage('property-message', 'This local profile already owns the simulated home.', 'error'); return; }
  if (economy.currentMonthId === '9999-12') { setMessage('property-message', 'The game month limit has been reached, so no property can be purchased.', 'error'); return; }
  try {
    const rentPolicy = calculateMonthlyPolicy(economy.boroughId, economy.jobId, economy.apartmentId, null, economy.career);
    const property = createPropertyProfile({
      id: createId('property'),
      monthId: economy.currentMonthId,
      boroughId: economy.boroughId,
      apartmentId: economy.apartmentId,
      monthlyRentCents: rentPolicy.rentCents
    });
    const ownerPolicy = calculateMonthlyPolicy(economy.boroughId, economy.jobId, economy.apartmentId, property, economy.career);
    const cashBufferCents = Math.max(0, -ownerPolicy.netCashFlowCents);
    const requiredWalletCents = property.downPaymentCents + cashBufferCents;
    if (state.member.wallet_cents < requiredWalletCents) {
      setMessage('property-message', `Not enough local wallet funds. Buy needs ${formatOrbs(property.downPaymentCents)} down plus ${formatOrbs(cashBufferCents)} for a one-month household buffer; the shortfall is ${formatOrbs(requiredWalletCents - state.member.wallet_cents)}. Savings and business cash are not used.`, 'error');
      return;
    }
    const openingWalletCents = state.member.wallet_cents - property.downPaymentCents;
    const preview = simulateNextMonth({
      currentMonthId: economy.currentMonthId,
      boroughId: economy.boroughId,
      jobId: economy.jobId,
      apartmentId: economy.apartmentId,
      walletCents: openingWalletCents,
      savingsCents: state.member.savings_cents,
      property,
      career: economy.career
    });
    if (preview.closingWalletCents < 0) {
      setMessage('property-message', `The next owner month would need another ${formatOrbs(Math.abs(preview.closingWalletCents))} in the local wallet. No purchase was made.`, 'error');
      return;
    }
    state.member.wallet_cents = openingWalletCents;
    state.member.economy = { ...economy, property, setupStatus: 'complete' };
    economySetupOpen = false;
    addActivity(state.member, 'property-purchase', `Bought the fixed fictional ${economy.boroughId} home for ${formatOrbs(property.purchasePriceCents)} · wallet down payment ${formatOrbs(property.downPaymentCents)} · loan ${formatOrbs(property.originalLoanCents)}`, -property.downPaymentCents);
    renderLocalState('Bought a fictional property in this browser only. The down payment came from the local wallet; no real payment was made.');
    setMessage('property-message', `Local simulation purchase complete. The ${formatOrbs(property.downPaymentCents)} down payment came from the wallet; monthly mortgage, tax, upkeep, and loan reduction will post with the next household month.`, 'success');
  } catch (error) {
    setMessage('property-message', error.message || 'This fictional property scenario could not be started.', 'error');
  }
}

function onPropertySale() {
  const economy = normalizeEconomyProfile(state.member.economy);
  if (!economy.property) { setMessage('property-message', 'There is no simulated property to sell.', 'error'); return; }
  try {
    const equityCents = calculatePropertyEquityCents(economy.property);
    const walletCents = state.member.wallet_cents + equityCents;
    if (!Number.isSafeInteger(walletCents)) throw new RangeError('The local wallet would exceed the supported range.');
    state.member.wallet_cents = walletCents;
    state.member.economy = { ...economy, property: null };
    addActivity(state.member, 'property-sale', `Sold the fictional home at its unchanged purchase value · remaining loan ${formatOrbs(economy.property.remainingLoanCents)} · proceeds after loan ${formatOrbs(equityCents)}`, equityCents);
    renderLocalState('Sold the fictional home at its unchanged in-app value. Proceeds stayed in this browser; no real property or payment was involved.');
    setMessage('property-message', `Local sale complete. ${formatOrbs(equityCents)} estimated equity was returned to the wallet; no appreciation or selling fees were included.`, 'success');
  } catch (error) {
    setMessage('property-message', error.message || 'This fictional property could not be sold.', 'error');
  }
}


function onEconomyAdvance() {
  const economy = normalizeEconomyProfile(state.member.economy);
  let settlement;
  let businessResult = null;
  let marketAdvance;
  const business = normalizeBusinessProfile(state.member.business);
  try {
    const targetMonthId = nextGameMonthId(economy.currentMonthId);
    if (economy.lastSettledMonthId === targetMonthId || economy.history.some((entry) => entry.monthId === targetMonthId)) {
      setMessage('economy-message', `${formatGameMonth(targetMonthId)} was already posted locally; no second credit was applied.`, 'error');
      return;
    }
    settlement = simulateNextMonth({
      currentMonthId: economy.currentMonthId,
      boroughId: economy.boroughId,
      jobId: economy.jobId,
      apartmentId: economy.apartmentId,
      walletCents: state.member.wallet_cents,
      savingsCents: state.member.savings_cents,
      property: economy.property,
      career: economy.career
    });
    if (economy.property && settlement.closingWalletCents < 0) {
      setMessage('economy-message', `${formatGameMonth(settlement.monthId)} was not advanced: the owner household budget would leave the wallet short by ${formatOrbs(Math.abs(settlement.closingWalletCents))}. Restore enough local wallet funds first; savings, property, business, and household records were not posted.`, 'error');
      return;
    }
    if (business) {
      businessResult = simulateBusinessMonth({
        business,
        monthId: settlement.monthId,
        walletCents: settlement.closingWalletCents
      });
      if (!businessResult.ok) {
        if (businessResult.reason === 'already-settled') {
          const message = `${formatGameMonth(settlement.monthId)} already has a business settlement; no second household or business entry was posted.`;
          setMessage('economy-message', message, 'error');
          setMessage('business-message', message, 'error');
        } else {
          const message = `${formatGameMonth(settlement.monthId)} was not advanced: ${business.name} has a ${formatOrbs(businessResult.shortfallCents)} operating cash shortfall after the household budget. No paycheck, bills, savings interest, or business entries were posted. Adjust the plan or wait until there is enough cash.`;
          setMessage('economy-message', message, 'error');
          setMessage('business-message', message, 'error');
        }
        return;
      }
    }
    const finalWalletCents = businessResult?.closingWalletCents ?? settlement.closingWalletCents;
    if (economy.property && finalWalletCents < 0) {
      setMessage('economy-message', `${formatGameMonth(settlement.monthId)} was not advanced: the owner budget would make the wallet negative. No household, savings, property, or business record was posted.`, 'error');
      return;
    }
    marketAdvance = advanceFictionalMarket(state.market, settlement.monthId);
  } catch (error) {
    setMessage('economy-message', error.message || 'This game month could not be posted.', 'error');
    return;
  }

  const postedAt = new Date().toISOString();
  const closingWalletCents = businessResult?.closingWalletCents ?? settlement.closingWalletCents;
  const summary = {
    monthId: settlement.monthId,
    boroughId: settlement.boroughId,
    jobId: settlement.jobId,
    apartmentId: settlement.apartmentId,
    ...Object.fromEntries(economyHistoryFields.map((field) => [field, settlement[field]])),
    closingWalletCents,
    ...Object.fromEntries(economySavingsHistoryFields.map((field) => [field, settlement[field]])),
    ...(settlement.propertySettlement ? Object.fromEntries(economyPropertyHistoryFields.map((field) => [
      field,
      ({
        housingCostCents: settlement.housingCostCents,
        mortgagePaymentCents: settlement.propertySettlement.mortgagePaymentCents,
        propertyInterestCents: settlement.propertySettlement.interestCents,
        propertyPrincipalPaidCents: settlement.propertySettlement.principalPaidCents,
        propertyTaxCents: settlement.propertySettlement.propertyTaxCents,
        maintenanceCents: settlement.propertySettlement.maintenanceCents,
        openingLoanCents: settlement.propertySettlement.openingLoanCents,
        closingLoanCents: settlement.propertySettlement.closingLoanCents
      })[field]
    ])) : {}),
    processedAt: postedAt
  };
  state.member.wallet_cents = closingWalletCents;
  state.member.savings_cents = settlement.closingSavingsCents;
  state.member.economy = {
    ...economy,
    career: settlement.career,
    currentMonthId: settlement.monthId,
    lastSettledMonthId: settlement.monthId,
    history: [summary, ...economy.history].slice(0, 12),
    property: settlement.property ?? economy.property
  };
  state.demo.market = marketAdvance.market;
  state.market = marketAdvance.market;
  state.quoteBySymbol = new Map(state.market.quotes.map((quote) => [quote.symbol, quote]));
  const month = formatGameMonth(settlement.monthId);
  addActivity(state.member, 'paycheck', `${settlement.jobName} gross wages for ${month} · ${settlement.hoursPerMonth} hours at ${formatOrbs(settlement.hourlyRateCents)}/hour`, settlement.grossPayCents);
  addActivity(state.member, 'tax', `${month} in-app withholding · ${settlement.taxRateBps / 100}% of gross pay`, -settlement.taxWithheldCents);
  if (settlement.propertySettlement) {
    const propertyMonth = settlement.propertySettlement;
    addActivity(state.member, 'property-payment', `${month} owner housing · mortgage ${formatOrbs(propertyMonth.mortgagePaymentCents)} (principal ${formatOrbs(propertyMonth.principalPaidCents)}, interest ${formatOrbs(propertyMonth.interestCents)}) · tax ${formatOrbs(propertyMonth.propertyTaxCents)} · upkeep ${formatOrbs(propertyMonth.maintenanceCents)}`, -propertyMonth.totalHousingCostCents);
  } else {
    addActivity(state.member, 'rent', `${month} ${settlement.boroughName} ${settlement.apartmentName} rent`, -settlement.rentCents);
  }
  addActivity(state.member, 'transit', `${month} transit bill`, -settlement.transitCents);
  addActivity(state.member, 'food', `${month} food bill`, -settlement.foodCents);
  addActivity(state.member, 'utilities', `${month} utilities bill`, -settlement.utilitiesCents);
  if (settlement.interestCreditCents > 0) {
    addActivity(state.member, 'savings-interest', `${month} fictional savings interest · ${SAVINGS_APR_BPS / 100}% APR`, settlement.interestCreditCents);
  }
  if (businessResult) {
    const businessSettlement = { ...businessResult.settlement, processedAt: postedAt };
    state.member.business = {
      ...businessResult.business,
      settlements: [businessSettlement, ...businessResult.business.settlements.slice(1)]
    };
    const resultLabel = businessSettlement.netProfitCents < 0 ? 'operating loss' : 'operating profit';
    const contribution = businessSettlement.ownerContributionCents > 0
      ? ` · wallet support ${formatOrbs(businessSettlement.ownerContributionCents)}` : '';
    addActivity(state.member, 'business-settlement', `${business.name} · ${month}: revenue ${formatOrbs(businessSettlement.revenueCents)} · costs ${formatOrbs(businessSettlement.operatingCostsCents)} · ${resultLabel} ${formatSignedOrbs(businessSettlement.netProfitCents)}${contribution} · business cash ${formatOrbs(businessSettlement.closingCashCents)}`, businessSettlement.netProfitCents);
  }
  const businessNote = businessResult
    ? ` Business P&L also posted: revenue ${formatOrbs(businessResult.settlement.revenueCents)}, costs ${formatOrbs(businessResult.settlement.operatingCostsCents)}, profit/loss ${formatSignedOrbs(businessResult.settlement.netProfitCents)}.`
    : '';
  const unlockedJob = settlement.completedCareerCourse
    ? JOB_OPTIONS.find(({ id }) => id === settlement.completedCareerCourse.unlocksJobId)
    : null;
  const careerNote = settlement.completedCareerCourse
    ? ` ${settlement.completedCareerCourse.name} is complete; ${unlockedJob?.name ?? 'a new role'} is unlocked for a future payroll.`
    : '';
  const propertyNote = settlement.propertySettlement
    ? ` Owner housing cost ${formatOrbs(settlement.propertySettlement.totalHousingCostCents)}; principal reduced by ${formatOrbs(settlement.propertySettlement.principalPaidCents)}; remaining loan ${formatOrbs(settlement.propertySettlement.closingLoanCents)}.`
    : '';
  const marketNote = marketAdvance.advanced
    ? ' Fictional classroom prices also moved for this game month; portfolio gain/loss reflects the new local prices.'
    : ' The shared fictional market was already at or beyond this game month, so it was not moved again.';
  renderLocalState(`Posted ${month} in-app paycheck, withholding, bills, and fictional savings interest to this browser.${propertyNote}${businessNote}${careerNote}${marketNote} No real payment was made.`);
  setMessage('economy-message', `${month} posted locally. Net household cash flow: ${formatSignedOrbs(settlement.netCashFlowCents)}; fictional savings interest credited: ${formatSignedOrbs(settlement.interestCreditCents)}.${propertyNote}${businessNote}${careerNote}${marketNote}`, 'success');
  if (settlement.completedCareerCourse) {
    setMessage('career-message', `${settlement.completedCareerCourse.name} completed. ${unlockedJob?.name ?? 'A new role'} is unlocked; select it before advancing a future month for its higher pay.`, 'success');
  } else if (settlement.career.activeCourseId) {
    const activeCourse = CAREER_COURSES.find(({ id }) => id === settlement.career.activeCourseId);
    setMessage('career-message', `${activeCourse?.name ?? 'Training'} progress: ${settlement.career.activeMonths} of ${activeCourse?.monthsRequired ?? '?'} successful payroll months.`, 'success');
  } else {
    setMessage('career-message', '');
  }
}

function onTransfer(event) {
  event.preventDefault();
  const recipientId = $('recipient-id').value;
  const recipient = state.demo.members.find((member) => member.id === recipientId);
  if (!recipient) { setMessage('transfer-message', 'Choose one of the fictional sample members.', 'error'); return; }
  if (recipient.id === state.member.id) { setMessage('transfer-message', 'Choose another sample member.', 'error'); return; }
  let amount;
  try { amount = parseCents($('transfer-amount').value); }
  catch (error) { setMessage('transfer-message', error.message, 'error'); return; }
  if (state.member.wallet_cents < amount) { setMessage('transfer-message', 'The local wallet does not have enough sample Orbs.', 'error'); return; }
  const note = $('transfer-note').value.trim() || 'Local testing transfer';
  state.member.wallet_cents -= amount;
  recipient.wallet_cents += amount;
  addActivity(state.member, 'transfer', `Sent ${formatOrbs(amount)} to ${recipient.display_name}: ${note}`, -amount);
  addActivity(recipient, 'transfer', `Received ${formatOrbs(amount)} from ${state.member.display_name}`, amount);
  $('transfer-form').reset();
  renderLocalState();
  setMessage('transfer-message', localSavedMessage(), 'success');
}

function onMove(event) {
  event.preventDefault();
  let amount;
  try { amount = parseCents($('move-amount').value); }
  catch (error) { setMessage('move-message', error.message, 'error'); return; }
  const direction = $('move-direction').value;
  if (direction === 'wallet_to_savings') {
    if (state.member.wallet_cents < amount) { setMessage('move-message', 'The local wallet does not have enough sample Orbs.', 'error'); return; }
    state.member.wallet_cents -= amount; state.member.savings_cents += amount;
  } else {
    const availableSavings = Math.max(0, state.member.savings_cents - assignedGoalSavingsCents());
    if (availableSavings < amount) { setMessage('move-message', `Only ${formatOrbs(availableSavings)} of local savings is unassigned; goal contributions stay reserved until that goal is deleted.`, 'error'); return; }
    state.member.savings_cents -= amount; state.member.wallet_cents += amount;
  }
  const destination = direction === 'wallet_to_savings' ? 'Savings' : 'Wallet';
  addActivity(state.member, 'move', `Moved ${formatOrbs(amount)} to the ${destination} account`, amount);
  $('move-form').reset();
  renderLocalState();
  setMessage('move-message', localSavedMessage(), 'success');
}

function onTrade(event) {
  event.preventDefault();
  let shares;
  try { shares = parseShares($('trade-shares').value); }
  catch (error) { setMessage('trade-message', error.message, 'error'); return; }
  const symbol = $('trade-symbol').value;
  const side = $('trade-side').value;
  const quote = state.quoteBySymbol.get(symbol);
  if (!quote) { setMessage('trade-message', 'Choose a fictional sample asset.', 'error'); return; }
  if (!['buy', 'sell'].includes(side)) { setMessage('trade-message', 'Choose Buy or Sell for this fictional local trade.', 'error'); return; }
  const grossBig = BigInt(quote.price_cents) * BigInt(shares);
  if (grossBig > BigInt(Number.MAX_SAFE_INTEGER)) { setMessage('trade-message', 'This practice trade is outside the supported local balance range.', 'error'); return; }
  const gross = Number(grossBig);
  const feeBig = (grossBig * BigInt(state.tradeFeeBps) + 5000n) / 10000n;
  const fee = Number(feeBig);
  const positionIndex = state.member.positions.findIndex((item) => item.symbol === symbol);
  const position = positionIndex >= 0 ? state.member.positions[positionIndex] : null;
  let realizedGainLossCents;
  let releasedCostBasisCents;
  if (side === 'buy') {
    const totalBig = grossBig + feeBig;
    if (totalBig > BigInt(Number.MAX_SAFE_INTEGER)) { setMessage('trade-message', 'This practice trade is outside the supported local balance range.', 'error'); return; }
    const total = Number(totalBig);
    if (state.member.wallet_cents < total) { setMessage('trade-message', 'The local wallet does not have enough sample Orbs for this local practice trade.', 'error'); return; }
    if (position && (!Number.isSafeInteger(position.shares) || position.shares < 1 || position.shares + shares > 1000000)) {
      setMessage('trade-message', 'This local position is limited to 1,000,000 whole shares.', 'error'); return;
    }
    if (position && (!Number.isSafeInteger(position.cost_basis_cents) || position.cost_basis_cents < 0
      || !Number.isSafeInteger(position.cost_basis_cents + total))) {
      setMessage('trade-message', 'This practice position is outside the supported local balance range.', 'error'); return;
    }
    state.member.wallet_cents -= total;
    if (position) { position.shares += shares; position.cost_basis_cents += total; }
    else state.member.positions.push({ symbol, shares, cost_basis_cents: total, updated_at: new Date().toISOString() });
    addActivity(state.member, 'trade', `Bought ${shares} fictional ${symbol} share${shares === 1 ? '' : 's'}`, -total);
  } else {
    if (!position || position.shares < shares) { setMessage('trade-message', 'There are not enough sample shares in this local testing app.', 'error'); return; }
    const proceeds = gross - fee;
    if (proceeds <= 0) { setMessage('trade-message', 'This sample trade is too small after its practice fee.', 'error'); return; }
    if (!Number.isSafeInteger(position.shares) || position.shares < shares
      || !Number.isSafeInteger(position.cost_basis_cents) || position.cost_basis_cents < 0) {
      setMessage('trade-message', 'This local position is not valid for a practice sale.', 'error'); return;
    }
    const oldShares = position.shares;
    releasedCostBasisCents = Number((BigInt(position.cost_basis_cents) * BigInt(shares)) / BigInt(oldShares));
    realizedGainLossCents = calculateRealizedGainLossCents(proceeds, releasedCostBasisCents);
    const nextRealizedGainLoss = state.member.realized_investment_pl_cents + realizedGainLossCents;
    const nextWalletCents = state.member.wallet_cents + proceeds;
    if (!Number.isSafeInteger(nextRealizedGainLoss) || !Number.isSafeInteger(nextWalletCents)) {
      setMessage('trade-message', 'This practice sale is outside the supported local balance range.', 'error'); return;
    }
    state.member.wallet_cents = nextWalletCents;
    state.member.realized_investment_pl_cents = nextRealizedGainLoss;
    position.shares -= shares;
    position.cost_basis_cents -= releasedCostBasisCents;
    position.updated_at = new Date().toISOString();
    if (position.shares === 0) state.member.positions.splice(positionIndex, 1);
    addActivity(state.member, 'trade', `Sold ${shares} fictional ${symbol} share${shares === 1 ? '' : 's'} · realized ${formatSignedOrbs(realizedGainLossCents)}`, proceeds);
  }
  const trade = {
    id: createId('trade'), symbol, side, shares,
    price_cents: quote.price_cents, gross_cents: gross, fee_cents: fee,
    ...(side === 'sell' ? { released_cost_basis_cents: releasedCostBasisCents, realized_pl_cents: realizedGainLossCents } : {}),
    placed_at: new Date().toISOString()
  };
  state.member.trades.unshift(trade); state.member.trades = state.member.trades.slice(0, 20);
  $('trade-shares').value = '1';
  renderLocalState();
  setMessage('trade-message', localSavedMessage(), 'success');
}

function onGoalSubmit(event) {
  event.preventDefault();
  const goalName = $('savings-goal-name').value.trim();
  if (!goalName || goalName.length > 80) { setMessage('savings-goal-message', 'Enter a goal name between 1 and 80 characters.', 'error'); return; }
  let targetCents;
  try { targetCents = parseCents($('savings-goal-target').value); }
  catch (error) { setMessage('savings-goal-message', error.message, 'error'); return; }
  if (state.editingGoalId) {
    const goal = state.member.goals.find((item) => item.id === state.editingGoalId);
    if (!goal) { setMessage('savings-goal-message', 'That local testing goal no longer exists.', 'error'); return; }
    if (targetCents < contributionBalanceCents(goal)) {
      setMessage('savings-goal-message', `The target cannot be lower than this goal’s ${formatOrbs(contributionBalanceCents(goal))} saved balance.`, 'error');
      return;
    }
    goal.goal_name = goalName; goal.target_cents = targetCents; goal.updated_at = new Date().toISOString();
  } else {
    state.member.goals.unshift({ id: createId('goal'), goal_name: goalName, target_cents: targetCents, saved_cents: 0, created_at: new Date().toISOString() });
  }
  resetGoalForm();
  renderLocalState();
  setMessage('savings-goal-message', localSavedMessage(), 'success');
}

function onGoalContribution(event) {
  const form = event.target.closest('form[data-goal-contribution]');
  if (!form || !$('savings-goal-list').contains(form)) return;
  event.preventDefault();
  const goal = state.member.goals.find((item) => item.id === form.dataset.goalId);
  if (!goal) { goalContributionMessage(form.dataset.goalId, 'That local savings goal no longer exists.', 'error'); return; }
  let amount;
  try { amount = parseCents(form.elements.amount.value); }
  catch (error) { goalContributionMessage(goal.id, error.message, 'error'); return; }

  const goalBalance = contributionBalanceCents(goal);
  const remaining = Math.max(0, Number(goal.target_cents) - goalBalance);
  if (amount > remaining) {
    goalContributionMessage(goal.id, `This goal has room for ${formatOrbs(remaining)} more. Contributions cannot exceed the target.`, 'error');
    return;
  }
  if (state.member.wallet_cents < amount) {
    goalContributionMessage(goal.id, 'The local wallet does not have enough sample Orbs for this contribution.', 'error');
    return;
  }
  const nextSavings = state.member.savings_cents + amount;
  const nextGoalBalance = goalBalance + amount;
  if (!Number.isSafeInteger(nextSavings) || !Number.isSafeInteger(nextGoalBalance)) {
    goalContributionMessage(goal.id, 'This contribution is outside the supported local balance range.', 'error');
    return;
  }

  const wasLegacyGoal = !hasGoalSavingsBalance(goal);
  state.member.wallet_cents -= amount;
  state.member.savings_cents = nextSavings;
  goal.saved_cents = nextGoalBalance;
  addActivity(state.member, 'goal-contribution', `Contributed ${formatOrbs(amount)} from wallet to savings goal “${goal.goal_name}”`, amount);
  renderLocalState(`Moved ${formatOrbs(amount)} from the local wallet into “${goal.goal_name}”. The amount is included in savings and reserved for this goal.`);
  goalContributionMessage(goal.id, `Contributed ${formatOrbs(amount)} locally.${wasLegacyGoal && goalBalance > 0 ? ` Existing unassigned savings of ${formatOrbs(goalBalance)} was carried into this goal.` : ''}`, 'success');
}


function onBusinessSubmit(event) {
  event.preventDefault();
  let plan;
  try { plan = readBusinessPlanFromForm(); }
  catch (error) { setMessage('business-message', error.message || 'Check the business plan values.', 'error'); return; }
  const current = normalizeBusinessProfile(state.member.business);
  if (current) {
    state.member.business = {
      ...current,
      name: plan.name,
      monthlyRentCents: plan.monthlyRentCents,
      supplyCostPerSaleCents: plan.supplyCostPerSaleCents,
      sellingPriceCents: plan.sellingPriceCents,
      expectedSalesPerMonth: plan.expectedSalesPerMonth,
      staffCount: plan.staffCount,
      monthlyPayPerStaffCents: plan.monthlyPayPerStaffCents
    };
    businessDraft = { ...state.member.business };
    businessDraftMemberId = state.member.id;
    renderLocalState(`Saved ${plan.name}'s next-month operating plan locally. No posted month or existing history changed.`);
    setMessage('business-message', 'Operating plan saved in this browser. Startup and permit costs were not charged again.', 'success');
    return;
  }

  const startupTotalCents = plan.startupCostCents + plan.permitFeeCents;
  if (state.member.wallet_cents < startupTotalCents) {
    setMessage('business-message', `Launching needs ${formatOrbs(startupTotalCents)} for setup and permits; your wallet has ${formatOrbs(state.member.wallet_cents)}. No money moved and no business was created.`, 'error');
    return;
  }
  const economy = normalizeEconomyProfile(state.member.economy);
  let business;
  try { business = createBusinessProfile({ id: createId('business'), currentMonthId: economy.currentMonthId, plan }); }
  catch (error) { setMessage('business-message', error.message || 'This business could not be launched.', 'error'); return; }
  state.member.wallet_cents -= startupTotalCents;
  state.member.business = business;
  addActivity(state.member, 'business-startup', `${plan.name} launched in ${formatGameMonth(economy.currentMonthId)} · setup ${formatOrbs(plan.startupCostCents)} + permit ${formatOrbs(plan.permitFeeCents)}`, -startupTotalCents);
  renderLocalState(`Launched ${plan.name} in this browser. The fictional setup and permit costs were paid from the local wallet; no real money moved.`);
  setMessage('business-message', `${plan.name} is open. Its first monthly revenue and costs will settle with the next game month.`, 'success');
}

function onProposalSubmit(event) {
  event.preventDefault();
  const fields = {
    business_name: $('proposal-business-name').value.trim(),
    category: $('proposal-category').value,
    problem_statement: $('proposal-problem').value.trim(),
    offering: $('proposal-offering').value.trim(),
    operating_plan: $('proposal-plan').value.trim()
  };
  if (fields.business_name.length < 2 || fields.business_name.length > 80) { setMessage('proposal-message', 'Enter a business name between 2 and 80 characters.', 'error'); return; }
  if (fields.problem_statement.length < 20 || fields.problem_statement.length > 1000) { setMessage('proposal-message', 'Describe the customer need in 20 to 1,000 characters.', 'error'); return; }
  if (fields.offering.length < 20 || fields.offering.length > 1200) { setMessage('proposal-message', 'Describe the product or service in 20 to 1,200 characters.', 'error'); return; }
  if (fields.operating_plan.length < 20 || fields.operating_plan.length > 1500) { setMessage('proposal-message', 'Describe the first steps in 20 to 1,500 characters.', 'error'); return; }
  state.member.proposals.unshift({ id: createId('idea'), ...fields, status: 'local_demo', created_at: new Date().toISOString() });
  state.member.proposals = state.member.proposals.slice(0, 20);
  $('proposal-form').reset();
  renderLocalState();
  setMessage('proposal-message', 'Saved in this browser only. This idea was not sent to club leaders.', 'success');
}

function setDemoPersona(memberId) {
  if (!['test-student', 'test-admin'].includes(memberId)) return;
  state.demo.active_member_id = memberId;
  state.adminActivePanel = 'overview';
  renderLocalState('Switched the local testing profile. The role has no effect on any real account or permission.');
  showPortalPage('overview');
}

function resetLocalDemo() {
  if (!window.confirm('Reset this browser’s MH Orbs app demo data to its original state? Saved scenario plans for each profile and Look Studio settings will be kept.')) return;
  try { window.localStorage.removeItem(STORAGE_KEY); state.storageAvailable = true; }
  catch { state.storageAvailable = false; }
  state.demo = freshDemoState();
  state.adminActivePanel = 'overview';
  renderLocalState('This browser’s app demo data has been reset. Saved scenario plans for each profile and Look Studio settings were kept.');
  showPortalPage('overview');
}

function renderAdminAfterRoleChange(memberId, newRole, select, button) {
  const sample = state.demo.members.find((item) => item.id === memberId);
  if (!sample || sample.id === state.member.id) return;
  if (!roleLabel[newRole]) { setMessage('admin-role-message', 'Choose one of the available local test roles.', 'error'); return; }
  const currentRole = sample.role;
  if (currentRole === newRole) return;
  const adminCount = state.demo.members.filter((item) => item.role === 'admin').length;
  if (currentRole === 'admin' && newRole !== 'admin' && adminCount <= 1) {
    select.value = currentRole; button.disabled = true;
    setMessage('admin-role-message', 'The sample roster keeps one local admin profile; this local test does not grant real permissions.', 'error'); return;
  }
  if (!window.confirm(`Change ${sample.display_name} from ${roleLabel[currentRole]} to ${roleLabel[newRole]} in the fictional roster? This affects only this local testing app and does not change real access.`)) {
    select.value = currentRole; button.disabled = true; return;
  }
  sample.role = newRole;
  renderLocalState(`Updated the fictional sample role in this browser only. No real permissions changed.`);
  setMessage('admin-role-message', localSavedMessage(), 'success');
}

function initialize() {
  loadDemoState();
  syncStateFromDemo();
  const savedPublicRoster = loadPublicRosterState(getBrowserStorage());
  state.publicRoster = savedPublicRoster.roster;
  state.publicRosterStatus = savedPublicRoster.status;
  $('portal-view').hidden = false;
  $('user-area').hidden = false;
  document.querySelectorAll('[data-member-only]').forEach((button) => { button.hidden = false; });
  document.querySelectorAll('[data-member-nav-group]').forEach((group) => { group.hidden = false; });
  $('demo-persona-select').value = state.member.id;
  setStorageNotice();
  renderAll();
  mountPageRouter({ root: $('portal-view'), onPageChange: showPortalPage });
  showPortalPage(pageFromUrl(window.location.href));

  $('demo-persona-select').addEventListener('change', (event) => setDemoPersona(event.currentTarget.value));
  $('reset-demo-button').addEventListener('click', resetLocalDemo);
  $('transfer-form').addEventListener('submit', onTransfer);
  $('move-form').addEventListener('submit', onMove);
  $('economy-setup-form').addEventListener('submit', onEconomySetupSubmit);
  $('economy-setup-dismiss').addEventListener('click', onEconomySetupDismiss);
  $('economy-setup-edit').addEventListener('click', onEconomySetupEdit);
  $('career-course-list').addEventListener('click', onCareerCourseStart);
  $('economy-advance-button').addEventListener('click', onEconomyAdvance);
  $('property-buy-button').addEventListener('click', onPropertyPurchase);
  $('property-sell-button').addEventListener('click', onPropertySale);
  $('trade-form').addEventListener('submit', onTrade);
  $('savings-goal-form').addEventListener('submit', onGoalSubmit);
  $('savings-goal-cancel').addEventListener('click', resetGoalForm);
  $('proposal-form').addEventListener('submit', onProposalSubmit);
  $('business-setup-form').addEventListener('submit', onBusinessSubmit);
  $('business-setup-form').addEventListener('input', onBusinessPlanInput);
  $('business-setup-form').addEventListener('change', onBusinessPlanInput);
  $('trade-symbol').addEventListener('change', updateTradeEstimate);
  $('trade-side').addEventListener('change', updateTradeEstimate);
  $('trade-shares').addEventListener('input', updateTradeEstimate);
  $('savings-goal-list').addEventListener('submit', onGoalContribution);
  $('savings-planner-goal').addEventListener('change', updateSavingsPlanner);
  $('savings-planner-contribution').addEventListener('input', updateSavingsPlanner);
  $('savings-goal-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-goal-action]');
    if (!button) return;
    const goal = state.member.goals.find((item) => item.id === button.dataset.goalId);
    if (!goal) return;
    if (button.dataset.goalAction === 'edit') { editGoal(goal); return; }
    if (button.dataset.goalAction !== 'delete') return;
    if (!window.confirm(`Delete “${goal.goal_name}” from this browser’s local test data? Its earmark will be released, but the local savings balance will not change.`)) return;
    state.member.goals = state.member.goals.filter((item) => item.id !== goal.id);
    if (state.editingGoalId === goal.id) resetGoalForm();
    renderLocalState();
    setMessage('savings-goal-message', localSavedMessage(), 'success');
  });
  $('admin-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('button[data-admin-target]');
    if (tab && state.member.role === 'admin') showAdminPanel(tab.dataset.adminTarget);
  });
  $('admin-tabs').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...document.querySelectorAll('#admin-tabs button[data-admin-target]')];
    const current = tabs.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    tabs[next].focus(); showAdminPanel(tabs[next].dataset.adminTarget);
  });
  $('admin-member-search').addEventListener('input', renderAdminMemberList);
  $('admin-role-filter').addEventListener('change', renderAdminMemberList);
  $('admin-member-list').addEventListener('change', (event) => {
    const select = event.target.closest('select[data-current-role]');
    if (!select) return;
    const button = select.closest('.admin-member-controls')?.querySelector('button[data-member-id]');
    if (button) button.disabled = button.dataset.memberId === state.member.id || select.value === select.dataset.currentRole;
  });
  $('admin-member-list').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-member-id]');
    if (!button || state.member.role !== 'admin') return;
    const select = button.closest('.admin-member-controls')?.querySelector('select');
    if (select) renderAdminAfterRoleChange(button.dataset.memberId, select.value, select, button);
  });
  $('public-roster-form').addEventListener('submit', onPublicRosterSubmit);
  $('public-roster-list').addEventListener('click', onPublicRosterRemove);
  $('admin-refresh-button').addEventListener('click', () => {
    renderAdminSummary(); renderAdminMemberList(); renderPublicRoster();
    setMessage('admin-role-message', 'Sample roster redrawn from this browser’s local testing state; no server was contacted.', 'success');
  });
  document.addEventListener('mh-orbs:open-nav', () => setMobileNav(true));
  $('mobile-nav-more')?.addEventListener('click', () => setMobileNav(true));
  $('nav-backdrop').addEventListener('click', () => setMobileNav(false, { restoreFocus: true }));
  const navNav = $('portal-nav');
  let swipeTouchId = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeStartAt = 0;
  let swipeTracking = false;
  const endSwipe = (commit) => {
    navNav.style.transition = '';
    if (commit) setMobileNav(false, { restoreFocus: false });
    else { navNav.style.transform = ''; navNav.style.opacity = ''; }
    swipeTouchId = null; swipeTracking = false;
  };
  navNav.addEventListener('touchstart', (event) => {
    if (navNav.dataset.open !== 'true' || event.touches.length !== 1 || swipeTouchId !== null) return;
    swipeTouchId = event.changedTouches[0].identifier;
    swipeStartX = event.changedTouches[0].clientX;
    swipeStartY = event.changedTouches[0].clientY;
    swipeStartAt = Date.now(); swipeTracking = false;
  }, { passive: true });
  navNav.addEventListener('touchmove', (event) => {
    if (swipeTouchId === null) return;
    const touch = [...event.touches].find((item) => item.identifier === swipeTouchId);
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    const dy = touch.clientY - swipeStartY;
    if (!swipeTracking) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (Math.abs(dx) <= Math.abs(dy)) { endSwipe(false); return; }
      swipeTracking = true;
    }
    if (swipeTracking) {
      event.preventDefault();
      const clamped = Math.min(0, dx);
      navNav.style.transition = 'none';
      navNav.style.transform = `translateX(${clamped}px)`;
      navNav.style.opacity = String(Math.max(0.3, 1 + clamped / 420));
    }
  }, { passive: false });
  const onSwipeEnd = (event) => {
    if (swipeTouchId === null) return;
    const touch = [...event.changedTouches].find((item) => item.identifier === swipeTouchId);
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    const elapsed = Date.now() - swipeStartAt;
    endSwipe(swipeTracking && (dx < -72 || (dx < -24 && elapsed < 220)));
  };
  navNav.addEventListener('touchend', onSwipeEnd);
  navNav.addEventListener('touchcancel', () => endSwipe(false));

  // Inboard edge swipe opens the menu; the drawer's own left-swipe closes it.
  // Keep the opening band clear of browser/system back-gesture edges.
  const openEdgeMinPx = 40;
  const openEdgeMaxPx = 64;
  let openTouchId = null;
  let openStartX = 0;
  let openStartY = 0;
  let openStartAt = 0;
  let openTracking = false;
  const openWidth = () => navNav.offsetWidth || 320;
  const endOpenDrag = (commit) => {
    navNav.style.transition = '';
    navNav.style.transform = '';
    navNav.style.opacity = '';
    navNav.style.visibility = '';
    navNav.style.pointerEvents = '';
    const backdrop = $('nav-backdrop');
    if (backdrop) { backdrop.style.opacity = ''; backdrop.hidden = true; }
    if (commit) setMobileNav(true);
    openTouchId = null; openTracking = false;
  };
  document.addEventListener('touchstart', (event) => {
    if (openTouchId !== null || event.touches.length !== 1) return;
    if (!window.matchMedia?.('(max-width: 760px)')?.matches) return;
    if (navNav.dataset.open === 'true') return;
    const touch = event.changedTouches[0];
    if (touch.clientX < openEdgeMinPx || touch.clientX > openEdgeMaxPx) return;
    openTouchId = touch.identifier;
    openStartX = touch.clientX;
    openStartY = touch.clientY;
    openStartAt = Date.now(); openTracking = false;
  }, { passive: true });
  document.addEventListener('touchmove', (event) => {
    if (openTouchId === null) return;
    const touch = [...event.touches].find((item) => item.identifier === openTouchId);
    if (!touch) return;
    const dx = touch.clientX - openStartX;
    const dy = touch.clientY - openStartY;
    if (!openTracking) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (dx <= 0 || Math.abs(dx) <= Math.abs(dy)) { openTouchId = null; return; }
      openTracking = true;
    }
    if (openTracking) {
      event.preventDefault();
      const width = openWidth();
      const progress = Math.max(0, Math.min(1, dx / (width * 0.6)));
      const backdrop = $('nav-backdrop');
      if (backdrop) {
        backdrop.hidden = false;
        backdrop.style.transition = 'none';
        backdrop.style.opacity = String(progress);
      }
      navNav.style.visibility = 'visible';
      navNav.style.pointerEvents = 'auto';
      navNav.style.transition = 'none';
      navNav.style.transform = `translateX(${(progress - 1) * width}px)`;
      navNav.style.opacity = String(0.45 + 0.55 * progress);
    }
  }, { passive: false });
  const onOpenSwipeEnd = (event) => {
    if (openTouchId === null) return;
    const touch = [...event.changedTouches].find((item) => item.identifier === openTouchId);
    if (!touch) return;
    const dx = touch.clientX - openStartX;
    const elapsed = Date.now() - openStartAt;
    endOpenDrag(openTracking && (dx / (openWidth() * 0.6) > 0.25 || (dx > 40 && elapsed < 250)));
  };
  document.addEventListener('touchend', onOpenSwipeEnd);
  document.addEventListener('touchcancel', () => {
    if (openTouchId !== null) endOpenDrag(false);
  });
  document.addEventListener('keydown', (event) => {
    const nav = $('portal-nav');
    if (nav.dataset.open !== 'true') return;
    if (event.key === 'Escape') { setMobileNav(false, { restoreFocus: true }); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...nav.querySelectorAll('button[data-portal-target]:not([hidden]):not(:disabled)')];
    const first = focusable[0]; const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  window.addEventListener('resize', () => { if (!window.matchMedia?.('(max-width: 760px)')?.matches) setMobileNav(false); });
  $('refresh-button').addEventListener('click', () => {
    renderAll();
    $('portal-status').textContent = 'Display refreshed from this browser’s local testing state; no server was contacted.';
  });
  $('copy-id').addEventListener('click', async () => {
    try {
      await window.navigator.clipboard.writeText(state.member.id);
      $('copy-id').textContent = 'Copied';
      setTimeout(() => { $('copy-id').textContent = 'Copy local test ID'; }, 1300);
    } catch {
      $('portal-status').textContent = 'Clipboard is unavailable here; select and copy the sample ID manually.';
    }
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY) !== event.newValue) return;
      const updated = normalizeDemoState(JSON.parse(event.newValue));
      if (!updated) return;
      state.demo = updated;
      renderAll(); showPortalPage(pageFromUrl(window.location.href));
    } catch { /* Ignore invalid cross-tab local test data. */ }
  });
  updateTradeEstimate();
}

initialize();
