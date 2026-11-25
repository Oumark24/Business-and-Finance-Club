export const PUBLIC_ROSTER_STORAGE_KEY = 'mh-orbs-public-roster:v1';
export const PUBLIC_ROSTER_SCHEMA_VERSION = 1;

export const PUBLIC_ROSTER_ROLE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'member', label: 'Member' }),
  Object.freeze({ value: 'officer', label: 'Officer' }),
  Object.freeze({ value: 'treasurer', label: 'Treasurer' })
]);

const ALLOWED_ROLES = new Set(PUBLIC_ROSTER_ROLE_OPTIONS.map(({ value }) => value));
const MAX_ENTRIES = 250;
const MAX_ID_LENGTH = 100;
const MAX_ALIAS_LENGTH = 40;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function emptyRoster() {
  return { version: PUBLIC_ROSTER_SCHEMA_VERSION, entries: [] };
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeEntry(value) {
  if (!isRecord(value)) return null;

  const id = typeof value.id === 'string' ? value.id.trim() : '';
  const alias = typeof value.alias === 'string' ? value.alias.trim() : '';
  if (
    !id
    || id.length > MAX_ID_LENGTH
    || CONTROL_CHARACTERS.test(id)
    || !alias
    || alias.length > MAX_ALIAS_LENGTH
    || CONTROL_CHARACTERS.test(alias)
    || !ALLOWED_ROLES.has(value.role)
  ) {
    return null;
  }

  return { id, alias, role: value.role };
}

export function createEmptyPublicRoster() {
  return emptyRoster();
}

export function normalizePublicRoster(value) {
  if (!isRecord(value) || value.version !== PUBLIC_ROSTER_SCHEMA_VERSION || !Array.isArray(value.entries)) {
    return emptyRoster();
  }

  const entries = [];
  const ids = new Set();
  for (const candidate of value.entries) {
    const entry = normalizeEntry(candidate);
    if (!entry || ids.has(entry.id)) continue;
    ids.add(entry.id);
    entries.push(entry);
    if (entries.length >= MAX_ENTRIES) break;
  }

  return { version: PUBLIC_ROSTER_SCHEMA_VERSION, entries };
}

function validatePublicRoster(value) {
  if (
    !isRecord(value)
    || value.version !== PUBLIC_ROSTER_SCHEMA_VERSION
    || !Array.isArray(value.entries)
    || value.entries.length > MAX_ENTRIES
  ) {
    return null;
  }

  const entries = [];
  const ids = new Set();
  for (const candidate of value.entries) {
    const entry = normalizeEntry(candidate);
    if (!entry || ids.has(entry.id)) return null;
    ids.add(entry.id);
    entries.push(entry);
  }

  return { version: PUBLIC_ROSTER_SCHEMA_VERSION, entries };
}

export function loadPublicRosterState(storage) {
  const target = resolveStorage(storage);
  if (!target || typeof target.getItem !== 'function') {
    return { roster: emptyRoster(), status: 'unavailable' };
  }

  let raw;
  try {
    raw = target.getItem(PUBLIC_ROSTER_STORAGE_KEY);
  } catch {
    return { roster: emptyRoster(), status: 'unavailable' };
  }
  if (raw === null) return { roster: emptyRoster(), status: 'empty' };

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { roster: emptyRoster(), status: 'invalid' };
  }
  const roster = validatePublicRoster(parsed);
  if (!roster) {
    return { roster: emptyRoster(), status: 'invalid' };
  }

  return { roster, status: 'loaded' };
}

export function savePublicRoster(roster, storage) {
  const normalized = validatePublicRoster(roster);
  if (!normalized) return { ok: false, error: 'invalid-roster', roster: null };

  const target = resolveStorage(storage);
  if (!target || typeof target.setItem !== 'function') {
    return { ok: false, error: 'storage-unavailable', roster: normalized };
  }

  try {
    target.setItem(PUBLIC_ROSTER_STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true, roster: normalized };
  } catch {
    return { ok: false, error: 'storage-unavailable', roster: normalized };
  }
}

export function addPublicRosterEntry(roster, value) {
  const current = validatePublicRoster(roster);
  if (!current) return { ok: false, error: 'invalid-roster', roster: null };

  const entry = normalizeEntry(value);
  if (!entry) return { ok: false, error: 'invalid-entry', roster: current };
  if (current.entries.some(({ id }) => id === entry.id)) {
    return { ok: false, error: 'duplicate-id', roster: current };
  }
  if (current.entries.length >= MAX_ENTRIES) {
    return { ok: false, error: 'roster-full', roster: current };
  }

  return {
    ok: true,
    roster: { version: PUBLIC_ROSTER_SCHEMA_VERSION, entries: [...current.entries, entry] }
  };
}

export function removePublicRosterEntry(roster, id) {
  const current = validatePublicRoster(roster);
  if (!current) return null;
  if (typeof id !== 'string' || !id) return current;
  return {
    version: PUBLIC_ROSTER_SCHEMA_VERSION,
    entries: current.entries.filter((entry) => entry.id !== id)
  };
}
