import { DEFAULT_STYLE_ID, PAGE_IDS, STYLE_IDS } from './catalog.js';

export const PREFERENCES_STORAGE_KEY = 'mh-orbs-product-look-studio:v1';
export const PREFERENCES_SCHEMA_VERSION = 1;

const STYLE_SET = new Set(STYLE_IDS);
const PAGE_SET = new Set(PAGE_IDS);
const MODE_SET = new Set(['system', 'light', 'dark']);
const LIGHTING_SET = new Set(['night', 'dusk', 'day']);
const FONT_SET = new Set(['dm-sans', 'system']);
const BORDER_SET = new Set(['subtle', 'defined', 'bold']);
const SHADOW_SET = new Set(['none', 'soft', 'lifted']);
const DENSITY_SET = new Set(['compact', 'comfortable', 'spacious']);
const ART_SET = new Set(['none', 'aurora', 'orbit', 'wash']);
const MOTION_SET = new Set(['reduced', 'standard', 'expressive']);
const COLOR_KEYS = Object.freeze(['primary', 'secondary', 'accent']);
const MAX_NAME_LENGTH = 36;
const MAX_PRESETS = 24;

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function normalizeNumber(value, min, max, fallback, precision = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  const bounded = Math.min(max, Math.max(min, number));
  const scale = 10 ** precision;
  return Math.round(bounded * scale) / scale;
}

function oneOf(value, set, fallback) {
  return set.has(value) ? value : fallback;
}

const DEFAULT_GLOBAL = {
  style: DEFAULT_STYLE_ID,
  mode: 'dark',
  lighting: 'night',
  colors: {
    primary: '#ffad72',
    secondary: '#aeb9c9',
    accent: '#ffd2a9'
  },
  typography: 'dm-sans',
  icons: { size: 18, strokeWidth: 1.8 },
  radius: 22,
  border: 'subtle',
  shadow: 'soft',
  density: 'comfortable',
  art: 'aurora',
  motion: 'standard'
};

export const DEFAULT_PREFERENCES = deepFreeze({
  schemaVersion: PREFERENCES_SCHEMA_VERSION,
  global: DEFAULT_GLOBAL,
  pageOverrides: {},
  presets: []
});

function cloneSettings(settings) {
  return {
    ...settings,
    colors: { ...settings.colors },
    icons: { ...settings.icons }
  };
}

function clonePartialSettings(settings) {
  const copy = { ...settings };
  if (settings.colors) copy.colors = { ...settings.colors };
  if (settings.icons) copy.icons = { ...settings.icons };
  return copy;
}

function cloneOverrides(overrides) {
  return Object.fromEntries(Object.entries(overrides).map(([page, settings]) => [
    page,
    clonePartialSettings(settings)
  ]));
}

function defaultCopy() {
  return {
    schemaVersion: PREFERENCES_SCHEMA_VERSION,
    global: cloneSettings(DEFAULT_PREFERENCES.global),
    pageOverrides: {},
    presets: []
  };
}

function normalizeColors(value, fallback) {
  const source = isRecord(value) ? value : {};
  return Object.fromEntries(COLOR_KEYS.map((key) => [
    key,
    isHexColor(source[key]) ? source[key].toLowerCase() : fallback[key]
  ]));
}

function normalizeIcons(value, fallback) {
  const source = isRecord(value) ? value : {};
  return {
    size: normalizeNumber(source.size, 14, 28, fallback.size),
    strokeWidth: normalizeNumber(source.strokeWidth, 1, 2.5, fallback.strokeWidth, 1)
  };
}

