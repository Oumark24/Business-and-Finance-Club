import { PAGE_IDS, STYLE_CATALOG } from './catalog.js';
import {
  DEFAULT_PREFERENCES,
  applyPreset,
  duplicatePreset,
  loadPreferencesState,
  removePreset,
  resolvePagePreferences,
  savePreset,
  savePreferences
} from './store.js';
import { applyPreferences } from './apply.js';
import { syncThemeColor } from './system-mode.js';

const PAGE_SET = new Set(PAGE_IDS);
const SETTING_PATHS = new Set([
  'style', 'mode', 'lighting', 'colors.primary', 'colors.secondary', 'colors.accent',
  'typography', 'icons.size', 'icons.strokeWidth', 'radius', 'border', 'shadow',
  'density', 'art', 'motion'
]);
const QUICK_LOOKS = Object.freeze({
  default: DEFAULT_PREFERENCES.global,
  light: {
    ...DEFAULT_PREFERENCES.global,
    style: 'minimalism',
    mode: 'light',
    lighting: 'day',
    colors: { primary: '#80580a', secondary: '#315b9b', accent: '#0f766e' },
    radius: 12,
    border: 'defined',
    art: 'none'
  },
  'high-contrast': {
    ...DEFAULT_PREFERENCES.global,
    style: 'flat-design',
    mode: 'dark',
    colors: { primary: '#ffd666', secondary: '#8fc7ff', accent: '#6ee7c8' },
    typography: 'system',
    border: 'bold',
    shadow: 'none',
    art: 'none',
    radius: 10,
    icons: { size: 20, strokeWidth: 2 }
  },
  minimal: {
    ...DEFAULT_PREFERENCES.global,
    style: 'minimalism',
    colors: { primary: '#d8c28f', secondary: '#8fb0c4', accent: '#8fc4be' },
    typography: 'system',
    radius: 12,
    shadow: 'none',
    density: 'compact',
    art: 'none',
    motion: 'reduced'
  }
});

function readPath(source, path) {
  return path.split('.').reduce((value, key) => value?.[key], source);
}

function writePath(source, path, value) {
  const [first, second] = path.split('.');
  if (!second) return { ...source, [first]: value };
  return {
    ...source,
    [first]: { ...(source[first] ?? {}), [second]: value }
  };
}

function deletePath(source, path) {
  const [first, second] = path.split('.');
  const updated = { ...source };
  if (!second) {
    delete updated[first];
    return updated;
  }
  if (!updated[first]) return updated;
  const nested = { ...updated[first] };
  delete nested[second];
  if (Object.keys(nested).length) updated[first] = nested;
  else delete updated[first];
  return updated;
}

function validScope(value) {
  return value === 'global' || PAGE_SET.has(value);
}

function isPage(value) {
  return PAGE_SET.has(value);
}

function inputValue(control) {
  if (control.tagName === 'BUTTON') return control.dataset.lookValue ?? '';
  return control.type === 'range' || control.type === 'number' ? Number(control.value) : control.value;
}

function pageLabel(page) {
  return page === 'look-studio' ? 'Look Studio' : page.charAt(0).toUpperCase() + page.slice(1);
}

function styleName(styleId) {
  return STYLE_CATALOG.find((style) => style.id === styleId)?.name ?? 'Liquid Glass';
}

