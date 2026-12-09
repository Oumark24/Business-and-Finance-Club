import { ArrowLeftRight, ArrowRightLeft, Banknote, ChartNoAxesCombined, createIcons, House, Receipt, ShoppingBasket, TrainFront } from 'lucide';
import { mountPageRouter, pageFromUrl, urlWithPage } from './src/lib/page-routes.js';
import { applyPreferences } from './src/features/look-studio/apply.js';
import { applyResolvedMode, resolveSystemMode, watchSystemMode } from './src/features/look-studio/system-mode.js';
import { loadPreferences } from './src/features/look-studio/store.js';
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
import { createLifeBackground, describeLifeBackground, normalizeLifeBackground } from './src/sim/life-background.js';
import { getNextLifeEvent, getLifeEventById, normalizeLifeEventState, resolveLifeEventChoice, emptyLifeEventState } from './src/sim/life-events.js';
import { calculateGoalProgress, describeGoalProgress, LEARNING_GOALS_NOTES } from './src/sim/learning-goals.js';
import { buildCityMarketLayers, CITY_MARKET_NOTE, NEIGHBORHOOD_MARKET_FIXTURES } from './src/sim/city-market.js';
import {
  MARKET_LISTINGS,
  MARKETPLACE_NOTE,
  applyPracticeMarketPurchase,
  emptyMarketLedger,
  emptyMarketplaceState,
  getTradableListing,
  normalizeMarketLedger,
  normalizeMarketplaceState,
  quotePurchase,
  remainingMarketStock,
  seedMarketLedgerFromMembers,
  validateListingDraft
} from './src/sim/marketplace.js';
import {
  BANKING_NOTE,
  LOAN_APPROVAL_DECISION_NOTE,
  LOAN_OFFERS,
  emptyLoanState,
  makeLoanPayment,
  normalizeLoanState,
  quoteLoan,
  requestLoan
} from './src/sim/banking.js';
import {
  PROGRESS_NOTE,
  calculateClassInsights,
  calculatePersonalProgress,
  describeClassInsights
} from './src/sim/progress-insights.js';
import {
  ONBOARDING_LAST_PROFILE_KEY,
  ONBOARDING_STORAGE_KEY,
  loadOnboardingState
} from './src/features/onboarding/store.js';
import {
  PUBLIC_ROSTER_ROLE_OPTIONS,
  PUBLIC_ROSTER_STORAGE_KEY,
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
  publicRoster: createEmptyPublicRoster(),
  publicRosterStatus: 'empty',
  editingGoalId: null,
  adminActivePanel: 'members',
  storageAvailable: true,
  savedDataUnreadable: false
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
    { id: 'test-student', display_name: 'Student', role: 'member', wallet_cents: 150000, savings_cents: 0 },
    { id: 'test-admin', display_name: 'Admin', role: 'admin', wallet_cents: 150000, savings_cents: 0 },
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
    lifeEvents: emptyLifeEventState(),
    marketplace: emptyMarketplaceState(),
    banking: emptyLoanState(),
    activity: [{
      id: `sample-opening-${member.id}`,
      kind: 'opening',
      memo: 'Fictional starting balance',
      amount_cents: member.wallet_cents,
      created_at: now
    }]
  }));
  return { version: 1, active_member_id: 'test-student', members, market: createFictionalMarket(), practiceMarket: emptyMarketLedger() };
}

function setStorageNotice() {
  const node = $('demo-storage-status');
  if (!node) return;
  const main = node.closest('main.wrap');
  if (main) main.classList.toggle('storage-unavailable', !state.storageAvailable);
  node.hidden = state.storageAvailable && !state.savedDataUnreadable;
  node.textContent = !state.storageAvailable
    ? 'Browser storage is unavailable. Changes work in memory for this page only and will disappear when it closes.'
    : state.savedDataUnreadable
      ? 'Saved simulation data in this browser could not be read or cleared, so this visit runs on the fictional defaults without saving. The saved data was left unchanged; use Reset simulation data to try again.'
      : '';
}

function saveDemoState() {
  if (state.savedDataUnreadable) {
    // Protected mode: saved data that could not be read or cleared must not
    // be overwritten by fresh defaults. Keep the storage-availability flag
    // truthful about the API itself and let the notices explain the mode.
    setStorageNotice();
    return false;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.demo));
    state.storageAvailable = true;
  } catch {
    state.storageAvailable = false;
  }
  setStorageNotice();
  return state.storageAvailable;
}

function normalizeBusinessDraftPlan(value) {
  if (!value || typeof value !== 'object') return null;
  try { return validateBusinessPlan(value); } catch { return null; }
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
    member.display_name = String(member.display_name || 'Simulation profile');
    if (member.id === 'test-student' && ['Demo Student', 'Test Student'].includes(member.display_name)) member.display_name = 'Student';
    if (member.id === 'test-admin' && ['Demo Admin', 'Test Admin'].includes(member.display_name)) member.display_name = 'Admin';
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
    member.businessDraftPlan = member.business ? null : normalizeBusinessDraftPlan(member.businessDraftPlan);
    member.lifeBackground = normalizeLifeBackground(member.lifeBackground);
    member.lifeEvents = normalizeLifeEventState(member.lifeEvents);
    member.marketplace = normalizeMarketplaceState(member.marketplace);
    member.banking = normalizeLoanState(member.banking);
  }
  const storedActiveId = value.active_member_id === 'demo-student' ? 'test-student'
    : value.active_member_id === 'demo-admin' ? 'test-admin' : value.active_member_id;
  const activeMemberId = members.some((member) => member.id === storedActiveId) ? storedActiveId : 'test-student';
  return {
    version: 1,
    active_member_id: activeMemberId,
    members,
    market: normalizeFictionalMarket(value.market),
    practiceMarket: value.practiceMarket === undefined
      ? seedMarketLedgerFromMembers(members)
      : normalizeMarketLedger(value.practiceMarket)
  };
}

function loadDemoState() {
  let raw = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
    state.storageAvailable = true;
  } catch {
    state.storageAvailable = false;
  }
  if (raw !== null && String(raw).trim()) {
    try {
      const normalized = normalizeDemoState(JSON.parse(raw));
      if (normalized) {
        state.demo = normalized;
        return;
      }
    } catch { /* Fall through to the unreadable-data path. */ }
    state.demo = freshDemoState();
    state.savedDataUnreadable = true;
    return;
  }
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
}

function setMessage(id, message, kind = '') {
  const node = $(id);
  if (!node) return;
  if (id === 'trade-message') {
    const completed = kind === 'success';
    renderTransactionStatus(
      id,
      completed ? 'completed' : 'declined',
      completed ? 'Fictional trade recorded in this browser; no real money changed.' : `${message} Nothing changed.`
    );
    return;
  }
  node.textContent = message;
  node.className = `form-message${kind ? ` ${kind}` : ''}`;
}

function conciseStatusReason(reason) {
  const text = String(reason ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= 90) return text;
  const boundary = text.slice(0, 87).lastIndexOf(' ');
  return `${text.slice(0, boundary > 0 ? boundary : 87).replace(/[\s.,;:]+$/, '')}…`;
}

function createTransactionStatus(status, reason) {
  if (!['completed', 'pending', 'declined'].includes(status)) return document.createDocumentFragment();
  const wrap = document.createElement('div');
  wrap.className = 'mh-status-wrap';
  const pill = document.createElement('span');
  pill.className = 'mh-status';
  pill.dataset.state = status;
  const dot = document.createElement('span');
  dot.className = 'mh-status__dot';
  dot.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.textContent = ({ completed: 'Completed', pending: 'Pending', declined: 'Declined' })[status];
  pill.append(dot, label);
  wrap.append(pill);
  const copy = conciseStatusReason(reason);
  if (copy) {
    const explanation = document.createElement('p');
    explanation.className = 'mh-status__reason';
    explanation.textContent = copy;
    wrap.append(explanation);
  }
  return wrap;
}

function renderTransactionStatus(id, status, reason) {
  const node = $(id);
  if (!node) return;
  node.className = 'form-message mh-status-message';
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.setAttribute('aria-atomic', 'true');
  node.replaceChildren(createTransactionStatus(status, reason));
}

