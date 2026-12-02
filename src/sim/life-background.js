export const LIFE_BACKGROUND_SCHEMA_VERSION = 1;

export const LIFE_ORIGINS = Object.freeze([
  Object.freeze({ id: 'born-in-nyc', label: 'Born in NYC' }),
  Object.freeze({ id: 'moved-to-nyc', label: 'Moved to NYC' })
]);

export const FAMILY_CIRCUMSTANCES = Object.freeze([
  Object.freeze({ id: 'two-parent-household', label: 'Lives with two parents' }),
  Object.freeze({ id: 'single-parent-household', label: 'Lives with one parent' }),
  Object.freeze({ id: 'extended-family-household', label: 'Lives with grandparents and relatives' }),
  Object.freeze({ id: 'shared-apartment', label: 'Shares a small apartment with roommates' }),
  Object.freeze({ id: 'supports-family', label: 'Helps support family while studying' })
]);

// Starting resources differ across a wide, invented range; ranges are fictional
// Orbs, not real NYC prices or guaranteed outcomes.
export const STARTING_RESOURCES = Object.freeze([
  Object.freeze({ id: 'very-limited', label: 'Very limited savings', walletCents: [8000, 25000], savingsCents: [0, 3000] }),
  Object.freeze({ id: 'limited', label: 'Limited savings', walletCents: [25000, 70000], savingsCents: [0, 12000] }),
  Object.freeze({ id: 'modest', label: 'Modest savings', walletCents: [70000, 150000], savingsCents: [3000, 30000] }),
  Object.freeze({ id: 'comfortable', label: 'Comfortable savings', walletCents: [150000, 300000], savingsCents: [20000, 80000] }),
  Object.freeze({ id: 'substantial', label: 'Substantial family resources', walletCents: [300000, 600000], savingsCents: [60000, 200000] })
]);

const ORIGIN_IDS = new Set(LIFE_ORIGINS.map(({ id }) => id));
const FAMILY_IDS = new Set(FAMILY_CIRCUMSTANCES.map(({ id }) => id));
const RESOURCE_IDS = new Set(STARTING_RESOURCES.map(({ id }) => id));
const AGES = [19, 20];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Deterministic FNV-1a hash so one profile seed always produces one background.
function hashSeed(seed) {
  let hash = 0x811c9dc5;
  const text = String(seed);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, records) {
  return records[Math.floor(random() * records.length) % records.length];
}

function amountInRange(random, [minimum, maximum]) {
  // Whole fictional dollars between the inclusive range bounds.
  return (minimum + Math.floor(random() * (maximum - minimum + 1))) * 100;
}

export function createLifeBackground(seed) {
  const random = mulberry32(hashSeed(seed));
  const age = AGES[Math.floor(random() * AGES.length) % AGES.length];
  const origin = pick(random, LIFE_ORIGINS);
  const family = pick(random, FAMILY_CIRCUMSTANCES);
  const resources = pick(random, STARTING_RESOURCES);
  return {
    version: LIFE_BACKGROUND_SCHEMA_VERSION,
    age,
    originId: origin.id,
    familyCircumstanceId: family.id,
    startingResourcesId: resources.id,
    startingWalletCents: amountInRange(random, resources.walletCents),
    startingSavingsCents: amountInRange(random, resources.savingsCents)
  };
}

export function normalizeLifeBackground(value) {
  if (!isRecord(value) || value.version !== LIFE_BACKGROUND_SCHEMA_VERSION) return null;
  if (!AGES.includes(value.age)) return null;
  if (!ORIGIN_IDS.has(value.originId) || !FAMILY_IDS.has(value.familyCircumstanceId) || !RESOURCE_IDS.has(value.startingResourcesId)) {
    return null;
  }
  const resources = STARTING_RESOURCES.find(({ id }) => id === value.startingResourcesId);
  const wallet = value.startingWalletCents;
  const savings = value.startingSavingsCents;
  if (!Number.isSafeInteger(wallet) || !Number.isSafeInteger(savings) || wallet < 0 || savings < 0) return null;
  return {
    version: LIFE_BACKGROUND_SCHEMA_VERSION,
    age: value.age,
    originId: value.originId,
    familyCircumstanceId: value.familyCircumstanceId,
    startingResourcesId: value.startingResourcesId,
    startingWalletCents: wallet,
    startingSavingsCents: savings
  };
}

export function describeLifeBackground(background) {
  const normalized = normalizeLifeBackground(background);
  if (!normalized) return null;
  const origin = LIFE_ORIGINS.find(({ id }) => id === normalized.originId)?.label ?? '';
  const family = FAMILY_CIRCUMSTANCES.find(({ id }) => id === normalized.familyCircumstanceId)?.label ?? '';
  const resources = STARTING_RESOURCES.find(({ id }) => id === normalized.startingResourcesId)?.label ?? '';
  return `Fictional ${normalized.age}-year-old · ${origin} · ${family.toLowerCase()} · starts with ${resources.toLowerCase()}. Your choices, opportunities, and luck move the story from here.`;
}