export function mountLookStudio({ root, storage, matchMedia } = {}) {
  if (!root?.addEventListener || !root?.querySelector) return () => {};
  const documentRef = root.ownerDocument ?? globalThis.document;
  const windowRef = documentRef?.defaultView ?? globalThis.window;
  const loadedPreferences = loadPreferencesState(storage);
  let preferences = loadedPreferences.preferences;
  let scope = 'global';
  let currentPage = isPage(root.dataset.currentPage) ? root.dataset.currentPage : 'look-studio';
  const message = root.querySelector('#look-message') ?? root.querySelector('[data-look-message]');
  const nameInput = root.querySelector('#look-name');
  const scopeControl = root.querySelector('[data-look-scope]');
  const previewCanvas = root.querySelector('[data-look-preview-canvas]');
  let mediaQueryList = null;

  try {
    const mediaFactory = typeof matchMedia === 'function'
      ? matchMedia
      : globalThis.matchMedia?.bind(globalThis);
    mediaQueryList = mediaFactory?.('(prefers-color-scheme: dark)') ?? null;
  } catch {
    mediaQueryList = null;
  }

  if (scopeControl && validScope(scopeControl.value)) scope = scopeControl.value;

  function announce(text, kind = '') {
    if (!message) return;
    message.textContent = text;
    message.className = `look-message${kind ? ` ${kind}` : ''}`;
  }

  function settingsForScope() {
    return scope === 'global'
      ? preferences.global
      : resolvePagePreferences(preferences, scope);
  }

  function applyTo(target, page) {
    if (!target) return null;
    const settings = applyPreferences(target, preferences, page);
    if (!settings) return null;
    const resolvedMode = settings.mode === 'system'
      ? (mediaQueryList?.matches ? 'dark' : 'light')
      : settings.mode;
    target.dataset.lookResolvedMode = resolvedMode;
    target.dataset.lookLight = resolvedMode === 'dark' ? 'night' : 'day';
    // Only the real document surface may drive browser chrome; the Look
    // Studio preview canvas resolves its own mode without touching it.
    if (target === root) syncThemeColor(documentRef, resolvedMode);
    return settings;
  }

  function syncControls() {
    const settings = settingsForScope();
    for (const control of root.querySelectorAll('[data-look-setting]')) {
      const path = control.dataset.lookSetting;
      if (!SETTING_PATHS.has(path)) continue;
      const value = readPath(settings, path);
      if (control.tagName === 'BUTTON') {
        control.setAttribute('aria-pressed', String(String(value) === String(control.dataset.lookValue)));
      } else if (documentRef?.activeElement !== control && value !== undefined) {
        control.value = String(value);
      }
    }
    for (const option of scopeControl?.querySelectorAll('[data-look-page-scope-option]') ?? []) {
      const page = option.dataset.lookPageScopeOption;
      const label = option.dataset.lookScopeLabel ?? option.textContent.trim().replace(/\s+•\s+customized$/i, '');
      const hasOverride = Boolean(preferences.pageOverrides[page]);
      option.dataset.lookScopeLabel = label;
      option.dataset.hasOverride = String(hasOverride);
      option.textContent = hasOverride ? `${label} • customized` : label;
    }
    if (scopeControl && documentRef?.activeElement !== scopeControl) scopeControl.value = scope;
    const resetPage = root.querySelector('[data-look-reset-page]');
    if (resetPage) resetPage.disabled = scope === 'global';
    for (const button of root.querySelectorAll('[data-look-reset-setting]')) {
      const path = button.dataset.lookResetSetting;
      const changed = scope === 'global'
        ? String(readPath(preferences.global, path)) !== String(readPath(DEFAULT_PREFERENCES.global, path))
        : readPath(preferences.pageOverrides[scope] ?? {}, path) !== undefined;
      button.hidden = !changed;
      button.disabled = !changed;
    }
    for (const button of root.querySelectorAll('[data-look-quick-look]')) {
      const quickLook = QUICK_LOOKS[button.dataset.lookQuickLook];
      button.setAttribute('aria-pressed', String(Boolean(quickLook) && JSON.stringify(preferences.global) === JSON.stringify(quickLook)));
    }
    for (const output of root.querySelectorAll('[data-look-output-for]')) {
      const control = root.querySelector(`[data-look-setting="${output.dataset.lookOutputFor}"]`);
      if (control) output.textContent = `${control.value}${output.dataset.lookOutputSuffix ?? ''}`;
    }
    const previewName = root.querySelector('[data-look-preview-style]');
    if (previewName) previewName.textContent = styleName(settings.style);
    const styleDescription = root.querySelector('[data-look-style-description]');
    if (styleDescription) styleDescription.textContent = STYLE_CATALOG.find((style) => style.id === settings.style)?.description ?? '';
    const previewMode = root.querySelector('[data-look-preview-mode]');
    if (previewMode) previewMode.textContent = settings.mode === 'system' ? 'System mode' : `${settings.mode} mode`;
  }

  function makeActionButton(action, label, preset) {
    const button = documentRef.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.dataset.lookAction = action;
    button.dataset.lookId = preset.id;
    button.setAttribute('aria-label', `${label} saved look ${preset.name}`);
    button.textContent = label;
    return button;
  }

  function renderPresets() {
    const list = root.querySelector('#look-gallery-list');
    if (!list || !documentRef) return;
    if (!preferences.presets.length) {
      const empty = documentRef.createElement('li');
      empty.className = 'look-gallery-empty';
      empty.textContent = 'No saved looks yet. Save your current settings above to add one.';
      list.replaceChildren(empty);
      return;
    }

    const fragment = documentRef.createDocumentFragment();
    for (const preset of preferences.presets) {
      const item = documentRef.createElement('li');
      item.className = 'look-gallery-item';
      const copy = documentRef.createElement('div');
      const heading = documentRef.createElement('h3');
      heading.textContent = preset.name;
      const meta = documentRef.createElement('p');
      meta.className = 'look-gallery-meta';
      meta.textContent = `${styleName(preset.settings.global.style)} · ${preset.settings.global.mode} mode`;
      copy.append(heading, meta);
      const actions = documentRef.createElement('div');
      actions.className = 'look-gallery-actions';
      actions.append(
        makeActionButton('apply', 'Apply', preset),
        makeActionButton('duplicate', 'Duplicate', preset),
        makeActionButton('delete', 'Remove', preset)
      );
      item.append(copy, actions);
      fragment.append(item);
    }
    list.replaceChildren(fragment);
  }

  function render() {
    applyTo(root, currentPage);
    applyTo(previewCanvas, scope === 'global' ? 'global' : scope);
    syncControls();
    renderPresets();
  }

  function persist(next, successMessage) {
    const result = savePreferences(next, storage);
    preferences = result.preferences;
    render();
    announce(
      result.ok ? successMessage : 'Changes are active for this session, but browser storage is unavailable.',
      result.ok ? 'success' : 'error'
    );
    return result;
  }

  function updateSetting(control) {
    const path = control.dataset.lookSetting;
    if (!SETTING_PATHS.has(path)) return;
    const value = inputValue(control);
    const target = scope === 'global' ? preferences.global : (preferences.pageOverrides[scope] ?? {});
    if (String(readPath(target, path)) === String(value)) return;
    const updated = writePath(target, path, value);
    const next = scope === 'global'
      ? { ...preferences, global: updated }
      : { ...preferences, pageOverrides: { ...preferences.pageOverrides, [scope]: updated } };
    persist(next, scope === 'global' ? 'Appearance updated.' : `${pageLabel(scope)} appearance updated.`);
  }

  function handleQuickLook(lookId) {
    const quickLook = QUICK_LOOKS[lookId];
    if (!quickLook) return;
    scope = 'global';
    if (scopeControl) scopeControl.value = 'global';
    persist({
      ...preferences,
      global: { ...quickLook, colors: { ...quickLook.colors }, icons: { ...quickLook.icons } }
    }, 'Quick look applied and saved in this browser.');
  }

  function resetSetting(path) {
    if (!SETTING_PATHS.has(path)) return;
    if (scope === 'global') {
      const global = writePath(preferences.global, path, readPath(DEFAULT_PREFERENCES.global, path));
      persist({ ...preferences, global }, 'Setting reset to its default.');
      return;
    }

    const pageOverrides = { ...preferences.pageOverrides };
    const updated = deletePath(pageOverrides[scope] ?? {}, path);
    if (Object.keys(updated).length) pageOverrides[scope] = updated;
    else delete pageOverrides[scope];
    persist({ ...preferences, pageOverrides }, `${pageLabel(scope)} now inherits this setting from Everywhere.`);
  }

  function resetPage() {
    if (scope === 'global') {
      announce('Choose a page first to reset its override.', 'error');
      return;
    }
    const pageOverrides = { ...preferences.pageOverrides };
    delete pageOverrides[scope];
    persist({ ...preferences, pageOverrides }, `${pageLabel(scope)} now follows the global appearance.`);
  }

  function resetAll() {
    persist({
      ...DEFAULT_PREFERENCES,
      presets: preferences.presets
    }, 'Global appearance and page overrides reset. Saved looks were kept.');
  }

  function handleAction(action, presetId) {
    const preset = preferences.presets.find((entry) => entry.id === presetId);
    if (!preset) {
      announce('That saved look is no longer available.', 'error');
      return;
    }
    if (action === 'apply') {
      persist(applyPreset(preferences, presetId), 'Saved look applied.');
      return;
    }
    if (action === 'duplicate') {
      persist(duplicatePreset(preferences, presetId, `${preset.name} copy`), 'Saved look duplicated.');
      return;
    }
    if (action === 'delete') {
      persist(removePreset(preferences, presetId), 'Saved look removed.');
    }
  }

  function handleClick(event) {
    const button = event.target?.closest?.('button[data-look-setting], button[data-look-action], button[data-look-quick-look], button[data-look-reset-setting], button[data-look-reset-page], button[data-look-reset-all]');
    if (!button || !root.contains(button)) return;
    if (button.dataset.lookQuickLook) {
      handleQuickLook(button.dataset.lookQuickLook);
      return;
    }
    if (button.dataset.lookSetting) {
      updateSetting(button);
      return;
    }
    if (button.dataset.lookResetSetting) {
      resetSetting(button.dataset.lookResetSetting);
      return;
    }
    if (button.dataset.lookAction) {
      handleAction(button.dataset.lookAction, button.dataset.lookId);
      return;
    }
    if (button.hasAttribute('data-look-reset-page')) resetPage();
    else if (button.hasAttribute('data-look-reset-all')) resetAll();
  }

  function handleChange(event) {
    const control = event.target;
    if (!control || !root.contains(control)) return;
    if (control.matches?.('[data-look-scope]')) {
      scope = validScope(control.value) ? control.value : 'global';
      render();
      announce(scope === 'global' ? 'Changes apply to all pages without an override.' : `Editing ${pageLabel(scope)} only.`);
      return;
    }
    if (control.matches?.('[data-look-setting]')) updateSetting(control);
  }

  function handleInput(event) {
    const control = event.target;
    if (!control || !root.contains(control) || !control.matches?.('[data-look-setting]')) return;
    if (control.type === 'range' || control.type === 'color') updateSetting(control);
  }

  function handleSave(event) {
    event.preventDefault();
    if (!nameInput?.value.trim()) {
      nameInput?.focus();
      announce('Enter a name for this saved look.', 'error');
      return;
    }
    const next = savePreset(preferences, nameInput.value);
    if (next.presets.length === preferences.presets.length) {
      announce('This browser already has the maximum number of saved looks.', 'error');
      return;
    }
    if (nameInput) nameInput.value = '';
    persist(next, 'Look saved in this browser.');
  }

  function handlePageChange(event) {
    const page = event.detail?.page;
    if (!isPage(page)) return;
    currentPage = page;
    root.dataset.currentPage = page;
    // Other surfaces (onboarding) save through the shared preference store
    // outside this controller. Adopt freshly stored values so this re-apply
    // never clobbers them with the mount-time snapshot; on any read problem
    // the in-memory session look stays authoritative.
    const stored = loadPreferencesState(storage);
    if (stored.status === 'loaded' && JSON.stringify(stored.preferences) !== JSON.stringify(preferences)) {
      preferences = stored.preferences;
    }
    render();
  }

  function handleSystemChange() {
    render();
  }

  root.addEventListener('click', handleClick);
  root.addEventListener('change', handleChange);
  root.addEventListener('input', handleInput);
  root.querySelector('#look-save-form')?.addEventListener('submit', handleSave);
  windowRef?.addEventListener('mh-orbs:page-change', handlePageChange);
  mediaQueryList?.addEventListener?.('change', handleSystemChange);
  if (!mediaQueryList?.addEventListener) mediaQueryList?.addListener?.(handleSystemChange);
  render();
  if (loadedPreferences.status === 'unavailable') {
    announce('Browser storage is unavailable. Default appearance is active for this session; changes may not persist.', 'error');
  } else if (loadedPreferences.status === 'invalid') {
    announce('Saved appearance data could not be read. Safe defaults are active; save a new look to replace it.', 'error');
  }

  return () => {
    root.removeEventListener('click', handleClick);
    root.removeEventListener('change', handleChange);
    root.removeEventListener('input', handleInput);
    root.querySelector('#look-save-form')?.removeEventListener('submit', handleSave);
    windowRef?.removeEventListener('mh-orbs:page-change', handlePageChange);
    mediaQueryList?.removeEventListener?.('change', handleSystemChange);
    if (!mediaQueryList?.removeEventListener) mediaQueryList?.removeListener?.(handleSystemChange);
  };
}