function normalizeFullSettings(value) {
  const source = isRecord(value) ? value : {};
  const fallback = DEFAULT_PREFERENCES.global;
  return {
    style: oneOf(source.style, STYLE_SET, fallback.style),
    mode: oneOf(source.mode, MODE_SET, fallback.mode),
    lighting: oneOf(source.lighting, LIGHTING_SET, fallback.lighting),
    colors: normalizeColors(source.colors, fallback.colors),
    typography: oneOf(source.typography, FONT_SET, fallback.typography),
    icons: normalizeIcons(source.icons, fallback.icons),
    radius: normalizeNumber(source.radius, 8, 28, fallback.radius),
    border: oneOf(source.border, BORDER_SET, fallback.border),
    shadow: oneOf(source.shadow, SHADOW_SET, fallback.shadow),
    density: oneOf(source.density, DENSITY_SET, fallback.density),
    art: oneOf(source.art, ART_SET, fallback.art),
    motion: oneOf(source.motion, MOTION_SET, fallback.motion)
  };
}

function normalizePartialSettings(value) {
  if (!isRecord(value)) return {};
  const result = {};
  if (Object.hasOwn(value, 'style') && STYLE_SET.has(value.style)) result.style = value.style;
  if (Object.hasOwn(value, 'mode') && MODE_SET.has(value.mode)) result.mode = value.mode;
  if (Object.hasOwn(value, 'lighting') && LIGHTING_SET.has(value.lighting)) result.lighting = value.lighting;
  if (Object.hasOwn(value, 'typography') && FONT_SET.has(value.typography)) result.typography = value.typography;
  if (Object.hasOwn(value, 'radius')) result.radius = normalizeNumber(value.radius, 8, 28, DEFAULT_PREFERENCES.global.radius);
  if (Object.hasOwn(value, 'border') && BORDER_SET.has(value.border)) result.border = value.border;
  if (Object.hasOwn(value, 'shadow') && SHADOW_SET.has(value.shadow)) result.shadow = value.shadow;
  if (Object.hasOwn(value, 'density') && DENSITY_SET.has(value.density)) result.density = value.density;
  if (Object.hasOwn(value, 'art') && ART_SET.has(value.art)) result.art = value.art;
  if (Object.hasOwn(value, 'motion') && MOTION_SET.has(value.motion)) result.motion = value.motion;

  if (isRecord(value.colors)) {
    const colors = {};
    for (const key of COLOR_KEYS) {
      if (isHexColor(value.colors[key])) colors[key] = value.colors[key].toLowerCase();
    }
    if (Object.keys(colors).length) result.colors = colors;
  }
  if (isRecord(value.icons)) {
    const icons = {};
    if (Object.hasOwn(value.icons, 'size')) icons.size = normalizeNumber(value.icons.size, 14, 28, DEFAULT_PREFERENCES.global.icons.size);
    if (Object.hasOwn(value.icons, 'strokeWidth')) icons.strokeWidth = normalizeNumber(value.icons.strokeWidth, 1, 2.5, DEFAULT_PREFERENCES.global.icons.strokeWidth, 1);
    if (Object.keys(icons).length) result.icons = icons;
  }
  return result;
}

function normalizeOverrides(value) {
  if (!isRecord(value)) return {};
  const result = {};
  for (const [page, settings] of Object.entries(value)) {
    if (!PAGE_SET.has(page)) continue;
    const normalized = normalizePartialSettings(settings);
    if (Object.keys(normalized).length) result[page] = normalized;
  }
  return result;
}

function safeName(value) {
  return String(value ?? '').trim().slice(0, MAX_NAME_LENGTH).trim();
}

function newPresetId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return `preset-${globalThis.crypto.randomUUID()}`;
  } catch {
    // A local identifier does not grant access or authority.
  }
  return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizePreset(value) {
  if (!isRecord(value)) return null;
  const id = String(value.id ?? '').trim().slice(0, 100);
  const name = safeName(value.name);
  if (!id || !name) return null;
  const settings = isRecord(value.settings) ? value.settings : {};
  return {
    id,
    name,
    settings: {
      global: normalizeFullSettings(settings.global),
      pageOverrides: normalizeOverrides(settings.pageOverrides)
    },
    createdAt: typeof value.createdAt === 'string' ? value.createdAt.slice(0, 40) : ''
  };
}

