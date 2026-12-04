export const ONBOARDING_STORAGE_KEY = 'mh-orbs-onboarding-profiles:v1';
export const ONBOARDING_LAST_PROFILE_KEY = 'mh-orbs-onboarding-last-profile:v1';
export const ONBOARDING_SCHEMA_VERSION = 1;

// The three club-approved finance goals, using the same IDs as the progress
// model in src/sim/learning-goals.js so onboarding choices and tracked goals
// cannot drift apart.
export const GOALS = Object.freeze([
  { id: 'positive-cash-flow', label: 'Keep monthly cash flow positive after the scenario’s bills' },
  { id: 'one-month-reserve', label: 'Build a reserve equal to one month of those bills' },
  { id: 'stress-test', label: 'Run the income-drop/cost-increase stress test to see how the shortfall changes' }
]);
// Broader optional learning interests; never substitutes for the three goals.
export const LEARNING_INTERESTS = Object.freeze([
  { id: 'investing', label: 'Understanding investing' },
  { id: 'business', label: 'Trying a business idea' },
  { id: 'career', label: 'Exploring work and income' },
  { id: 'explore', label: "I'm still figuring it out" }
]);
export const BOROUGHS = Object.freeze([
  { id: 'manhattan', label: 'Manhattan' },
  { id: 'brooklyn', label: 'Brooklyn' },
  { id: 'queens', label: 'Queens' },
  { id: 'bronx', label: 'The Bronx' },
  { id: 'staten-island', label: 'Staten Island' },
  { id: 'anywhere', label: 'Open to anywhere' }
]);
export const NEIGHBORHOODS = Object.freeze([
  { id: 'harlem', label: 'Harlem', borough: 'manhattan' },
  { id: 'lower-east-side', label: 'Lower East Side', borough: 'manhattan' },
  { id: 'washington-heights', label: 'Washington Heights', borough: 'manhattan' },
  { id: 'bushwick', label: 'Bushwick', borough: 'brooklyn' },
  { id: 'crown-heights', label: 'Crown Heights', borough: 'brooklyn' },
  { id: 'flatbush', label: 'Flatbush', borough: 'brooklyn' },
  { id: 'astoria', label: 'Astoria', borough: 'queens' },
  { id: 'jackson-heights', label: 'Jackson Heights', borough: 'queens' },
  { id: 'mott-haven', label: 'Mott Haven', borough: 'bronx' },
  { id: 'fordham', label: 'Fordham', borough: 'bronx' },
  { id: 'st-george', label: 'St. George', borough: 'staten-island' }
]);
export const CAREERS = Object.freeze([
  { id: 'finance', label: 'Finance and banking' },
  { id: 'tech', label: 'Technology and data' },
  { id: 'entrepreneurship', label: 'Building a business' },
  { id: 'creative', label: 'Creative work and media' },
  { id: 'public-service', label: 'Public service and community' },
  { id: 'exploring', label: "I'm still exploring" }
]);
export const ACCENTS = Object.freeze([
  { id: 'gold', label: 'Warm gold', color: '#e8c477' },
  { id: 'blue', label: 'River blue', color: '#8bb4cf' },
  { id: 'mint', label: 'Fresh mint', color: '#8ed0cb' },
  { id: 'violet', label: 'Soft violet', color: '#b9a8ec' }
]);