function clearTransactionStatus(id) {
  const node = $(id);
  if (!node) return;
  node.className = 'form-message mh-status-message';
  node.replaceChildren();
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

function createEmptyState(title, copy) {
  const wrap = document.createElement('div');
  wrap.className = 'empty';
  const heading = document.createElement('p');
  heading.className = 'empty-title';
  heading.textContent = title;
  wrap.append(heading);
  if (copy) {
    const description = document.createElement('p');
    description.className = 'empty-copy';
    description.textContent = copy;
    wrap.append(description);
  }
  return wrap;
}

function createMoneyEmptyState(title, copy, actionLabel, action = {}) {
  const wrap = document.createElement('section');
  wrap.className = 'mh-empty-state';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const description = document.createElement('p');
  description.textContent = copy;
  const button = document.createElement('button');
  button.className = 'btn btn-secondary';
  button.type = 'button';
  button.textContent = actionLabel;
  if (action.portalTarget) button.dataset.portalTarget = action.portalTarget;
  if (action.goalCreate) button.dataset.goalEmptyAction = 'true';
  wrap.append(heading, description, button);
  return wrap;
}

function createReceiptCard({ title, lines, status = 'completed', reason }) {
  const card = document.createElement('article');
  card.className = 'mh-receipt';
  const heading = document.createElement('h4');
  heading.className = 'mh-receipt__title';
  heading.textContent = title;
  card.append(heading);
  const items = document.createElement('dl');
  items.className = 'mh-receipt__items';
  for (const item of lines) {
    const row = document.createElement('div');
    row.className = 'mh-receipt__line';
    const label = document.createElement('dt');
    label.textContent = item.label;
    const value = document.createElement('dd');
    value.classList.add('tnum');
    value.textContent = item.value;
    row.append(label, value);
    items.append(row);
  }
  card.append(items, createTransactionStatus(status, reason));
  return card;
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
  if (state.savedDataUnreadable) return 'Updated in this page’s memory only; the saved data in this browser was left unchanged and will return on your next visit.';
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

// Element that invoked the current mobile-drawer open; keyboard users get
// focus returned here, while swipe opens fall back to the bottom quick routes.
let mobileNavOpener = null;

function setMobileNav(open, { restoreFocus = false } = {}) {
  const nav = $('portal-nav');
  const bottomNav = $('mobile-bottom-nav');
  if (!nav || !bottomNav) return;
  const wasOpen = nav.dataset.open === 'true';
  const isMobile = window.matchMedia?.('(max-width: 760px)')?.matches ?? false;
  const isOpen = Boolean(open && isMobile);
  nav.dataset.open = String(isOpen);
  nav.style.transform = '';
  nav.style.opacity = '';
  $('nav-backdrop').hidden = !isOpen;
  document.body.classList.toggle('menu-open', isOpen);
  const navToggle = $('nav-toggle');
  if (navToggle) navToggle.setAttribute('aria-expanded', String(isOpen));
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
  } else if (!isOpen && wasOpen && restoreFocus) {
    (mobileNavOpener ?? document.querySelector('.mobile-nav-tab'))?.focus({ preventScroll: true });
  }
  if (!isOpen && wasOpen) mobileNavOpener = null;
}

function hasCompletedOnboarding(memberId) {
  if (memberId === 'test-admin') return true;
  const normalizedMemberId = String(memberId ?? '').trim();
  if (!normalizedMemberId || !/^[a-zA-Z0-9_-]+$/.test(normalizedMemberId)) return false;
  const profileId = normalizedMemberId.startsWith('practice-')
    ? normalizedMemberId
    : `practice-${normalizedMemberId}`;
  try {
    const result = loadOnboardingState();
    return result.status === 'loaded'
      && result.state.profiles.some((profile) => profile.id === profileId && profile.completed === true);
  } catch {
    return false;
  }
}

function showPortalPage(page = 'overview', { source } = {}) {
  const valid = new Set(['overview', 'cash-flow', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio']);
  const requested = valid.has(page) ? page : 'overview';
  const unlocked = requested === 'overview' || hasCompletedOnboarding(state.member?.id);
  const target = !unlocked || (requested === 'admin' && state.member?.role !== 'admin') ? 'overview' : requested;
  const previousPage = activePortalPage;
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
  // Choosing a destination inside the open drawer also closes it; restore
  // focus to whatever opened the drawer so keyboard users are not dropped on
  // the body. No-op when the drawer was already closed.
  setMobileNav(false, { restoreFocus: true });
  if (previousPage !== target && (source === 'navigation' || source === 'history')) {
    const pageLabel = ({ overview: 'Home', 'cash-flow': 'Cash flow', savings: 'Savings', investing: 'Investing', business: 'Business', activity: 'Activity', profile: 'Profile', admin: 'Admin', 'look-studio': 'Look Studio' })[target];
    const status = $('portal-status');
    if (status) status.textContent = `${pageLabel ?? 'Page'} page opened.`;
  }
}

function showAdminPanel(panelName = 'members') {
  if (state.member?.role !== 'admin') return;
  const allowed = new Set(['members', 'modules', 'settings']);
  state.adminActivePanel = allowed.has(panelName) ? panelName : 'members';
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
  $('savings-caption').textContent = 'Fictional practice balance · not a real account';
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
      : active
        ? `${career.activeMonths} of ${course.monthsRequired} months done · next milestone: payroll month ${career.activeMonths + 1} of ${course.monthsRequired}`
        : prerequisiteComplete
          ? `0 of ${course.monthsRequired} months done · start the course, then post payroll month 1 of ${course.monthsRequired}`
          : `${course.monthsRequired} successful payroll months · unlocks ${unlockedJob?.name ?? 'a new role'} · first finish ${prerequisite?.name ?? 'the prerequisite course'}`;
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
  const monthlyBillsCents = policy.housingCostCents + policy.transitCents + policy.foodCents + policy.utilitiesCents;
  const hasTakeHome = policy.netPayCents > 0;
  const budgetShare = hasTakeHome ? Math.round((monthlyBillsCents / policy.netPayCents) * 100) : 0;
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
  const budgetTrack = $('overview-budget-track');
  const budgetFill = $('overview-budget-fill');
  const budgetOver = monthlyBillsCents > policy.netPayCents;
  const budgetFillPercent = hasTakeHome ? Math.max(0, Math.min(100, budgetShare)) : 0;
  $('overview-budget-share').textContent = hasTakeHome ? `${budgetShare}% of take-home` : 'No take-home pay';
  budgetFill.style.width = `${budgetFillPercent}%`;
  budgetFill.dataset.state = budgetOver ? 'over' : 'within';
  budgetTrack.setAttribute('aria-valuenow', String(budgetFillPercent));
  budgetTrack.setAttribute('aria-valuetext', hasTakeHome
    ? `${budgetShare}% of take-home pay${budgetOver ? ', above take-home pay' : ''}`
    : 'No take-home pay to compare with monthly bills');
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
  $('property-buy-amount').textContent = formatOrbs(propertyPreview.downPaymentCents);
  $('property-sell-button').hidden = !property;
  $('property-sell-amount').textContent = formatOrbs(currentEquityCents);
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


let activeLedgerScope = 'personal';

function setBusinessLedgerScope(scope, { focus = false } = {}) {
  if (!['personal', 'business'].includes(scope)) return;
  activeLedgerScope = scope;
  for (const name of ['personal', 'business']) {
    const active = name === scope;
    const tab = $(`mh-ledger-tab-${name}`);
    const panel = $(`mh-ledger-panel-${name}`);
    if (!tab || !panel) continue;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = !active;
  }
  const subtitle = $('mh-ledger-subtitle');
  if (subtitle) subtitle.textContent = scope === 'business'
    ? 'Business cash and monthly results stay separate from your personal balances.'
    : 'Personal balances and recent activity for this fictional profile.';
  if (focus) $(`mh-ledger-tab-${scope}`)?.focus();
}

function onBusinessLedgerClick(event) {
  const tab = event.target.closest('button[data-ledger-scope]');
  if (tab) setBusinessLedgerScope(tab.dataset.ledgerScope);
}

function onBusinessLedgerKeydown(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...document.querySelectorAll('#mh-ledger-tabs [role="tab"]')];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
  setBusinessLedgerScope(tabs[next].dataset.ledgerScope, { focus: true });
}

function renderBusinessLedger(business) {
  $('mh-personal-wallet').textContent = formatOrbs(state.member.wallet_cents);
  $('mh-personal-savings').textContent = formatOrbs(state.member.savings_cents);
  $('mh-business-cash').textContent = formatOrbs(business?.cashCents ?? 0);
  const latest = business?.settlements?.[0] ?? null;
  $('mh-business-result').textContent = latest ? formatSignedOrbs(latest.netProfitCents) : '—';
  $('mh-business-result-month').textContent = latest ? formatGameMonth(latest.monthId) : 'No month posted yet';

  const personalList = $('mh-personal-receipts');
  const businessList = $('mh-business-receipts');
  if (!personalList || !businessList) return;
  const businessKinds = new Set(['business-startup', 'business-settlement']);
  const personalEntries = state.member.activity.filter((entry) => !businessKinds.has(entry.kind)).slice(0, 5);
  if (!personalEntries.length) {
    personalList.replaceChildren(createEmptyState('No personal receipts yet', 'Fictional wallet and savings activity will appear here after it is recorded.'));
  } else {
    personalList.replaceChildren(...personalEntries.map((entry) => {
      const amount = Number(entry.amount_cents || 0);
      const title = ({ opening: 'Opening balance', transfer: 'Practice transfer', move: 'Wallet and savings move', trade: 'Fictional trade', 'goal-contribution': 'Savings goal contribution' })[entry.kind] || entry.memo;
      const date = new Date(entry.created_at);
      const lines = [
        { label: 'Details', value: entry.memo },
        { label: 'Amount', value: entry.kind === 'move' ? formatOrbs(Math.abs(amount)) : formatSignedOrbs(amount) },
        { label: 'Recorded', value: Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString() }
      ];
      return createReceiptCard({ title, lines, reason: 'This fictional entry is recorded here; no real payment was sent.' });
    }));
  }

  const businessReceipts = [];
  for (const entry of state.member.activity.filter((item) => item.kind === 'business-startup').slice(0, 5)) {
    const date = new Date(entry.created_at);
    businessReceipts.push(createReceiptCard({
      title: 'Business launch cost',
      lines: [
        { label: 'Details', value: entry.memo },
        { label: 'Amount', value: formatSignedOrbs(Number(entry.amount_cents || 0)) },
        { label: 'Recorded', value: Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString() }
      ],
      reason: 'This fictional launch entry is local; no real payment was sent.'
    }));
  }
  for (const entry of (business?.settlements ?? []).slice(0, 6)) {
    const date = new Date(entry.processedAt ?? '');
    const lines = [
      { label: 'Revenue', value: formatOrbs(entry.revenueCents) },
      { label: 'Supplies', value: formatOrbs(entry.suppliesCents) },
      { label: 'Rent', value: formatOrbs(entry.rentCents) },
      { label: 'Staff', value: formatOrbs(entry.staffCostCents) },
      ...(entry.ownerContributionCents > 0 ? [{ label: 'Wallet support', value: formatOrbs(entry.ownerContributionCents) }] : []),
      { label: entry.netProfitCents < 0 ? 'Operating loss' : 'Operating profit', value: formatSignedOrbs(entry.netProfitCents) },
      { label: 'Closing business cash', value: formatOrbs(entry.closingCashCents) },
      { label: 'Recorded', value: Number.isNaN(date.getTime()) ? formatGameMonth(entry.monthId) : date.toLocaleString() }
    ];
    businessReceipts.push(createReceiptCard({
      title: `${state.member.business?.name || business?.name || 'Business'} · ${formatGameMonth(entry.monthId)}`,
      lines,
      reason: 'This fictional month stays local; business cash remains separate from your wallet.'
    }));
  }
  if (businessReceipts.length) businessList.replaceChildren(...businessReceipts);
  else businessList.replaceChildren(createEmptyState(
    'No business receipts yet',
    'No business costs or sales have been charged. Monthly results appear after an approved local launch.'
  ));
  setBusinessLedgerScope(activeLedgerScope);
}

function renderBusinessHistory(business) {
  const list = $('business-history-list');
  const entries = business?.settlements || [];
  if (!entries.length) {
    list.replaceChildren(createEmptyState(
      'No month settled yet',
      'Advance the game clock after a business is launched to post its first monthly result.'
    ));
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
    businessDraft = normalizeBusinessDraftPlan(state.member.businessDraftPlan) || { ...DEFAULT_BUSINESS_PLAN };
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
  $('business-launch-summary').querySelector('span').textContent = isActive
    ? `Launch cost ${formatOrbs(startupTotalCents)} · wallet ${formatOrbs(state.member.wallet_cents)} · remaining after launch ${formatOrbs(Math.max(0, state.member.wallet_cents - startupTotalCents))}`
    : `Estimated launch cost ${formatOrbs(startupTotalCents)} · saved as a draft · nothing charged yet`;
  $('business-startup-record').textContent = formatOrbs(business ? business.startupCostCents + business.permitFeeCents : startupTotalCents);
  $('business-cash-balance').textContent = formatOrbs(business?.cashCents || 0);
  $('business-created-month').textContent = business ? formatGameMonth(business.createdMonthId) : 'Not started';
  $('business-last-month').textContent = business?.settlements[0]
    ? formatGameMonth(business.settlements[0].monthId) : 'No month posted';
  $('business-submit').textContent = isActive ? 'Save plan' : 'Save draft plan';
  renderBusinessForecast(plan, business);
  renderBusinessHistory(business);
  renderBusinessLedger(business);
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
    $('business-launch-summary').querySelector('span').textContent = state.member.business
      ? `Launch cost · setup + permit · wallet ${formatOrbs(state.member.wallet_cents)}`
      : `Estimated launch cost · setup + permit · nothing charged while your plan is a draft`;
    $('business-submit').textContent = state.member.business ? 'Save plan' : 'Save draft plan';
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
  const options = [createOption('Choose a simulation profile', '')];
  for (const member of state.demo.members.filter((item) => item.id !== state.member.id)) {
    options.push(createOption(`${member.display_name} · ${member.id}`, member.id));
  }
  select.replaceChildren(...options);
  if (state.demo.members.some((member) => member.id === previous && member.id !== state.member.id)) select.value = previous;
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
    meta.textContent = 'Browser storage is unavailable; the local roster cannot be saved right now.';
  } else {
    const count = state.publicRoster.entries.length;
    meta.textContent = `${count} ${count === 1 ? 'entry' : 'entries'} · saved only in this browser · not shared`;
  }

  if (!state.publicRoster.entries.length) {
    list.replaceChildren(createEmptyState(
      'No members yet',
      'The roster starts empty until shared club storage is connected. Add a public alias and role to begin.'
    ));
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
    detail.textContent = 'Public alias · saved only in this browser, not shared';
    const badge = document.createElement('span');
    badge.className = 'admin-member-role';
    badge.textContent = PUBLIC_ROSTER_ROLE_OPTIONS.find(({ value }) => value === entry.role)?.label || 'Member';
    info.append(alias, detail, badge);

    const controls = document.createElement('div');
    controls.className = 'admin-member-controls';
    const remove = document.createElement('button');
    remove.className = 'btn btn-secondary';
    remove.type = 'button';
    remove.textContent = 'Remove from roster';
    remove.setAttribute('aria-label', `Remove ${entry.alias} from the browser-local public roster`);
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
    setMessage('public-roster-message', 'Saved roster data is unavailable or invalid, so no change was made.', 'error');
    return;
  }

  const result = addPublicRosterEntry(state.publicRoster, {
    id: createId('public-roster'),
    alias: $('public-roster-alias').value,
    role: $('public-roster-role').value
  });
  if (!result.ok) {
    const message = result.error === 'invalid-roster'
      ? 'Saved roster data is invalid, so no change was made.'
      : result.error === 'roster-full'
        ? 'This browser-local roster has reached its entry limit.'
        : result.error === 'duplicate-id'
          ? 'That local roster ID is already in use; please try again.'
          : 'Enter a public alias of 1–40 characters and choose a listed club role.';
    setMessage('public-roster-message', message, 'error');
    return;
  }

  const saved = savePublicRoster(result.roster, getBrowserStorage());
  if (!saved.ok) {
    setMessage('public-roster-message', 'Browser storage could not save this roster entry; check storage settings and try again.', 'error');
    return;
  }

  state.publicRoster = saved.roster;
  state.publicRosterStatus = 'loaded';
  $('public-roster-form').reset();
  renderPublicRoster();
  setMessage('public-roster-message', 'Added to this browser only. This roster is not shared with the club.', 'success');
}

function onPublicRosterRemove(event) {
  const button = event.target.closest('button[data-public-roster-remove]');
  if (!button || state.member.role !== 'admin' || !['empty', 'loaded'].includes(state.publicRosterStatus)) return;
  const entry = state.publicRoster.entries.find(({ id }) => id === button.dataset.publicRosterRemove);
  if (!entry) return;
  if (!window.confirm(`Remove “${entry.alias}” from this browser-local roster? This does not change simulation data or any shared club data.`)) return;

  const updatedRoster = removePublicRosterEntry(state.publicRoster, entry.id);
  if (!updatedRoster) {
    setMessage('public-roster-message', 'Saved roster data is invalid, so no change was made.', 'error');
    return;
  }

  const saved = savePublicRoster(updatedRoster, getBrowserStorage());
  if (!saved.ok) {
    setMessage('public-roster-message', 'Browser storage could not save this change; the roster entry was not removed.', 'error');
    return;
  }

  state.publicRoster = saved.roster;
  state.publicRosterStatus = 'loaded';
  renderPublicRoster();
  setMessage('public-roster-message', 'Removed from this browser-local roster only.', 'success');
}

function getRecentActivityEntries(limit = 12) {
  const activity = Array.isArray(state.member?.activity) ? state.member.activity : [];
  return activity
    .map((entry, index) => ({ entry, index, timestamp: Date.parse(entry?.created_at) }))
    .filter(({ entry }) => entry && typeof entry === 'object')
    .sort((left, right) => {
      const leftHasDate = Number.isFinite(left.timestamp);
      const rightHasDate = Number.isFinite(right.timestamp);
      if (leftHasDate && rightHasDate && left.timestamp !== right.timestamp) return right.timestamp - left.timestamp;
      if (leftHasDate !== rightHasDate) return leftHasDate ? -1 : 1;
      return left.index - right.index;
    })
    .slice(0, limit)
    .map(({ entry }) => entry);
}

function renderOverviewActivityPreview() {
  const container = $('overview-recent-activity-list');
  if (!container) return;
  const entries = getRecentActivityEntries(3);

  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'overview-recent-activity__empty';
    const copy = document.createElement('p');
    copy.textContent = 'No local activity yet. Advance a game month or move practice Orbs to start a browser-only activity list.';
    const openActivity = document.createElement('button');
    openActivity.className = 'btn btn-link';
    openActivity.type = 'button';
    openActivity.dataset.portalTarget = 'activity';
    openActivity.textContent = 'Open Activity';
    empty.append(copy, openActivity);
    container.replaceChildren(empty);
    return;
  }

  const list = document.createElement('ul');
  list.className = 'overview-recent-activity__items';
  for (const entry of entries) {
    const item = document.createElement('li');
    item.className = 'overview-recent-activity__item';
    const description = document.createElement('div');
    description.className = 'overview-recent-activity__description';
    const title = document.createElement('span');
    title.className = 'overview-recent-activity__title';
    title.textContent = typeof entry.memo === 'string' && entry.memo.trim() ? entry.memo : 'Local practice activity';
    const date = new Date(entry.created_at);
    const detail = document.createElement('span');
    detail.className = 'overview-recent-activity__detail';
    detail.textContent = Number.isNaN(date.getTime())
      ? 'Fictional activity · date unavailable'
      : `Fictional activity · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    description.append(title, detail);

    const amount = Number.isSafeInteger(entry.amount_cents) ? entry.amount_cents : 0;
    const value = document.createElement('span');
    value.className = 'overview-recent-activity__amount tnum';
    value.dataset.direction = amount >= 0 ? 'in' : 'out';
    value.textContent = entry.kind === 'move'
      ? formatOrbs(Math.abs(amount))
      : `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatOrbs(Math.abs(amount))}`;
    item.append(description, value);
    list.append(item);
  }

  const content = document.createElement('div');
  content.className = 'overview-recent-activity__content';
  content.append(list);
  const openActivity = document.createElement('button');
  openActivity.className = 'btn btn-link overview-recent-activity__all';
  openActivity.type = 'button';
  openActivity.dataset.portalTarget = 'activity';
  openActivity.textContent = 'View all activity';
  content.append(openActivity);
  container.replaceChildren(content);
}

function renderActivity() {
  renderOverviewActivityPreview();
  const list = $('activity-list');
  const entries = getRecentActivityEntries(12);
  if (!entries.length) {
    list.replaceChildren(createMoneyEmptyState(
      'No local activity yet',
      'Advance a game month, move practice Orbs, or place a fictional trade to start this log.',
      'View Overview',
      { portalTarget: 'overview' }
    ));
    return;
  }
  const icons = {
    move: 'arrow-left-right', trade: 'chart-no-axes-combined', transfer: 'arrow-right-left', opening: 'arrow-right-left',
    paycheck: 'banknote', tax: 'receipt', rent: 'house', transit: 'train-front', food: 'shopping-basket', utilities: 'receipt',
    'business-startup': 'banknote', 'business-settlement': 'banknote',
    'life-event': 'arrow-right-left',
    'goal-contribution': 'arrow-left-right',
    'property-purchase': 'house', 'property-payment': 'house', 'property-sale': 'receipt'
  };
  const iconMap = { ArrowLeftRight, ArrowRightLeft, ChartNoAxesCombined, Banknote, Receipt, House, TrainFront, ShoppingBasket };
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const todayKey = dateKey(startOfToday);
  const yesterdayKey = dateKey(startOfYesterday);
  const groups = [];
  const groupsByDay = new Map();
  for (const entry of entries) {
    const date = new Date(entry.created_at);
    const validDate = !Number.isNaN(date.getTime());
    const key = validDate ? dateKey(date) : 'unknown-date';
    let group = groupsByDay.get(key);
    if (!group) {
      const label = !validDate ? 'Date unavailable'
        : key === todayKey ? 'Today'
          : key === yesterdayKey ? 'Yesterday'
            : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
      group = { label, entries: [] };
      groupsByDay.set(key, group);
      groups.push(group);
    }
    group.entries.push({ entry, date, validDate });
  }
  const fragment = document.createDocumentFragment();
  let rowIndex = 0;
  for (const [groupIndex, group] of groups.entries()) {
    const section = document.createElement('section');
    section.className = 'mh-list-group';
    const heading = document.createElement('h2');
    heading.className = 'mh-list-group__label tnum';
    heading.id = `activity-day-${groupIndex}`;
    heading.textContent = group.label;
    section.setAttribute('aria-labelledby', heading.id);
    const rows = document.createElement('ul');
    rows.className = 'mh-list';
    for (const { entry, date, validDate } of group.entries) {
      const row = document.createElement('li');
      row.className = 'mh-row';
      const detailId = `activity-details-${rowIndex}`;
      rowIndex += 1;
      const button = document.createElement('button');
      button.className = 'mh-row__button';
      button.type = 'button';
      button.dataset.activityToggle = 'true';
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', detailId);
      const icon = document.createElement('span'); icon.className = 'mh-row__badge'; icon.setAttribute('aria-hidden', 'true');
      const iconNode = document.createElement('i'); iconNode.setAttribute('data-lucide', icons[entry.kind] || 'arrow-right-left'); icon.append(iconNode);
      const text = document.createElement('span'); text.className = 'mh-row__text';
      const title = document.createElement('span'); title.className = 'mh-row__title'; title.textContent = entry.memo;
      const meta = document.createElement('span'); meta.className = 'mh-row__sub';
      const kind = {
        move: 'Simulation account move', trade: 'Fictional trade', transfer: 'Practice transfer', opening: 'Fictional starting balance',
        paycheck: 'Fictional game paycheck', tax: 'In-app tax withholding', rent: 'Simulated room-share rent',
        transit: 'Simulated transit bill', food: 'Simulated food bill', utilities: 'Simulated utilities bill',
        'business-startup': 'Fictional business launch cost', 'business-settlement': 'Fictional monthly business P&L',
        'life-event': 'Fictional life event', 'goal-contribution': 'Savings goal contribution',
        'property-purchase': 'Fictional local property down payment', 'property-payment': 'Fictional monthly mortgage, tax, and upkeep',
        'property-sale': 'Fictional local property sale'
      }[entry.kind] || 'Local activity';
      const kindLabel = document.createElement('span'); kindLabel.className = 'mh-row__kind'; kindLabel.textContent = kind;
      const timeLabel = document.createElement('span'); timeLabel.className = 'mh-row__timestamp tnum';
      timeLabel.textContent = validDate ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Time unavailable';
      meta.append(kindLabel, timeLabel);
      text.append(title, meta);
      const value = document.createElement('span');
      const amount = Number(entry.amount_cents || 0);
      value.className = 'mh-row__amount tnum';
      value.dataset.direction = amount >= 0 ? 'in' : 'out';
      value.textContent = entry.kind === 'move' ? formatOrbs(Math.abs(amount)) : `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatOrbs(Math.abs(amount))}`;
      button.setAttribute('aria-label', `${entry.memo}, ${value.textContent}. Show details.`);
      button.append(icon, text, value);
      const details = document.createElement('div');
      details.className = 'mh-row__details';
      details.id = detailId;
      details.hidden = true;
      const fullTime = document.createElement('p');
      fullTime.className = 'mh-row__details-time tnum';
      fullTime.textContent = validDate ? date.toLocaleString() : 'Time unavailable';
      details.append(fullTime, createTransactionStatus('completed', 'This fictional entry was recorded here; no real payment was sent.'));
      row.append(button, details);
      rows.append(row);
    }
    section.append(heading, rows);
    fragment.append(section);
  }
  list.replaceChildren(fragment);
  createIcons({ icons: iconMap, attrs: { 'stroke-width': '1.8' } });
}

function onActivityRowToggle(event) {
  const button = event.target.closest('button[data-activity-toggle]');
  if (!button || !$('activity-list').contains(button)) return;
  const details = document.getElementById(button.getAttribute('aria-controls'));
  const isOpen = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!isOpen));
  if (details) details.hidden = isOpen;
}

function previousMarketMonthId(monthId) {
  const [year, month] = String(monthId ?? '').split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return monthId;
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  return `${previous.year}-${String(previous.month).padStart(2, '0')}`;
}

function renderMarket() {
  const list = $('market-watchlist');
  if (!list) return;
  const fragment = document.createDocumentFragment();
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const monthId = state.market.currentMonthId;
  $('market-month').textContent = `Fictional market month: ${formatGameMonth(monthId)}. Prices move only when a game month successfully posts; each sparkline compares the current quote with one reference point, not stored long-term history.`;

  for (const asset of state.marketAssets) {
    const quote = state.quoteBySymbol.get(asset.symbol);
    if (!quote || !Number.isSafeInteger(quote.price_cents) || quote.price_cents < 1) continue;
    const currentPrice = quote.price_cents;
    const changeCents = Number.isSafeInteger(quote.change_cents) ? quote.change_cents : 0;
    const derivedReference = currentPrice - changeCents;
    const referencePrice = Number.isSafeInteger(derivedReference) && derivedReference > 0
      ? derivedReference
      : currentPrice;
    const isOpeningMonth = monthId === DEFAULT_GAME_MONTH_ID;
    const points = [
      {
        label: isOpeningMonth ? 'Opening practice reference' : formatGameMonth(previousMarketMonthId(monthId)),
        priceCents: referencePrice
      },
      { label: formatGameMonth(monthId), priceCents: currentPrice }
    ];

    const row = document.createElement('div');
    row.className = 'mh-watch';
    row.setAttribute('role', 'listitem');
    row.setAttribute('aria-label', `${asset.name} (${asset.symbol}), ${asset.sector}, fictional price ${formatOrbs(currentPrice)}. ${quote.scenario_label}`);

    const identity = document.createElement('div');
    identity.className = 'mh-watch__identity';
    const ticker = document.createElement('span');
    ticker.className = 'mh-watch__ticker';
    ticker.textContent = asset.symbol;
    const name = document.createElement('span');
    name.className = 'mh-watch__name';
    name.textContent = asset.name;
    identity.append(ticker, name);

    const scrubber = document.createElement('div');
    scrubber.className = 'mh-watch__scrubber';
    scrubber.tabIndex = 0;
    scrubber.setAttribute('role', 'slider');
    scrubber.setAttribute('aria-orientation', 'horizontal');
    scrubber.setAttribute('aria-label', `Fictional price points for ${asset.name}. Use arrow keys or move across the sparkline to explore.`);
    scrubber.setAttribute('aria-valuemin', '0');
    scrubber.setAttribute('aria-valuemax', '1');
    scrubber.setAttribute('aria-valuenow', '1');

    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('class', 'mh-watch__sparkline');
    svg.setAttribute('width', '64');
    svg.setAttribute('height', '24');
    svg.setAttribute('viewBox', '0 0 64 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const y of [6, 12, 18]) {
      const gridline = document.createElementNS(svgNamespace, 'line');
      gridline.setAttribute('class', 'mh-watch__gridline');
      gridline.setAttribute('x1', '0');
      gridline.setAttribute('x2', '64');
      gridline.setAttribute('y1', String(y));
      gridline.setAttribute('y2', String(y));
      svg.append(gridline);
    }
    const low = Math.min(referencePrice, currentPrice);
    const high = Math.max(referencePrice, currentPrice);
    const range = high - low;
    const yFor = (price) => range === 0 ? 12 : 20 - ((price - low) / range) * 16;
    const line = document.createElementNS(svgNamespace, 'polyline');
    line.setAttribute('class', 'mh-watch__line');
    line.setAttribute('points', `0,${yFor(referencePrice)} 64,${yFor(currentPrice)}`);
    svg.append(line);

    const tooltip = document.createElement('span');
    tooltip.className = 'mh-watch__tooltip';
    tooltip.id = `mh-watch-tooltip-${asset.symbol}`;
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    scrubber.setAttribute('aria-describedby', tooltip.id);

    const updateSelection = (index) => {
      const selectedIndex = Math.max(0, Math.min(1, index));
      const point = points[selectedIndex];
      scrubber.setAttribute('aria-valuenow', String(selectedIndex));
      scrubber.setAttribute('aria-valuetext', `${point.label}, fictional price ${formatOrbs(point.priceCents)}. ${quote.scenario_label}`);
      tooltip.textContent = `${point.label} · ${formatOrbs(point.priceCents)}`;
      tooltip.hidden = false;
    };
    const scrubPointer = (event) => {
      const bounds = scrubber.getBoundingClientRect();
      if (!bounds.width) return;
      const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
      updateSelection(ratio < 0.5 ? 0 : 1);
    };
    scrubber.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'mouse') scrubber.setPointerCapture?.(event.pointerId);
      scrubPointer(event);
    });
    scrubber.addEventListener('pointermove', scrubPointer);
    scrubber.addEventListener('pointerleave', () => {
      if (document.activeElement !== scrubber) tooltip.hidden = true;
    });
    scrubber.addEventListener('focus', () => updateSelection(1));
    scrubber.addEventListener('blur', () => { tooltip.hidden = true; });
    scrubber.addEventListener('keydown', (event) => {
      const current = Number(scrubber.getAttribute('aria-valuenow')) || 0;
      const next = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? current - 1
        : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? current + 1
          : event.key === 'Home' ? 0 : event.key === 'End' ? 1 : null;
      if (next === null) return;
      event.preventDefault();
      updateSelection(next);
    });
    scrubber.append(svg, tooltip);

    const change = document.createElement('span');
    change.className = 'mh-watch__change tnum';
    change.textContent = formatSignedPercentBps(quote.change_bps);
    change.setAttribute('aria-label', `Fictional change this game month: ${change.textContent}`);

    row.append(identity, scrubber, change);
    fragment.append(row);
  }

  list.replaceChildren(fragment);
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
    list.replaceChildren(createEmptyState(
      'No practice shares yet',
      'Buy an invented company from the classroom market to open a browser-local position.'
    ));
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

function renderOverviewAreaPreviews() {
  const savingsValue = $('overview-savings-preview-value');
  const investmentValue = $('overview-investing-preview-value');
  if (!savingsValue || !investmentValue) return;

  const savingsCents = Number.isSafeInteger(state.member.savings_cents) ? state.member.savings_cents : 0;
  savingsValue.textContent = formatOrbs(savingsCents);

  const investmentNote = $('overview-investing-preview-note');
  try {
    const totals = calculatePortfolioTotalsCents(
      state.positions,
      state.market.quotes,
      state.member.realized_investment_pl_cents
    );
    investmentValue.textContent = formatOrbs(totals.currentValueCents);
    if (investmentNote) {
      const positionCount = state.positions.length;
      investmentNote.textContent = positionCount
        ? `${positionCount} fictional local ${positionCount === 1 ? 'position' : 'positions'} · classroom prices`
        : 'No practice shares yet. Browse invented companies in the classroom market.';
    }
  } catch {
    investmentValue.textContent = 'Not available';
    if (investmentNote) investmentNote.textContent = 'This browser-local portfolio is outside the supported sample range.';
  }
}

function renderTrades() {
  const list = $('trade-history');
  if (!state.recentTrades.length) {
    list.replaceChildren(createEmptyState(
      'No practice trades yet',
      'Fictional trades appear here after you place one. Whole shares only; nothing leaves this browser.'
    ));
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
  const form = $('goal-contribution-form');
  if (!form || form.dataset.goalId !== String(goalId)) return;
  const status = $('goal-contribution-message');
  status.textContent = message;
  status.className = `form-message mh-contribution-message${kind ? ` ${kind}` : ''}`;
}

function openGoalContributionSheet(goal) {
  const form = $('goal-contribution-form');
  const input = $('goal-contribution-amount');
  const dialog = $('goal-contribution-sheet');
  const target = Number(goal.target_cents);
  const balance = contributionBalanceCents(goal);
  const remaining = Number.isSafeInteger(target) ? Math.max(0, target - balance) : 0;
  const limit = Math.max(0, Math.min(remaining, state.member.wallet_cents));
  form.dataset.goalId = String(goal.id);
  input.value = '';
  input.max = `${Math.floor(limit / 100)}.${String(limit % 100).padStart(2, '0')}`;
  $('goal-contribution-goal').textContent = goal.goal_name;
  $('goal-contribution-wallet').textContent = formatOrbs(state.member.wallet_cents);
  $('goal-contribution-limit').textContent = formatOrbs(limit);
  $('goal-contribution-message').textContent = '';
  $('goal-contribution-message').className = 'form-message mh-contribution-message';
  $('goal-contribution-submit').disabled = limit < 1;
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
}

function renderSavingsGoals() {
  const list = $('savings-goal-list');
  if (!state.savingsGoals.length) {
    list.replaceChildren(createMoneyEmptyState(
      'No savings targets yet',
      'Create a practice target, then add fictional Orbs from your local wallet.',
      'Create a goal',
      { goalCreate: true }
    ));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const goal of state.savingsGoals) {
    const target = Number(goal.target_cents);
    const isFundedGoal = hasGoalSavingsBalance(goal);
    const balance = isFundedGoal ? goal.saved_cents : state.member.savings_cents;
    const contributionBalance = contributionBalanceCents(goal);
    const remaining = Number.isSafeInteger(target) ? Math.max(0, target - contributionBalance) : 0;
    const contributionLimit = Math.max(0, Math.min(remaining, state.member.wallet_cents));
    const progress = target > 0 ? Math.max(0, Math.min(100, Math.round((balance / target) * 100))) : 0;
    const row = document.createElement('article'); row.className = 'mh-lesson';
    const header = document.createElement('div'); header.className = 'mh-lesson__head';
    const heading = document.createElement('div'); heading.className = 'mh-lesson__heading';
    const step = document.createElement('p'); step.className = 'mh-lesson__step'; step.textContent = 'Savings goal';
    const title = document.createElement('h2'); title.className = 'mh-lesson__title'; title.textContent = goal.goal_name;
    heading.append(step, title);
    const actions = document.createElement('div'); actions.className = 'mh-goal-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn-secondary mh-goal-utility'; edit.dataset.goalAction = 'edit'; edit.dataset.goalId = String(goal.id); edit.textContent = 'Edit';
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-secondary mh-goal-utility'; remove.dataset.goalAction = 'delete'; remove.dataset.goalId = String(goal.id); remove.textContent = 'Delete';
    actions.append(edit, remove);
    header.append(heading, actions);
    const progressTrack = document.createElement('div');
    progressTrack.className = 'mh-progress';
    progressTrack.setAttribute('role', 'progressbar');
    progressTrack.setAttribute('aria-label', `${goal.goal_name} progress`);
    progressTrack.setAttribute('aria-valuemin', '0');
    progressTrack.setAttribute('aria-valuemax', '100');
    progressTrack.setAttribute('aria-valuenow', String(progress));
    progressTrack.setAttribute('aria-valuetext', `${progress}% saved toward ${goal.goal_name}`);
    const progressFill = document.createElement('span');
    progressFill.className = 'mh-progress__fill';
    progressFill.style.width = `${progress}%`;
    progressTrack.append(progressFill);
    const checklist = document.createElement('ul'); checklist.className = 'mh-checklist';
    const checklistItem = document.createElement('li');
    checklistItem.className = 'mh-checklist__item';
    checklistItem.dataset.done = String(progress >= 100);
    const dot = document.createElement('span'); dot.className = 'mh-checklist__dot'; dot.setAttribute('aria-hidden', 'true');
    const savedCopy = document.createElement('span'); savedCopy.className = 'mh-checklist__copy';
    const savedAmount = document.createElement('strong'); savedAmount.className = 'tnum'; savedAmount.textContent = formatOrbs(balance);
    const targetAmount = document.createElement('strong'); targetAmount.className = 'tnum'; targetAmount.textContent = formatOrbs(target);
    savedCopy.append(document.createTextNode('Saved '), savedAmount, document.createTextNode(' of '), targetAmount);
    const progressValue = document.createElement('span'); progressValue.className = 'mh-checklist__value tnum'; progressValue.textContent = `${progress}%`;
    checklistItem.append(dot, savedCopy, progressValue);
    checklist.append(checklistItem);
    const note = document.createElement('p');
    note.className = 'mh-lesson__copy';
    note.textContent = progress >= 100 ? 'Target reached. Your savings remain in this browser.'
      : isFundedGoal ? 'Goal funds are reserved within local savings.'
        : 'Older targets show shared savings until their first contribution.';
    const contribute = document.createElement('button');
    contribute.className = `btn ${progress >= 100 ? 'btn-secondary' : 'btn-primary'} full mh-goal-cta`;
    contribute.type = 'button';
    contribute.dataset.goalAction = 'contribute';
    contribute.dataset.goalId = String(goal.id);
    contribute.disabled = progress >= 100 || contributionLimit < 1;
    contribute.textContent = progress >= 100 ? 'Goal complete' : 'Add money';
    row.append(header, progressTrack, checklist, note, contribute);
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderProposals() {
  const list = $('proposal-list');
  if (!state.proposals.length) {
    list.replaceChildren(createEmptyState(
      'No local ideas yet',
      'Save an idea above to practise the form. Ideas stay in this browser and are not sent for review.'
    ));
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
  const profileRole = roleLabel[state.member.role] || 'Member';
  $('club-label').textContent = 'Business & Finance Club · learning simulation';
  $('role-pill').textContent = `${profileRole} · local simulation`;
  $('profile-name').textContent = state.member.display_name;
  $('profile-role').textContent = `${profileRole} · local simulation profile`;
  $('profile-id').textContent = state.member.id;
  $('account-access-value').textContent = 'Browser-local only · no account or sign-in';
  const lifeBackgroundNode = $('life-background-value');
  if (lifeBackgroundNode) {
    const description = describeLifeBackground(state.member.lifeBackground);
    lifeBackgroundNode.textContent = description ?? 'No fictional life background saved for this profile yet.';
    $('life-background-fact').hidden = !description;
  }
  $('user-email').textContent = `${state.member.display_name} · local profile`;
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
  renderPersonalProgress();
}

const PERSONAL_PROGRESS_LABELS = [
  ['months-settled', 'Months settled', (progress) => String(progress.monthsSettled)],
  ['latest-cash-flow', 'Latest month’s net cash flow', (progress) => progress.latestNetCashFlowCents === null ? 'No month settled yet' : formatSignedOrbs(progress.latestNetCashFlowCents)],
  ['goals', 'Savings goals funded', (progress) => `${progress.fundedGoalsCount} of ${progress.savingsGoalsCount}`],
  ['trades', 'Practice trades placed', (progress) => String(progress.tradesCount)],
  ['business', 'Business months settled', (progress) => String(progress.businessMonthsSettled)],
  ['life-events', 'Fictional life events resolved', (progress) => String(progress.lifeEventsResolved)],
  ['purchases', 'Marketplace purchases', (progress) => String(progress.marketplacePurchases)],
  ['loan', 'Fictional loan balance', (progress) => progress.loanRemainingCents === null ? 'None' : formatOrbs(progress.loanRemainingCents)]
];

function renderPersonalProgress() {
  const metrics = $('personal-progress-metrics');
  if (!metrics) return;
  let progress;
  try {
    progress = calculatePersonalProgress(state.member);
  } catch {
    metrics.replaceChildren();
    return;
  }
  metrics.replaceChildren(...PERSONAL_PROGRESS_LABELS.map(([key, label, format]) => {
    const row = document.createElement('div');
    row.className = 'economy-metric';
    row.dataset.personalProgress = key;
    const term = document.createElement('dt');
    term.textContent = label;
    const value = document.createElement('dd');
    value.textContent = format(progress);
    row.append(term, value);
    return row;
  }));
}

function renderAdminInsights() {
  const metrics = $('class-insights-metrics');
  if (!metrics) return;
  // Model-level gate: cohort figures are computed only for an admin viewer.
  const insights = calculateClassInsights(state.demo?.members ?? [], state.member?.role);
  metrics.replaceChildren();
  const copyButton = $('insight-copy');
  if (!insights.ok) {
    setMessage('insight-copy-status', '');
    if (copyButton) copyButton.hidden = true;
    return;
  }
  if (insights.empty) {
    if (copyButton) copyButton.hidden = true;
    metrics.replaceChildren(createEmptyState(
      'No local profiles to summarise',
      'Add or reset a local simulation profile to see whole-cohort practice figures.'
    ));
    return;
  }
  if (copyButton) copyButton.hidden = false;
  const rows = [
    ['Local fictional profiles', String(insights.localProfileCount)],
    ['Settled months in total', String(insights.totalMonthsSettled)],
    ['Average settled months per profile', String(insights.averageMonthsSettled)],
    ['Practice trades in total', String(insights.totalTrades)],
    ['Marketplace purchases in total', String(insights.totalMarketplacePurchases)]
  ];
  metrics.replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('div');
    row.className = 'economy-metric';
    row.dataset.classInsight = 'true';
    const term = document.createElement('dt');
    term.textContent = label;
    const valueNode = document.createElement('dd');
    valueNode.textContent = value;
    row.append(term, valueNode);
    return row;
  }));
  if (copyButton) copyButton.dataset.insightSummary = describeClassInsights(insights) ?? '';
}

function renderCashCushion() {
  const cashFlowPage = $('cash-flow-page');
  if (!cashFlowPage) return;
  let card = cashFlowPage.querySelector('.cash-cushion-card');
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
    cashFlowPage.querySelector('.economy-card')?.after(card);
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

const GOAL_TITLES = {
  'positive-cash-flow': 'Goal 1 · Keep monthly cash flow positive',
  'one-month-reserve': 'Goal 2 · Build a reserve of one month of bills',
  'stress-test': 'Goal 3 · Stress-test income drop and cost increase'
};

function renderLearningGoals() {
  const overview = $('overview-page');
  if (!overview) return;
  let card = overview.querySelector('.learning-goals-card');
  if (!card) {
    card = document.createElement('section');
    card.className = 'panel economy-card learning-goals-card';
    card.setAttribute('aria-labelledby', 'learning-goals-title');

    const heading = document.createElement('div');
    heading.className = 'economy-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'economy-kicker';
    kicker.textContent = 'LEARNING GOALS · FICTIONAL';
    const title = document.createElement('h2');
    title.id = 'learning-goals-title';
    title.textContent = 'Your three learning goals';
    const intro = document.createElement('p');
    intro.className = 'card-intro';
    intro.textContent = 'The three club learning goals, measured from this profile’s current fictional data. They update as your profile changes and are saved nowhere on their own.';
    copy.append(kicker, title, intro);
    const badge = document.createElement('span');
    badge.className = 'pill economy-policy-label';
    badge.textContent = 'Read-only tracking';
    heading.append(copy, badge);

    const list = document.createElement('div');
    list.className = 'learning-goals-list';
    for (const goalId of ['positive-cash-flow', 'one-month-reserve', 'stress-test']) {
      const row = document.createElement('div');
      row.className = 'learning-goal-row';
      row.dataset.learningGoal = goalId;
      const label = document.createElement('h3');
      label.textContent = GOAL_TITLES[goalId];
      const value = document.createElement('p');
      value.className = 'learning-goal-value';
      const message = document.createElement('p');
      message.className = 'economy-policy-note';
      message.setAttribute('data-learning-goal-message', goalId);
      row.append(label, value, message);
      list.append(row);
    }

    const note = document.createElement('p');
    note.className = 'economy-policy-note';
    note.textContent = `${LEARNING_GOALS_NOTES.scope} Sliders in the stress test below are temporary and change nothing on their own.`;
    card.append(heading, list, note);
    overview.querySelector('.shared-scenario-card')?.after(card);
  }

  const economy = normalizeEconomyProfile(state.member.economy);
  const policy = calculateMonthlyPolicy(
    economy.boroughId, economy.jobId, economy.apartmentId, economy.property, economy.career
  );
  const walletCents = Math.max(0, state.member.wallet_cents);
  const unassignedSavingsCents = Math.max(0, Math.max(0, state.member.savings_cents) - assignedGoalSavingsCents(state.member));
  const incomeReductionBps = Math.round(Number($('budget-stress-income')?.value ?? 0) * 100);
  const billIncreaseBps = Math.round(Number($('budget-stress-bills')?.value ?? 0) * 100);
  let progress;
  try {
    progress = calculateGoalProgress({
      policy,
      availableReserveCents: walletCents + unassignedSavingsCents,
      incomeReductionBps,
      billIncreaseBps
    });
  } catch {
    return;
  }
  const messages = describeGoalProgress(progress);
  const [cashFlow, reserve, stressTest] = progress.goals;

  const cashFlowNode = card.querySelector('[data-learning-goal="positive-cash-flow"] .learning-goal-value');
  cashFlowNode.textContent = `${formatSignedOrbs(cashFlow.valueCents)} per month after scenario bills`;
  const reserveNode = card.querySelector('[data-learning-goal="one-month-reserve"] .learning-goal-value');
  reserveNode.textContent = `${formatOrbs(reserve.valueCents)} of ${formatOrbs(reserve.targetCents)} · ${reserve.percent}% of one month of bills`;
  const stressNode = card.querySelector('[data-learning-goal="stress-test"] .learning-goal-value');
  stressNode.textContent = `Shortfall before shock: ${formatOrbs(stressTest.baselineShortfallCents)} → under the current shock: ${formatOrbs(stressTest.stressedShortfallCents)}`;
  for (const [goalId, message] of [['positive-cash-flow', messages[0]], ['one-month-reserve', messages[1]], ['stress-test', messages[2]]]) {
    card.querySelector(`[data-learning-goal-message="${goalId}"]`).textContent = message;
  }
}

function onboardingNeighborhoodFor(member) {
  // Onboarding records use the canonical profile ID for created profiles and
  // practice-<memberId> for the fictional development fixtures.
  const onboardingId = member.id.startsWith('practice-') ? member.id : `practice-${member.id}`;
  const { state: onboarding } = loadOnboardingState();
  const profile = onboarding.profiles.find((candidate) => candidate.id === onboardingId);
  return profile?.neighborhoods[0] ?? null;
}

// Deterministic fictional NYC context for event selection: the profile's
// neighborhood interest if set, else its scenario borough, else the city-wide
// layer. Preference data from profile setup — never an address or live data.
function nycContextIdFor(member) {
  const neighborhoodId = onboardingNeighborhoodFor(member);
  if (neighborhoodId) return `neighborhood:${neighborhoodId}`;
  const { boroughId } = normalizeEconomyProfile(member.economy);
  return boroughId ? `borough:${boroughId}` : 'city';
}

function renderCityMarket() {
  const overview = $('overview-page');
  if (!overview) return;
  let card = overview.querySelector('.city-market-card');
  if (!card) {
    card = document.createElement('section');
    card.className = 'panel economy-card city-market-card';
    card.setAttribute('aria-labelledby', 'city-market-title');

    const heading = document.createElement('div');
    heading.className = 'economy-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'economy-kicker';
    kicker.textContent = 'NYC MARKET CONTEXT · FICTIONAL';
    const title = document.createElement('h2');
    title.id = 'city-market-title';
    title.textContent = 'Fictional NYC market context';
    const intro = document.createElement('p');
    intro.className = 'card-intro';
    intro.textContent = 'Your own fictional figures, shown beside invented neighborhood, borough, city, and broader-market indicators. Each layer stays separate.';
    copy.append(kicker, title, intro);
    const badge = document.createElement('span');
    badge.className = 'pill economy-policy-label';
    badge.textContent = 'Read-only context';
    heading.append(copy, badge);

    const list = document.createElement('dl');
    list.className = 'economy-metrics';
    list.setAttribute('aria-label', 'Fictional NYC market layers');
    for (const layerId of ['personal', 'neighborhood', 'borough', 'city', 'market']) {
      const metric = document.createElement('div');
      metric.className = 'economy-metric';
      metric.dataset.cityMarketLayer = layerId;
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      const note = document.createElement('p');
      note.className = 'economy-policy-note';
      metric.append(term, value, note);
      list.append(metric);
    }

    const policy = document.createElement('p');
    policy.className = 'economy-policy-note';
    policy.textContent = `${CITY_MARKET_NOTE} Neighborhood interests are preferences from profile setup, never an address or a claim about where a real student lives. Whole-class figures stay out of student views.`;
    card.append(heading, list, policy);
    overview.querySelector('.learning-goals-card')?.after(card);
  }

  const economy = normalizeEconomyProfile(state.member.economy);
  const policy = calculateMonthlyPolicy(
    economy.boroughId, economy.jobId, economy.apartmentId, economy.property, economy.career
  );
  let layers;
  try {
    layers = buildCityMarketLayers({
      boroughId: economy.boroughId,
      neighborhoodId: onboardingNeighborhoodFor(state.member),
      personalMonthlyBillsCents: policy.totalBillsCents
    }).layers;
  } catch {
    return;
  }

  for (const layer of layers) {
    const metric = card.querySelector(`[data-city-market-layer="${layer.id}"]`);
    if (!metric) continue;
    metric.querySelector('dt').textContent = layer.label;
    const value = metric.querySelector('dd');
    if (layer.id === 'personal') {
      value.textContent = `${formatOrbs(layer.monthlyBillsCents)} in monthly household bills`;
    } else if (layer.starterRentIndexCents !== undefined) {
      const gigNote = layer.practiceGigIndex !== undefined
        ? ` · practice-gig index ${layer.practiceGigIndex}` : '';
      value.textContent = `Fictional starter-rent index ${formatOrbs(layer.starterRentIndexCents)}${gigNote}`;
    } else if (layer.trendBps !== undefined) {
      value.textContent = `Fictional trend: +${(layer.trendBps / 100).toFixed(2)}% per practice month, fixed in-app prices`;
    } else {
      value.textContent = 'Not available for this profile yet.';
    }
    metric.querySelector('.economy-policy-note').textContent = layer.note;
  }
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
  renderAdminInsights();
  renderCashCushion();
  renderLearningGoals();
  renderCityMarket();
  renderBusiness();
  renderMarketplace();
  renderBanking();
  renderRecipientOptions();
  renderActivity();
  renderMarket();
  updateTradeEstimate();
  renderPositions();
  renderOverviewAreaPreviews();
  renderTrades();
  renderProposals();
  renderSavingsGoals();
  renderSavingsPlanner();
  renderLifeEvents();
  if (state.member.role === 'admin') {
    renderPublicRoster();
  }
  showAdminPanel(state.adminActivePanel);
  $('portal-summary').textContent = 'Fictional data for this browser only · not shared with club members.';
  $('wallet-actions-help').textContent = 'Actions update fictional simulation balances in this browser.';
  $('transfer-intro').textContent = 'Choose a fictional simulation profile and amount. The change stays in this browser and is not sent to anyone.';
  $('recipient-help').textContent = 'These are fictional simulation profiles, not club members or accounts.';
  $('recipient-id').previousElementSibling.textContent = 'Simulation recipient';
  $('recipient-id').placeholder = 'Choose a simulation profile';
  $('move-intro').textContent = 'Move fictional Orbs between this profile’s wallet and savings balance. The change is local only.';
  $('goal-list-intro').textContent = 'Goal balances are earmarks within local savings, capped at each target and protected from savings-to-wallet withdrawals. A fictional 2% APR applies to total savings; interest is credited to general savings, not individual goals. Older targets keep their shared-savings display until first funded.';
  $('trade-intro').textContent = 'Whole shares only. This learning simulation uses fixed fictional prices and updates this browser’s practice balance and positions.';
  $('positions-intro').textContent = 'Fictional positions in this browser’s learning simulation only.';
  $('trades-intro').textContent = 'Simulation records use fictional prices; no live data or real securities.';
  $('member-profile-intro').textContent = 'This fictional profile belongs to the local learning simulation, not a club account.';
  $('activity-title').textContent = 'Simulation activity';
  $('transfer-title').textContent = 'Record a practice transfer';
  $('move-title').textContent = 'Move between wallet and savings';
  $('transfer-button').textContent = 'Transfer';
  $('move-button').textContent = 'Move';
  $('trade-button').disabled = false;
  $('trade-button').textContent = 'Place trade';
  $('proposal-button').textContent = 'Save idea';
  $('market-disclaimer').textContent = 'This finance-learning simulation uses fictional assets and prices. Trades update only this browser’s simulation data; there is no live market, brokerage, bank connection, cash, or real-money transaction.';
  $('proposal-disclaimer').textContent = 'Simulation only: ideas stay in this browser. They are not submitted for club review, approval, funding, or launch.';
  $('proposal-intro').textContent = 'Describe a business idea for the simulation. It is stored only in this browser; no club leader receives or reviews it.';
  $('proposal-list-intro').textContent = 'Ideas saved in this browser are not submissions to the club.';
  $('market-fee-note').textContent = 'Practice fee: 0.50% per trade. The amount is calculated locally from a fixed fictional price.';
  $('portal-status').className = 'status-box';
  $('portal-status').textContent = 'LOCAL LEARNING SIMULATION · BROWSER ONLY · Fictional profiles, balances, and activity stay in this browser; the club roster is separate and browser-local.';
  renderProfileOptions();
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
  $('savings-goal-submit').textContent = 'Save goal';
  $('savings-goal-cancel').hidden = false;
  setMessage('savings-goal-message', 'Editing this browser-local savings target only.');
  if ($('savings-goal-form').hidden) $('savings-goal-form-toggle').click();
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

function updateKeypadAmount(input, key) {
  const value = String(input.value ?? '');
  let next = value;
  if (key === 'backspace') next = value.slice(0, -1);
  else if (key === 'decimal') {
    if (value.includes('.')) return false;
    next = value ? `${value}.` : '0.';
  } else if (/^\d$/.test(key)) {
    const [whole = '', fraction] = value.split('.');
    if (fraction !== undefined && fraction.length >= 2) return false;
    next = fraction === undefined && whole === '0' ? key : `${value}${key}`;
  } else return false;

  if (next && !/^\d+(?:\.\d{0,2})?$/.test(next)) return false;
  if (next && !next.endsWith('.')) {
    const [whole = '0', fraction = ''] = next.split('.');
    const cents = BigInt(whole || '0') * 100n + BigInt((fraction + '00').slice(0, 2));
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return false;
  }
  input.value = next;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function onAmountKeypadClick(event) {
  const button = event.target.closest('button[data-key]');
  const keypad = button?.closest('[data-amount-keypad]');
  if (!button || !keypad) return;
  const input = $(keypad.dataset.keypadTarget);
  if (!input) return;
  if (!updateKeypadAmount(input, button.dataset.key)) return;
  if (document.documentElement.dataset.platform === 'android') navigator.vibrate?.(8);
}

function onTransfer(event) {
  event.preventDefault();
  const recipientId = $('recipient-id').value;
  const recipient = state.demo.members.find((member) => member.id === recipientId);
  if (!recipient) { renderTransactionStatus('transfer-message', 'declined', 'Choose a fictional profile; nothing changed.'); return; }
  if (recipient.id === state.member.id) { renderTransactionStatus('transfer-message', 'declined', 'Choose a different profile; nothing changed.'); return; }
  let amount;
  try { amount = parseCents($('transfer-amount').value); }
  catch (error) { renderTransactionStatus('transfer-message', 'declined', `${error.message} Nothing changed.`); return; }
  if (state.member.wallet_cents < amount) { renderTransactionStatus('transfer-message', 'declined', 'The local wallet cannot cover that amount; nothing changed.'); return; }
  const note = $('transfer-note').value.trim() || 'Practice transfer';
  state.member.wallet_cents -= amount;
  recipient.wallet_cents += amount;
  addActivity(state.member, 'transfer', `Sent ${formatOrbs(amount)} to ${recipient.display_name}: ${note}`, -amount);
  addActivity(recipient, 'transfer', `Received ${formatOrbs(amount)} from ${state.member.display_name}`, amount);
  $('transfer-form').reset();
  renderLocalState();
  renderTransactionStatus('transfer-message', 'completed', 'Fictional balances moved here only; no real payment was sent.');
}

function onMove(event) {
  event.preventDefault();
  let amount;
  try { amount = parseCents($('move-amount').value); }
  catch (error) { renderTransactionStatus('move-message', 'declined', `${error.message} Nothing changed.`); return; }
  const direction = $('move-direction').value;
  if (direction === 'wallet_to_savings') {
    if (state.member.wallet_cents < amount) { renderTransactionStatus('move-message', 'declined', 'The local wallet cannot cover that amount; nothing changed.'); return; }
    state.member.wallet_cents -= amount; state.member.savings_cents += amount;
  } else {
    const availableSavings = Math.max(0, state.member.savings_cents - assignedGoalSavingsCents());
    if (availableSavings < amount) { renderTransactionStatus('move-message', 'declined', 'Some savings are reserved for goals; nothing changed.'); return; }
    state.member.savings_cents -= amount; state.member.wallet_cents += amount;
  }
  const destination = direction === 'wallet_to_savings' ? 'Savings' : 'Wallet';
  addActivity(state.member, 'move', `Moved ${formatOrbs(amount)} to the ${destination} account`, amount);
  $('move-form').reset();
  renderLocalState();
  renderTransactionStatus('move-message', 'completed', 'Fictional balances moved between your local accounts.');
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
    if (!position || position.shares < shares) { setMessage('trade-message', 'There are not enough practice shares in this profile.', 'error'); return; }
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
    if (!goal) { setMessage('savings-goal-message', 'That savings target no longer exists in this profile.', 'error'); return; }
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
  const form = event.currentTarget;
  if (!form || form !== $('goal-contribution-form')) return;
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
  const remainingAfter = Math.max(0, Number(goal.target_cents) - contributionBalanceCents(goal));
  const limitAfter = Math.max(0, Math.min(remainingAfter, state.member.wallet_cents));
  $('goal-contribution-amount').value = '';
  $('goal-contribution-amount').max = `${Math.floor(limitAfter / 100)}.${String(limitAfter % 100).padStart(2, '0')}`;
  $('goal-contribution-wallet').textContent = formatOrbs(state.member.wallet_cents);
  $('goal-contribution-limit').textContent = formatOrbs(limitAfter);
  $('goal-contribution-submit').disabled = limitAfter < 1;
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

  // TODO Task 9 is owner-blocked: there is no approved launch-review workflow yet,
  // so a plan submission is saved as an unlaunched draft and never charges Orbs.
  state.member.businessDraftPlan = plan;
  businessDraft = plan;
  businessDraftMemberId = state.member.id;
  renderLocalState(`Saved ${plan.name} as an unlaunched draft in this browser. No business was created and no Orbs moved.`);
  setMessage('business-message', `${plan.name} is saved as a draft plan. Launching a business is not available until the owner-approved review workflow exists, so no setup or permit costs were charged.`, 'success');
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

const LOCAL_PROFILE_LIMIT = 12;
const FIXTURE_PROFILE_LABELS = {
  'test-student': 'Student view',
  'test-admin': 'Admin view',
  'sample-jordan': 'Sample Jordan (practice)',
  'sample-riley': 'Sample Riley (practice)',
  'sample-casey': 'Sample Casey (practice)'
};

let lastRenderedMemberId = null;

function renderProfileOptions() {
  const select = $('demo-persona-select');
  if (!select) return;
  const ordered = [
    ...state.demo.members.filter((member) => member.id === 'test-student'),
    ...state.demo.members.filter((member) => ['sample-jordan', 'sample-riley', 'sample-casey'].includes(member.id)),
    ...state.demo.members.filter((member) => member.id.startsWith('practice-')),
    ...state.demo.members.filter((member) => member.id === 'test-admin')
  ];
  select.replaceChildren(...ordered.map((member) => createOption(FIXTURE_PROFILE_LABELS[member.id] ?? `${member.display_name} (local)`, member.id)));
  select.value = state.member.id;
  // A programmatic switch fires no change event, so surfaces that follow the
  // select (the onboarding card) would keep the previous member. Announce
  // actual switches exactly once per change.
  if (state.member.id !== lastRenderedMemberId) {
    lastRenderedMemberId = state.member.id;
    window.dispatchEvent(new window.CustomEvent('mh-orbs:member-changed', { detail: { memberId: state.member.id } }));
  }
}

function createLocalProfile() {
  const createdCount = state.demo.members.filter((member) => member.id.startsWith('practice-')).length;
  if (createdCount >= LOCAL_PROFILE_LIMIT) {
    renderLocalState('This browser has reached its local profile limit. Reset the simulation data or use an existing profile.');
    return;
  }
  const id = createId('practice');
  const now = new Date().toISOString();
  // One stable fictional life per profile, derived deterministically from its ID.
  const lifeBackground = createLifeBackground(id);
  state.demo.members.push({
    id,
    display_name: 'New local profile',
    role: 'member',
    wallet_cents: lifeBackground.startingWalletCents,
    savings_cents: lifeBackground.startingSavingsCents,
    created_at: now,
    goals: [],
    positions: [],
    trades: [],
    realized_investment_pl_cents: 0,
    proposals: [],
    business: null,
    economy: freshEconomyProfile(),
    lifeEvents: emptyLifeEventState(),
    lifeBackground,
    marketplace: emptyMarketplaceState(),
    banking: emptyLoanState(),
    activity: [{ id: `opening-${id}`, kind: 'opening', memo: 'Fictional starting balance', amount_cents: lifeBackground.startingWalletCents, created_at: now }]
  });
  state.demo.active_member_id = id;
  state.adminActivePanel = 'members';
  renderLocalState('Created a new local learning profile in this browser. Finish its setup to choose a nickname, goals, and interests. Nothing is shared with the club.');
  showPortalPage('overview');
}

function setDemoPersona(memberId) {
  if (typeof memberId !== 'string' || !state.demo.members.some((member) => member.id === memberId)) return;
  state.demo.active_member_id = memberId;
  state.adminActivePanel = 'members';
  renderLocalState('Switched the local learning profile. This view does not sign you in or grant real permissions.');
  showPortalPage('overview');
}

function renderMarketplace() {
  const form = $('marketplace-buy-form');
  if (!form) return;
  const listingSelect = $('marketplace-listing');
  const quantitySelect = $('marketplace-quantity');
  const previousListing = listingSelect.value;
  const options = MARKET_LISTINGS.map((listing) => {
    const remaining = remainingMarketStock(state.demo.practiceMarket, listing);
    return createOption(
      remaining > 0
        ? `${listing.name} · ${listing.sellerName} · ${formatOrbs(listing.unitPriceCents)} · ${remaining} left`
        : `${listing.name} · ${listing.sellerName} · sold out`,
      listing.id
    );
  });
  listingSelect.replaceChildren(...options);
  const selected = MARKET_LISTINGS.some((listing) => listing.id === previousListing) ? previousListing : MARKET_LISTINGS[0].id;
  listingSelect.value = selected;
  updateMarketplaceQuantityOptions(quantitySelect, selected, Number(quantitySelect.value) || 1);
  renderMarketplacePurchases();
  renderMarketplaceLedger();
  renderMarketplaceDrafts();
}

function updateMarketplaceQuantityOptions(quantitySelect, listingId, preferred = 1) {
  const listing = getTradableListing(listingId);
  const remaining = listing ? remainingMarketStock(state.demo.practiceMarket, listing) : 0;
  const quantities = remaining > 0
    ? Array.from({ length: remaining }, (_, index) => index + 1)
    : [0];
  quantitySelect.replaceChildren(...quantitiesToOptions(quantities));
  quantitySelect.value = quantities.includes(preferred) ? String(preferred) : String(quantities[0]);
  const quote = $('marketplace-quote');
  if (!listing || remaining <= 0) {
    quote.textContent = remaining <= 0
      ? 'This listing is sold out in this browser’s practice market. Fixture stock is shared by every local profile here.'
      : 'Choose a listing to see the fictional price.';
    return;
  }
  quote.textContent = `${listing.name} · ${listing.sellerName}: ${formatOrbs(listing.unitPriceCents)} each — ${listing.tradeoff} ${MARKETPLACE_NOTE}`;
}

function quantitiesToOptions(quantities) {
  return quantities.map((quantity) => createOption(String(quantity), String(quantity)));
}

function renderMarketplacePurchases() {
  const list = $('marketplace-purchases');
  if (!list) return;
  const purchases = state.member.marketplace.purchases;
  if (!purchases.length) {
    list.replaceChildren(createEmptyState(
      'No purchases yet',
      'Buy a fictional listing above to practise spending from this profile’s local wallet.'
    ));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const purchase of [...purchases].reverse()) {
    const listing = MARKET_LISTINGS.find(({ id }) => id === purchase.listingId);
    fragment.append(createReceiptCard({
      title: listing?.name ?? 'Fictional marketplace purchase',
      lines: [
        { label: 'Seller', value: listing?.sellerName ?? 'Fictional classmate' },
        { label: 'Quantity', value: String(purchase.quantity) },
        { label: 'Price each', value: formatOrbs(listing?.unitPriceCents ?? 0) },
        { label: 'Total paid', value: formatSignedOrbs(-purchase.totalCents) },
        { label: 'Game month', value: purchase.purchasedAtMonthId ? formatGameMonth(purchase.purchasedAtMonthId) : 'Not recorded' }
      ],
      reason: 'This fictional purchase is local; no money, delivery, or contact was involved.'
    }));
  }
  list.replaceChildren(fragment);
}

function renderMarketplaceDrafts() {
  const list = $('marketplace-draft-list');
  if (!list) return;
  const drafts = state.member.marketplace.listings;
  if (!drafts.length) {
    list.replaceChildren(createEmptyState(
      'No draft listings yet',
      'Save a draft above to plan a listing. Drafts stay private to this browser and cannot trade yet.'
    ));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const draft of drafts) {
    const row = document.createElement('div');
    row.className = 'business-history-row';
    const info = document.createElement('div');
    info.className = 'business-history-info';
    info.textContent = `Draft: ${draft.name} (${draft.kind}) · ${formatOrbs(draft.unitPriceCents)}${draft.stock !== null ? ` · stock ${draft.stock}` : ''}`;
    const badge = document.createElement('span');
    badge.className = 'pill economy-policy-label';
    badge.textContent = 'Not tradable yet';
    row.append(info, badge);
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}

function renderMarketplaceLedger() {
  const list = $('marketplace-ledger');
  if (!list) return;
  const rows = [];
  for (const listing of MARKET_LISTINGS) {
    const sale = state.demo.practiceMarket.sales[listing.id];
    if (!sale) continue;
    const row = document.createElement('div');
    row.className = 'business-history-row';
    const info = document.createElement('div');
    info.className = 'business-history-info';
    info.textContent = `${listing.sellerName} · ${listing.name}: ${sale.quantitySold} sold`;
    const amount = document.createElement('strong');
    amount.textContent = `${formatOrbs(sale.proceedsCents)} credited (fictional)`;
    row.append(info, amount);
    rows.push(row);
  }
  if (!rows.length) {
    list.replaceChildren(createEmptyState(
      'No practice sales yet',
      'Sales of practice-market listings appear here. Nothing is shared or sent anywhere.'
    ));
    return;
  }
  list.replaceChildren(...rows);
}

function onMarketplaceBuy(event) {
  event.preventDefault();
  const listingId = $('marketplace-listing').value;
  const quantity = Number($('marketplace-quantity').value);
  const listing = getTradableListing(listingId);
  if (listing && remainingMarketStock(state.demo.practiceMarket, listing) <= 0) {
    renderTransactionStatus('marketplace-message', 'declined', 'This practice listing is sold out; nothing changed.');
    return;
  }
  const result = applyPracticeMarketPurchase({
    ledger: state.demo.practiceMarket,
    buyerState: state.member.marketplace,
    buyerWalletCents: state.member.wallet_cents,
    buyerId: state.member.id,
    listingId,
    quantity,
    monthId: normalizeEconomyProfile(state.member.economy).currentMonthId
  });
  if (!result.ok) {
    const conciseReasons = {
      'insufficient-funds': 'The local wallet cannot cover this purchase; nothing changed.',
      'out-of-stock': 'This practice listing is sold out; nothing changed.',
      'invalid-quantity': 'Choose a quantity of at least one; nothing changed.',
      'not-tradable': 'Draft listings cannot be purchased; nothing changed.',
      'unknown-listing': 'This listing is not available; nothing changed.'
    };
    renderTransactionStatus('marketplace-message', 'declined', conciseReasons[result.error] ?? 'The purchase could not be completed; nothing changed.');
    return;
  }
  state.member.wallet_cents -= result.totalCents;
  state.member.marketplace = result.buyerState;
  state.demo.practiceMarket = result.ledger;
  addActivity(state.member, 'marketplace-purchase', `Bought ${result.listing.name} from ${result.listing.sellerName} (fictional)`, -result.totalCents);
  renderLocalState();
  renderTransactionStatus('marketplace-message', 'completed', 'This fictional purchase is local; no money, delivery, or contact was involved.');
}

function onMarketplaceDraftSubmit(event) {
  event.preventDefault();
  const kind = $('marketplace-draft-kind').value;
  let unitPriceCents;
  try { unitPriceCents = parseCents($('marketplace-draft-price').value); }
  catch (error) { setMessage('marketplace-draft-message', error.message, 'error'); return; }
  const stockValue = Number($('marketplace-draft-stock').value);
  const draft = validateListingDraft({
    id: createId('draft').slice('draft-'.length),
    sellerId: state.member.id,
    name: $('marketplace-draft-name').value,
    kind,
    unitPriceCents,
    stock: kind === 'product' ? stockValue : null
  });
  if (!draft.ok) {
    const messages = {
      'invalid-name': 'Enter a listing name of 2–60 characters.',
      'invalid-kind': 'Choose product or service.',
      'invalid-price': 'Enter a fictional price greater than zero.',
      'invalid-stock': 'Products need a whole-number stock between 0 and 999.'
    };
    setMessage('marketplace-draft-message', messages[draft.error] ?? 'The draft could not be saved.', 'error');
    return;
  }
  if (state.member.marketplace.listings.length >= 12) {
    setMessage('marketplace-draft-message', 'This profile has reached its draft-listing limit.', 'error');
    return;
  }
  state.member.marketplace = {
    ...state.member.marketplace,
    listings: [...state.member.marketplace.listings, draft.listing]
  };
  $('marketplace-draft-form').reset();
  renderLocalState();
  renderMarketplaceDrafts();
  setMessage('marketplace-draft-message', 'Draft saved in this browser only. It cannot trade until the launch-review workflow exists.', 'success');
}

function renderBanking() {
  const form = $('banking-panel');
  if (!form) return;
  clearTransactionStatus('banking-status');
  setMessage('banking-message', '');
  const body = $('banking-body');
  const banking = state.member.banking;
  body.replaceChildren();

  if (banking.loan) {
    const loan = banking.loan;
    form.dataset.bankingMode = 'pay';
    const summary = document.createElement('p');
    summary.textContent = `Active fictional loan: ${formatOrbs(loan.remainingCents)} left of ${formatOrbs(loan.totalCostCents)} total. Each payment leaves this profile’s wallet.`;
    const field = document.createElement('div');
    field.className = 'field';
    const label = document.createElement('label');
    label.setAttribute('for', 'banking-payment-amount');
    label.textContent = 'Payment amount (fictional Orbs)';
    const input = document.createElement('input');
    input.className = 'control';
    input.id = 'banking-payment-amount';
    input.type = 'number';
    input.min = '0.01';
    input.step = '0.01';
    input.inputMode = 'decimal';
    input.value = `${Math.floor(loan.paymentCents / 100)}.${String(loan.paymentCents % 100).padStart(2, '0')}`;
    field.append(label, input);
    const button = document.createElement('button');
    button.className = 'btn btn-primary full';
    button.type = 'submit';
    button.textContent = 'Make payment';
    body.append(summary, field, button);
    return;
  }

  if (banking.requests.length) {
    form.dataset.bankingMode = 'pending';
    renderTransactionStatus('banking-status', 'pending', 'The fictional request awaits review; no Orbs were granted.');
    const pending = document.createElement('p');
    pending.textContent = 'Your loan request is pending review. No Orbs were granted, and none will be until a review is decided.';
    const decision = document.createElement('p');
    decision.className = 'economy-policy-note';
    decision.textContent = LOAN_APPROVAL_DECISION_NOTE;
    body.append(pending, decision);
    return;
  }

  form.dataset.bankingMode = 'request';
  const field = document.createElement('div');
  field.className = 'field';
  const label = document.createElement('label');
  label.setAttribute('for', 'banking-offer');
  label.textContent = 'Fictional loan offers';
  const select = document.createElement('select');
  select.className = 'control';
  select.id = 'banking-offer';
  select.replaceChildren(...LOAN_OFFERS.map((offer) => createOption(`${offer.label} · ${formatOrbs(offer.principalCents)}`, offer.id)));
  field.append(label, select);
  const terms = document.createElement('p');
  terms.className = 'muted small';
  terms.id = 'banking-terms';
  const button = document.createElement('button');
  button.className = 'btn btn-primary full';
  button.type = 'submit';
  button.textContent = 'Request loan (stays pending)';
  body.append(field, terms, button);
  updateBankingTerms(select.value, terms);
  select.addEventListener('change', () => updateBankingTerms(select.value, terms));
}

function updateBankingTerms(offerId, terms) {
  if (!terms) return;
  const quote = quoteLoan(LOAN_OFFERS.find((offer) => offer.id === offerId));
  if (!quote) return;
  terms.textContent = `You would borrow ${formatOrbs(quote.principalCents)} at a fictional ${((quote.rateBps / 100).toFixed(2))}% practice rate and repay ${formatOrbs(quote.totalCostCents)} total: ${quote.months} payments of about ${formatOrbs(quote.paymentCents)}. Payments leave this profile’s wallet each month until the loan is repaid. ${BANKING_NOTE}`;
}

function onBankingSubmit(event) {
  event.preventDefault();
  const form = $('banking-panel');
  if (form.dataset.bankingMode === 'request') {
    const result = requestLoan(
      state.member.banking,
      form.querySelector('#banking-offer')?.value,
      normalizeEconomyProfile(state.member.economy).currentMonthId
    );
    if (!result.ok) {
      renderTransactionStatus('banking-status', 'declined', 'A request or loan already exists for this profile; nothing changed.');
      return;
    }
    state.member.banking = result.state;
    renderLocalState();
    renderTransactionStatus('banking-status', 'pending', 'The fictional request awaits review; no Orbs were granted.');
    return;
  }

  if (form.dataset.bankingMode !== 'pay') return;
  let amount;
  try { amount = parseCents(form.querySelector('#banking-payment-amount').value); }
  catch (error) { renderTransactionStatus('banking-status', 'declined', `${error.message} Nothing changed.`); return; }
  const result = makeLoanPayment(state.member.banking, amount, state.member.wallet_cents);
  if (!result.ok) {
    const reasons = {
      'insufficient-funds': 'The local wallet cannot cover that payment; nothing changed.',
      overpayment: 'That payment exceeds the remaining balance; nothing changed.',
      'invalid-amount': 'Enter a payment greater than zero; nothing changed.'
    };
    renderTransactionStatus('banking-status', 'declined', reasons[result.error] ?? 'The payment could not be completed; nothing changed.');
    return;
  }
  state.member.wallet_cents -= amount;
  state.member.banking = result.state;
  addActivity(state.member, 'loan-payment', result.cleared ? 'Repaid the fictional practice loan in full' : 'Made a fictional loan payment', -amount);
  renderLocalState();
  renderTransactionStatus('banking-status', 'completed', result.cleared
    ? 'The fictional loan is paid in this browser; no real money was sent.'
    : 'Payment recorded in this browser; no real money was sent.');
}

function renderLifeEvents() {
  const form = $('life-event-form');
  if (!form) return;
  const eventState = state.member.lifeEvents;
  // One fictional event per profile per simulated month; the month control
  // stays manual, so events appear only when the month changes.
  const monthIsFresh = eventState.lastResolvedMonthId !== state.member.economy.currentMonthId;
  const next = monthIsFresh
    ? getNextLifeEvent(state.member.id, state.member.economy.currentMonthId, eventState.resolved, nycContextIdFor(state.member))
    : null;
  const title = $('life-event-title');
  const description = $('life-event-description');
  const choices = $('life-event-choices');
  const submit = $('life-event-submit');
  if (!next) {
    form.dataset.lifeEventId = '';
    title.textContent = 'No new fictional life event right now';
    description.textContent = 'Advance the fictional month to meet the next event. Events belong to this profile only and stay in this browser.';
    choices.replaceChildren();
    submit.hidden = true;
    updateLifeEventPreview();
    return;
  }
  form.dataset.lifeEventId = next.id;
  title.textContent = next.title;
  description.textContent = next.description;
  choices.replaceChildren(...next.choices.map((choice, index) => {
    const row = document.createElement('label');
    row.className = 'onboarding-option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'life-event-choice';
    input.value = choice.id;
    if (index === 0) input.checked = true;
    const text = document.createElement('span');
    const deltaLabel = choice.walletDeltaCents === 0 ? 'no wallet change' : formatSignedOrbs(choice.walletDeltaCents);
    text.textContent = `${choice.label} — ${choice.tradeoff} (${deltaLabel})`;
    row.append(input, text);
    return row;
  }));
  submit.hidden = false;
  updateLifeEventPreview();
}

// Pre-submit projection of the checked choice: the signed Orb change and the
// wallet the member would hold afterwards. A negative result stays visible as
// a fictional shortfall under the model's rules; nothing is clamped, hidden,
// or reframed as a loan.
function updateLifeEventPreview() {
  const form = $('life-event-form');
  const preview = $('life-event-preview');
  if (!form || !preview) return;
  const event = form.dataset.lifeEventId ? getLifeEventById(form.dataset.lifeEventId) : null;
  const checked = form.querySelector('input[name="life-event-choice"]:checked');
  const choice = event?.choices.find(({ id }) => id === checked?.value);
  if (!event || !choice) {
    preview.hidden = true;
    preview.textContent = '';
    return;
  }
  const { walletDeltaCents } = choice;
  const deltaLabel = walletDeltaCents === 0 ? 'no change' : formatSignedOrbs(walletDeltaCents);
  const resulting = state.member.wallet_cents + walletDeltaCents;
  preview.hidden = false;
  preview.textContent = resulting < 0
    ? `Preview: ${deltaLabel} → wallet ${formatOrbs(resulting)}. The simulation keeps a negative wallet visible as a fictional shortfall — not a loan; nothing is clamped or forgiven.`
    : `Preview: ${deltaLabel} → wallet ${formatOrbs(resulting)} after this fictional event.`;
}

function onLifeEventSubmit(event) {
  event.preventDefault();
  const form = $('life-event-form');
  const eventId = form?.dataset.lifeEventId;
  const choice = form?.querySelector('input[name="life-event-choice"]:checked');
  if (!eventId || !choice) {
    setMessage('life-event-message', 'There is no pending fictional event to respond to right now.', 'error');
    return;
  }
  if (!choice.value) {
    setMessage('life-event-message', 'Choose how to respond to this fictional event first.', 'error');
    return;
  }

  const result = resolveLifeEventChoice(state.member.lifeEvents.resolved, eventId, choice.value);
  if (!result.ok) {
    setMessage('life-event-message', 'This event was already resolved or is unavailable; nothing was changed.', 'error');
    return;
  }

  state.member.wallet_cents += result.walletDeltaCents;
  state.member.lifeEvents.resolved = result.resolvedIds;
  state.member.lifeEvents.lastResolvedMonthId = state.member.economy.currentMonthId;
  addActivity(state.member, 'life-event', result.memo, result.walletDeltaCents);
  renderLocalState();
  setMessage('life-event-message', `Fictional outcome: your wallet changed by ${formatSignedOrbs(result.walletDeltaCents)}. Events belong to this profile and stay in this browser.`, 'success');
}

// Every store a confirmed reset clears, in order, with the wording the status
// message uses to report what storage actually allowed.
const RESET_STORES = [
  { key: STORAGE_KEY, label: 'the saved simulation data' },
  { key: PUBLIC_ROSTER_STORAGE_KEY, label: 'the local roster entries' },
  { key: ONBOARDING_STORAGE_KEY, label: 'the saved profile setup' },
  { key: ONBOARDING_LAST_PROFILE_KEY, label: 'the last-profile pointer' }
];

function joinAnd(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function resetLocalDemo(options = {}) {
  if (!options?.skipConfirm && !window.confirm('Reset this browser’s simulation data to its initial state? This clears: wallet and savings balances, savings goals, transfers, trades, business and payroll history, roster entries, locally created profiles and their setup, and the simulated month. Saved scenario plans for each profile and Look Studio appearance settings are kept. Nothing was ever shared with the club.')) return;
  const cleared = [];
  const refused = [];
  // Attempt every removal even after one fails, so each store's real fate is
  // known and reported instead of assumed.
  for (const { key, label } of RESET_STORES) {
    try {
      window.localStorage.removeItem(key);
      cleared.push(label);
    } catch {
      refused.push(label);
    }
  }
  const demoCleared = !refused.includes('the saved simulation data');
  if (!refused.length) {
    state.storageAvailable = true;
    state.savedDataUnreadable = false;
    state.demo = freshDemoState();
    state.adminActivePanel = 'members';
    state.publicRoster = createEmptyPublicRoster();
    state.publicRosterStatus = 'empty';
    const message = 'This browser’s simulation data and local roster entries have been reset. Saved scenario plans for each profile and Look Studio settings were kept.';
    renderLocalState(message);
    showPortalPage('overview');
    window.dispatchEvent(new window.CustomEvent('mh-orbs:local-data-reset', { detail: { ok: true, message } }));
    return;
  }
  // Partial or fully refused reset: never let the normal save path write
  // fresh defaults over records that survived, and keep in-memory state that
  // matches what storage really holds. Protected mode tracks the simulation
  // key itself: when it cleared, no unreadable saved data can remain, so the
  // fresh defaults save normally; when it was refused, protect what survived.
  state.savedDataUnreadable = !demoCleared;
  if (demoCleared) state.storageAvailable = true;
  state.demo = freshDemoState();
  state.adminActivePanel = 'members';
  if (cleared.includes('the local roster entries')) {
    state.publicRoster = createEmptyPublicRoster();
    state.publicRosterStatus = 'empty';
  }
  const message = cleared.length
    ? `The reset is incomplete: browser storage cleared ${joinAnd(cleared)} but not ${joinAnd(refused)}. ${demoCleared
      ? 'The surviving stores were left unchanged and not overwritten; the simulation now runs on fresh fictional defaults.'
      : 'Nothing was overwritten: this visit runs on the fictional defaults without saving, and the saved simulation data stays until a reset succeeds.'}`
    : 'Browser storage would not clear any of the saved stores, so the reset stopped: nothing was cleared and nothing was overwritten. This visit runs on the fictional defaults without saving.';
  renderLocalState(message);
  showPortalPage('overview');
  window.dispatchEvent(new window.CustomEvent('mh-orbs:local-data-reset', { detail: { ok: false, message } }));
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
  // Re-apply the saved Look Studio appearance on every visit, so onboarding
  // and Look Studio choices survive reloads on any page. "System" mode
  // resolves through the OS scheme instead of always falling back to dark,
  // the browser theme-color chrome follows the resolved mode, and OS scheme
  // changes re-apply the same saved appearance outside Look Studio too.
  const applySavedAppearance = () => {
    const settings = applyPreferences(document.documentElement, loadPreferences(), pageFromUrl(window.location.href));
    if (settings) {
      applyResolvedMode(
        document.documentElement,
        settings.mode === 'system' ? resolveSystemMode(document) : settings.mode
      );
    }
  };
  applySavedAppearance();
  watchSystemMode(document, applySavedAppearance);
  renderAll();
  mountPageRouter({ root: $('portal-view'), onPageChange: showPortalPage });
  showPortalPage(pageFromUrl(window.location.href));

  $('demo-persona-select').addEventListener('change', (event) => setDemoPersona(event.currentTarget.value));
  $('new-profile-button').addEventListener('click', createLocalProfile);
  window.addEventListener('mh-orbs:local-profile-alias', (event) => {
    // Onboarding records are keyed practice-<memberId>, but the alias belongs to
    // the selected simulation member (including seeded fixtures); apply it there.
    const memberId = event.detail?.memberId;
    const alias = typeof event.detail?.alias === 'string' ? event.detail.alias.trim().slice(0, 24) : '';
    if (!alias || typeof memberId !== 'string') return;
    const member = state.demo.members.find((candidate) => candidate.id === memberId);
    if (!member) return;
    member.display_name = alias;
    saveDemoState();
    renderProfileOptions();
  });
  $('reset-demo-button').addEventListener('click', resetLocalDemo);
  // The gated onboarding surface cannot reach the shell buttons, so it asks
  // the controller to run the same local-only profile and reset operations.
  window.addEventListener('mh-orbs:request-new-profile', () => createLocalProfile());
  window.addEventListener('mh-orbs:request-reset', () => resetLocalDemo({ skipConfirm: true }));
  $('transfer-form').addEventListener('submit', onTransfer);
  $('move-form').addEventListener('submit', onMove);
  $('overview-page')?.addEventListener('click', onAmountKeypadClick);
  $('mh-ledger-tabs')?.addEventListener('click', onBusinessLedgerClick);
  $('mh-ledger-tabs')?.addEventListener('keydown', onBusinessLedgerKeydown);
  $('life-event-form').addEventListener('submit', onLifeEventSubmit);
  $('life-event-form').addEventListener('change', updateLifeEventPreview);
  $('budget-stress-income')?.addEventListener('input', renderLearningGoals);
  $('budget-stress-bills')?.addEventListener('input', renderLearningGoals);
  $('marketplace-buy-form').addEventListener('submit', onMarketplaceBuy);
  $('marketplace-listing').addEventListener('change', () => {
    updateMarketplaceQuantityOptions($('marketplace-quantity'), $('marketplace-listing').value, 1);
  });
  $('marketplace-quantity').addEventListener('change', () => {
    updateMarketplaceQuantityOptions($('marketplace-quantity'), $('marketplace-listing').value, Number($('marketplace-quantity').value) || 1);
  });
  $('marketplace-draft-form').addEventListener('submit', onMarketplaceDraftSubmit);
  $('banking-panel').addEventListener('submit', onBankingSubmit);
  $('insight-copy').addEventListener('click', async () => {
    const summary = $('insight-copy')?.dataset.insightSummary;
    if (!summary) return;
    setMessage('insight-copy-status', '');
    try {
      await window.navigator.clipboard.writeText(summary);
      setMessage('insight-copy-status', 'Aggregate summary copied. It contains no names, identities, or rankings.', 'success');
    } catch {
      setMessage('insight-copy-status', 'Clipboard is unavailable here; select the figures above to share them manually.', 'error');
    }
  });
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
  $('goal-contribution-form').addEventListener('submit', onGoalContribution);
  $('goal-contribution-close').addEventListener('click', () => $('goal-contribution-sheet').close());
  $('goal-contribution-sheet').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  $('activity-list').addEventListener('click', onActivityRowToggle);
  $('savings-planner-goal').addEventListener('change', updateSavingsPlanner);
  $('savings-planner-contribution').addEventListener('input', updateSavingsPlanner);
  $('savings-goal-list').addEventListener('click', (event) => {
    const emptyAction = event.target.closest('[data-goal-empty-action]');
    if (emptyAction) {
      if ($('savings-goal-form').hidden) $('savings-goal-form-toggle').click();
      window.requestAnimationFrame(() => $('savings-goal-name').focus());
      return;
    }
    const button = event.target.closest('button[data-goal-action]');
    if (!button) return;
    const goal = state.member.goals.find((item) => item.id === button.dataset.goalId);
    if (!goal) return;
    if (button.dataset.goalAction === 'contribute') { openGoalContributionSheet(goal); return; }
    if (button.dataset.goalAction === 'edit') { editGoal(goal); return; }
    if (button.dataset.goalAction !== 'delete') return;
    if (!window.confirm(`Delete “${goal.goal_name}” from this browser’s simulation data? Its earmark will be released, but the local savings balance will not change.`)) return;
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
  $('public-roster-form').addEventListener('submit', onPublicRosterSubmit);
  $('public-roster-list').addEventListener('click', onPublicRosterRemove);
  $('nav-backdrop').addEventListener('click', () => setMobileNav(false, { restoreFocus: true }));
  $('nav-toggle').addEventListener('click', () => {
    if ($('portal-nav').dataset.open === 'true') {
      setMobileNav(false, { restoreFocus: true });
      return;
    }
    mobileNavOpener = $('nav-toggle');
    setMobileNav(true);
  });
  const navNav = $('portal-nav');
  navNav.querySelector('[data-nav-close]')?.addEventListener('click', () => setMobileNav(false, { restoreFocus: true }));
  let swipeTouchId = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeStartAt = 0;
  let swipeTracking = false;
  let swipeLastX = 0;
  let swipeLastAt = 0;
  const endSwipe = (commit) => {
    navNav.style.transition = '';
    const backdrop = $('nav-backdrop');
    if (backdrop) backdrop.style.opacity = '';
    if (commit) setMobileNav(false, { restoreFocus: true });
    else { navNav.style.transform = ''; navNav.style.opacity = ''; }
    swipeTouchId = null; swipeTracking = false;
  };
  navNav.addEventListener('touchstart', (event) => {
    if (navNav.dataset.open !== 'true' || event.touches.length !== 1 || swipeTouchId !== null) return;
    swipeTouchId = event.changedTouches[0].identifier;
    swipeStartX = event.changedTouches[0].clientX;
    swipeStartY = event.changedTouches[0].clientY;
    swipeStartAt = Date.now(); swipeTracking = false;
    swipeLastX = swipeStartX; swipeLastAt = swipeStartAt;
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
      const width = navNav.offsetWidth || 320;
      // Rubber-band past either end instead of stopping hard at the edge.
      let offset = dx;
      if (offset > 0) offset *= 0.35;
      else if (offset < -width) offset = -width + (offset + width) * 0.35;
      navNav.style.transition = 'none';
      navNav.style.transform = `translateX(${offset}px)`;
      navNav.style.opacity = String(Math.max(0.3, 1 + Math.min(0, offset) / 420));
      const backdrop = $('nav-backdrop');
      if (backdrop) {
        backdrop.hidden = false;
        backdrop.style.transition = 'none';
        backdrop.style.opacity = String(Math.max(0, Math.min(1, 1 + offset / width)));
      }
      swipeLastX = touch.clientX;
      swipeLastAt = Date.now();
    }
  }, { passive: false });
  const onSwipeEnd = (event) => {
    if (swipeTouchId === null) return;
    const touch = [...event.changedTouches].find((item) => item.identifier === swipeTouchId);
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    const elapsed = Date.now() - swipeStartAt;
    const velocity = swipeLastAt > swipeStartAt
      ? (touch.clientX - swipeLastX) / Math.max(1, Date.now() - swipeLastAt)
      : 0;
    // Commit past the distance threshold, on a quick flick, or when the finger
    // is still carrying closing momentum at release.
    endSwipe(swipeTracking && (dx < -56 || (dx < -24 && elapsed < 220) || (dx < 0 && velocity < -0.45)));
  };
  navNav.addEventListener('touchend', onSwipeEnd);
  navNav.addEventListener('touchcancel', () => endSwipe(false));

  // Inboard swipe opens the menu; the drawer's own left-swipe closes it.
  // The opening region starts at a safe inner margin that keeps clear of the
  // browser/system back-gesture edge and reaches about 45% of the viewport
  // width (owner decision 2026-12-09), so the gesture stays comfortable while
  // vertical scrolling and horizontal page interactions are left untouched.
  const openEdgeMinPx = 24;
  const openEdgeMaxPx = () => Math.round(window.innerWidth * 0.45);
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
    if (touch.clientX < openEdgeMinPx || touch.clientX > openEdgeMaxPx()) return;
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
    const focusable = [...nav.querySelectorAll(
      'button[data-nav-close]:not([hidden]):not(:disabled), button[data-portal-target]:not([hidden]):not(:disabled)'
    )];
    const first = focusable[0]; const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  window.addEventListener('resize', () => { if (!window.matchMedia?.('(max-width: 760px)')?.matches) setMobileNav(false); });
  $('refresh-button').addEventListener('click', () => {
    renderAll();
    $('portal-status').textContent = 'Display refreshed from this browser’s saved simulation state; no server was contacted.';
  });
  $('copy-id').addEventListener('click', async () => {
    setMessage('copy-id-status', '');
    try {
      await window.navigator.clipboard.writeText(state.member.id);
      $('copy-id').textContent = 'Copied';
      setMessage('copy-id-status', 'Simulation key copied to clipboard.', 'success');
      setTimeout(() => { $('copy-id').textContent = 'Copy simulation key'; }, 1300);
    } catch {
      setMessage('copy-id-status', 'Clipboard is unavailable here; select and copy the internal simulation key manually.', 'error');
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
}

initialize();