export function normalizePreferences(value) {
  if (!isRecord(value) || value.schemaVersion !== PREFERENCES_SCHEMA_VERSION) return defaultCopy();
  const presets = Array.isArray(value.presets)
    ? value.presets.map(normalizePreset).filter(Boolean).slice(0, MAX_PRESETS)
    : [];
  return {
    schemaVersion: PREFERENCES_SCHEMA_VERSION,
    global: normalizeFullSettings(value.global),
    pageOverrides: normalizeOverrides(value.pageOverrides),
    presets
  };
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadPreferencesState(storage) {
  const backend = resolveStorage(storage);
  if (!backend) return { preferences: defaultCopy(), status: 'unavailable' };
  try {
    if (typeof backend.getItem !== 'function') return { preferences: defaultCopy(), status: 'unavailable' };
    const raw = backend.getItem(PREFERENCES_STORAGE_KEY);
    if (raw === null || (typeof raw === 'string' && !raw.trim())) {
      return { preferences: defaultCopy(), status: 'empty' };
    }
    if (typeof raw !== 'string') return { preferences: defaultCopy(), status: 'invalid' };
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { preferences: defaultCopy(), status: 'invalid' };
    }
    if (!isRecord(parsed) || parsed.schemaVersion !== PREFERENCES_SCHEMA_VERSION) {
      return { preferences: defaultCopy(), status: 'invalid' };
    }
    return { preferences: normalizePreferences(parsed), status: 'loaded' };
  } catch {
    return { preferences: defaultCopy(), status: 'unavailable' };
  }
}

export function loadPreferences(storage) {
  return loadPreferencesState(storage).preferences;
}

export function savePreferences(preferences, storage) {
  const normalized = normalizePreferences(preferences);
  const backend = resolveStorage(storage);
  try {
    if (!backend || typeof backend.setItem !== 'function') throw new Error('Storage is unavailable.');
    backend.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true, preferences: normalized };
  } catch {
    return { ok: false, preferences: normalized, error: 'storage-unavailable' };
  }
}

export function resolvePagePreferences(preferences, pageId) {
  const normalized = normalizePreferences(preferences);
  const override = PAGE_SET.has(pageId) ? normalized.pageOverrides[pageId] ?? {} : {};
  return normalizeFullSettings({
    ...normalized.global,
    ...override,
    colors: { ...normalized.global.colors, ...(override.colors ?? {}) },
    icons: { ...normalized.global.icons, ...(override.icons ?? {}) }
  });
}

function snapshotSettings(preferences) {
  return {
    global: cloneSettings(preferences.global),
    pageOverrides: cloneOverrides(preferences.pageOverrides)
  };
}

export function savePreset(preferences, name) {
  const normalized = normalizePreferences(preferences);
  const label = safeName(name);
  if (!label) return normalized;
  const entry = {
    id: newPresetId(),
    name: label,
    settings: snapshotSettings(normalized),
    createdAt: new Date().toISOString()
  };
  return { ...normalized, presets: [entry, ...normalized.presets].slice(0, MAX_PRESETS) };
}

export function duplicatePreset(preferences, presetId, name) {
  const normalized = normalizePreferences(preferences);
  const source = normalized.presets.find((preset) => preset.id === presetId);
  const label = safeName(name);
  if (!source || !label) return normalized;
  const duplicate = {
    id: newPresetId(),
    name: label,
    settings: {
      global: cloneSettings(source.settings.global),
      pageOverrides: cloneOverrides(source.settings.pageOverrides)
    },
    createdAt: new Date().toISOString()
  };
  return { ...normalized, presets: [duplicate, ...normalized.presets].slice(0, MAX_PRESETS) };
}

export function removePreset(preferences, presetId) {
  const normalized = normalizePreferences(preferences);
  return {
    ...normalized,
    presets: normalized.presets.filter((preset) => preset.id !== presetId)
  };
}

export function applyPreset(preferences, presetId) {
  const normalized = normalizePreferences(preferences);
  const preset = normalized.presets.find((entry) => entry.id === presetId);
  if (!preset) return normalized;
  return {
    ...normalized,
    global: cloneSettings(preset.settings.global),
    pageOverrides: cloneOverrides(preset.settings.pageOverrides)
  };
}