const GOAL_IDS = new Set(GOALS.map(({ id }) => id));
const INTEREST_IDS = new Set(LEARNING_INTERESTS.map(({ id }) => id));
const BOROUGH_IDS = new Set(BOROUGHS.map(({ id }) => id));
const NEIGHBORHOOD_BY_ID = new Map(NEIGHBORHOODS.map((item) => [item.id, item]));
const CAREER_IDS = new Set(CAREERS.map(({ id }) => id));
const ACCENT_IDS = new Set(ACCENTS.map(({ id }) => id));
const RESERVED_PROFILE_IDS = new Set([
  'test-student', 'test-admin', 'demo-student', 'demo-admin',
  'sample-jordan', 'sample-riley', 'sample-casey'
]);
const MAX_PROFILES = 12;

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function makeId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return `practice-${globalThis.crypto.randomUUID()}`;
  } catch { /* A local profile ID is not a credential. */ }
  return `practice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeId(value) {
  const id = String(value ?? '').trim().slice(0, 100);
  return /^[a-zA-Z0-9_-]+$/.test(id) && !RESERVED_PROFILE_IDS.has(id) && !id.startsWith('sample-') ? id : '';
}

function uniqueAllowed(values, allowed, limit = Infinity) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => String(value ?? '').trim()).filter((value) => allowed.has(value)))].slice(0, limit);
}

function normalizeBorough(value) {
  const raw = String(value ?? '').trim();
  if (BOROUGH_IDS.has(raw)) return raw;
  const label = raw.toLowerCase();
  if (label === 'the bronx') return 'bronx';
  if (label === 'staten island') return 'staten-island';
  const byLabel = BOROUGHS.find(({ label: name }) => name.toLowerCase() === label);
  return byLabel?.id ?? '';
}

function normalizeNeighborhood(value) {
  const raw = String(value ?? '').trim();
  if (NEIGHBORHOOD_BY_ID.has(raw)) return raw;
  return NEIGHBORHOODS.find(({ label }) => label.toLowerCase() === raw.toLowerCase())?.id ?? '';
}

function normalizeList(values, normalize, allowed, limit = Infinity) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(normalize).filter((value) => value && allowed.has(value)))].slice(0, limit);
}

function normalizePracticeProfile(value) {
  if (!isRecord(value)) return null;
  const id = normalizeId(value.id);
  if (!id || typeof value.alias !== 'string') return null;
  const alias = value.alias.trim().slice(0, 24).trim();
  let boroughs = normalizeList(value.boroughs, normalizeBorough, BOROUGH_IDS);
  if (boroughs.includes('anywhere')) boroughs = ['anywhere'];
  let neighborhoods = normalizeList(value.neighborhoods, normalizeNeighborhood, new Set(NEIGHBORHOOD_BY_ID.keys()));
  if (boroughs.includes('anywhere')) neighborhoods = [];
  else neighborhoods = neighborhoods.filter((id) => boroughs.includes(NEIGHBORHOOD_BY_ID.get(id).borough));
  const step = Math.min(5, Math.max(1, Math.trunc(Number(value.step) || 1)));
  const completed = Boolean(value.completed && alias);
  return {
    id,
    alias,
    goals: uniqueAllowed(value.goals, GOAL_IDS, 3),
    interests: uniqueAllowed(value.interests, INTEREST_IDS, 3),
    boroughs,
    neighborhoods,
    careers: uniqueAllowed(value.careers, CAREER_IDS, 2),
    mode: value.mode === 'light' ? 'light' : 'dark',
    accent: ACCENT_IDS.has(value.accent) ? value.accent : 'gold',
    step: completed ? 5 : step,
    completed,
    updatedAt: typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
      ? value.updatedAt.slice(0, 40) : new Date().toISOString()
  };
}

export function createPracticeProfile(input = {}) {
  const id = normalizeId(input.id) || makeId();
  return normalizePracticeProfile({
    id, alias: '', goals: [], boroughs: [], neighborhoods: [], careers: [],
    mode: 'dark', accent: 'gold', step: 1, completed: false, ...input
  });
}

// Onboarding appearance maps onto the existing Look Studio preferences: the
// chosen accent becomes the primary color and the mode applies device-wide,
// exactly like a Look Studio edit. Unrecognized values leave the look as-is.
export function lookPreferencesForOnboarding(preferences, { accent, mode } = {}) {
  const next = {
    ...(preferences ?? {}),
    global: { ...(preferences?.global ?? {}), colors: { ...(preferences?.global?.colors ?? {}) } }
  };
  const color = ACCENTS.find((item) => item.id === accent)?.color;
  if (color) next.global.colors.primary = color;
  if (mode === 'light' || mode === 'dark') next.global.mode = mode;
  return next;
}

export function normalizeOnboardingState(value) {
  const candidates = Array.isArray(value) ? value : (Array.isArray(value?.profiles) ? value.profiles : []);
  const profiles = [];
  const ids = new Set();
  for (const candidate of candidates) {
    const profile = normalizePracticeProfile(candidate);
    if (!profile || ids.has(profile.id)) continue;
    profiles.push(profile);
    ids.add(profile.id);
    if (profiles.length >= MAX_PROFILES) break;
  }
  const requestedLast = typeof value?.lastProfileId === 'string' ? value.lastProfileId : '';
  return {
    profiles,
    lastProfileId: ids.has(requestedLast) ? requestedLast : null
  };
}

function emptyState() {
  return { profiles: [], lastProfileId: null };
}

// The canonical active member lives in the saved simulation state. Onboarding
// follows it rather than a DOM select value, which can lag behind a
// programmatic profile switch and would save the setup under the wrong
// profile. Returns null whenever the simulation save is absent or unreadable.
const DEMO_STATE_STORAGE_KEY = 'mh-orbs-local-demo-v1';

export function activeMemberIdFromDemo(storage) {
  const backend = resolveStorage(storage);
  if (!backend || typeof backend.getItem !== 'function') return null;
  try {
    const parsed = JSON.parse(backend.getItem(DEMO_STATE_STORAGE_KEY) ?? 'null');
    const id = typeof parsed?.active_member_id === 'string' ? parsed.active_member_id : '';
    if (!id) return null;
    const members = Array.isArray(parsed?.members) ? parsed.members : [];
    return members.some((member) => member?.id === id) ? id : null;
  } catch {
    return null;
  }
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try { return globalThis.localStorage; }
  catch { return null; }
}

export function loadOnboardingState(storage) {
  const backend = resolveStorage(storage);
  if (!backend || typeof backend.getItem !== 'function') return { state: emptyState(), status: 'unavailable' };
  try {
    const raw = backend.getItem(ONBOARDING_STORAGE_KEY);
    if (raw === null || !String(raw).trim()) return { state: emptyState(), status: 'empty' };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) && (!isRecord(parsed) || (parsed.version !== ONBOARDING_SCHEMA_VERSION && parsed.schemaVersion !== ONBOARDING_SCHEMA_VERSION))) {
      return { state: emptyState(), status: 'invalid' };
    }
    const savedLast = backend.getItem(ONBOARDING_LAST_PROFILE_KEY);
    const state = normalizeOnboardingState(Array.isArray(parsed) ? { profiles: parsed, lastProfileId: savedLast } : { ...parsed, lastProfileId: savedLast });
    return { state, status: state.profiles.length ? 'loaded' : 'empty' };
  } catch {
    return { state: emptyState(), status: 'invalid' };
  }
}

export function saveOnboardingState(value, storage) {
  const state = normalizeOnboardingState(value);
  const backend = resolveStorage(storage);
  if (!backend || typeof backend.setItem !== 'function' || typeof backend.getItem !== 'function') {
    return { ok: false, state, error: 'storage-unavailable' };
  }
  try {
    backend.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({ version: ONBOARDING_SCHEMA_VERSION, profiles: state.profiles }));
    if (state.lastProfileId) backend.setItem(ONBOARDING_LAST_PROFILE_KEY, state.lastProfileId);
    else if (typeof backend.removeItem === 'function') backend.removeItem(ONBOARDING_LAST_PROFILE_KEY);
    const confirmed = loadOnboardingState(backend);
    const profilesMatch = JSON.stringify(confirmed.state.profiles) === JSON.stringify(state.profiles);
    const expectedStatus = state.profiles.length ? 'loaded' : 'empty';
    if (confirmed.status !== expectedStatus || !profilesMatch) {
      return { ok: false, state, error: 'storage-unconfirmed' };
    }
    return { ok: true, state };
  } catch {
    return { ok: false, state, error: 'storage-unavailable' };
  }
}
