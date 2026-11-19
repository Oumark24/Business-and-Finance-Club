export const LOOK_STORAGE_KEY = 'mh-orbs-demo-look-studio:v1';
export const DEFAULT_LOOK = Object.freeze({ palette: 'orbital', light: 'night', art: 'aurora' });

const ALLOWED = Object.freeze({
  palette: new Set(['orbital', 'cobalt', 'iris']),
  light: new Set(['night', 'dusk', 'day']),
  art: new Set(['aurora', 'orbit', 'wash'])
});
const MAX_NAME_LENGTH = 36;
const MAX_GALLERY_ITEMS = 12;
const LABELS = Object.freeze({
  palette: { orbital: 'Orbital · warm gold', cobalt: 'Cobalt · clear blue', iris: 'Iris · soft violet' },
  light: { night: 'Night', dusk: 'Dusk', day: 'Daylight' },
  art: { aurora: 'Aurora glow', orbit: 'Orbit lines', wash: 'Color wash' }
});

export function normalizeLook(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    palette: ALLOWED.palette.has(source.palette) ? source.palette : DEFAULT_LOOK.palette,
    light: ALLOWED.light.has(source.light) ? source.light : DEFAULT_LOOK.light,
    art: ALLOWED.art.has(source.art) ? source.art : DEFAULT_LOOK.art
  };
}

function cloneState(state) {
  return {
    current: { ...state.current },
    gallery: state.gallery.map((entry) => ({ ...entry, look: { ...entry.look } }))
  };
}

function safeName(value) {
  return String(value ?? '').trim().slice(0, MAX_NAME_LENGTH).trim();
}

function newEntryId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return `look-${globalThis.crypto.randomUUID()}`;
  } catch {
    // Fall through to a local-only non-credential identifier.
  }
  return `look-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readStoredState(storage) {
  if (!storage) return { current: { ...DEFAULT_LOOK }, gallery: [] };
  try {
    const raw = storage.getItem(LOOK_STORAGE_KEY);
    if (!raw) return { current: { ...DEFAULT_LOOK }, gallery: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { current: { ...DEFAULT_LOOK }, gallery: [] };
    }
    const gallery = Array.isArray(parsed.gallery)
      ? parsed.gallery.filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
          id: String(entry.id ?? '').slice(0, 100),
          name: safeName(entry.name),
          look: normalizeLook(entry.look),
          createdAt: String(entry.createdAt ?? '')
        }))
        .filter((entry) => entry.id && entry.name)
        .slice(0, MAX_GALLERY_ITEMS)
      : [];
    return { current: normalizeLook(parsed.current), gallery };
  } catch {
    return { current: { ...DEFAULT_LOOK }, gallery: [] };
  }
}

export function createLookStore(storage) {
  let backend = storage;
  if (backend === undefined) {
    try {
      backend = globalThis.localStorage;
    } catch {
      backend = null;
    }
  }
  let state = readStoredState(backend);

  function persist() {
    if (!backend) return false;
    try {
      backend.setItem(LOOK_STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function getState() {
    return cloneState(state);
  }

  function setCurrent(look) {
    state = { ...state, current: normalizeLook(look) };
    const persisted = persist();
    return { ok: true, persisted, state: getState() };
  }

  function save(name, look = state.current) {
    const label = safeName(name);
    if (!label) return { ok: false, persisted: false, reason: 'name-required', state: getState() };
    const entry = {
      id: newEntryId(),
      name: label,
      look: normalizeLook(look),
      createdAt: new Date().toISOString()
    };
    state = { ...state, gallery: [entry, ...state.gallery].slice(0, MAX_GALLERY_ITEMS) };
    const persisted = persist();
    return { ok: true, persisted, entry: { ...entry, look: { ...entry.look } }, state: getState() };
  }

  function load(id) {
    const entry = state.gallery.find((item) => item.id === id);
    if (!entry) return { ok: false, persisted: false, reason: 'not-found', state: getState() };
    return setCurrent(entry.look);
  }

  function remove(id) {
    const gallery = state.gallery.filter((entry) => entry.id !== id);
    if (gallery.length === state.gallery.length) {
      return { ok: false, persisted: false, reason: 'not-found', state: getState() };
    }
    state = { ...state, gallery };
    const persisted = persist();
    return { ok: true, persisted, state: getState() };
  }

  return Object.freeze({ getState, setCurrent, save, load, remove });
}

function makeIcon(documentRef, name) {
  const svg = documentRef.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = documentRef.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `./icons.svg#${name}`);
  svg.append(use);
  return svg;
}

export function mountLookStudio(store, documentRef = globalThis.document) {
  const root = documentRef?.documentElement;
  const message = documentRef?.getElementById('look-message');
  const gallery = documentRef?.getElementById('look-gallery-list');
  const nameInput = documentRef?.getElementById('look-name');
  let active = false;

  function announce(text, kind = '') {
    if (!message) return;
    message.textContent = text;
    message.className = `look-message${kind ? ` ${kind}` : ''}`;
  }

  function setAttributes(look) {
    if (!root) return;
    const normalized = normalizeLook(look);
    root.dataset.lookPalette = normalized.palette;
    root.dataset.lookLight = normalized.light;
    root.dataset.lookArt = normalized.art;
  }

  function syncChoices(look) {
    documentRef?.querySelectorAll('[data-look-kind][data-look-value]').forEach((button) => {
      const selected = button.dataset.lookValue === look[button.dataset.lookKind];
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function renderGallery() {
    if (!gallery || !documentRef) return;
    const entries = store.getState().gallery;
    if (!entries.length) {
      const empty = documentRef.createElement('p');
      empty.className = 'look-gallery-empty';
      empty.textContent = 'Your saved looks will appear here. They stay in this browser only.';
      gallery.replaceChildren(empty);
      return;
    }

    const fragment = documentRef.createDocumentFragment();
    for (const entry of entries) {
      const item = documentRef.createElement('article');
      item.className = 'look-gallery-item';
      const copy = documentRef.createElement('div');
      const title = documentRef.createElement('h3');
      title.textContent = entry.name;
      const meta = documentRef.createElement('div');
      meta.className = 'look-gallery-meta';
      meta.textContent = `${LABELS.palette[entry.look.palette]} · ${LABELS.light[entry.look.light]} · ${LABELS.art[entry.look.art]}`;
      copy.append(title, meta);

      const actions = documentRef.createElement('div');
      actions.className = 'look-gallery-actions';
      const loadButton = documentRef.createElement('button');
      loadButton.className = 'btn btn-secondary';
      loadButton.type = 'button';
      loadButton.dataset.lookAction = 'load';
      loadButton.dataset.lookId = entry.id;
      loadButton.setAttribute('aria-label', `Apply saved look ${entry.name}`);
      loadButton.append(makeIcon(documentRef, 'image'), documentRef.createTextNode('Apply'));
      const deleteButton = documentRef.createElement('button');
      deleteButton.className = 'btn btn-secondary';
      deleteButton.type = 'button';
      deleteButton.dataset.lookAction = 'delete';
      deleteButton.dataset.lookId = entry.id;
      deleteButton.setAttribute('aria-label', `Remove saved look ${entry.name}`);
      deleteButton.append(makeIcon(documentRef, 'trash'), documentRef.createTextNode('Remove'));
      actions.append(loadButton, deleteButton);
      item.append(copy, actions);
      fragment.append(item);
    }
    gallery.replaceChildren(fragment);
  }

  function updateLook(look, persist = true) {
    const normalized = normalizeLook(look);
    const result = persist ? store.setCurrent(normalized) : { state: store.getState(), persisted: true };
    setAttributes(normalized);
    syncChoices(normalized);
    return result;
  }

  documentRef?.querySelectorAll('[data-look-kind][data-look-value]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!active) return;
      const current = store.getState().current;
      const next = { ...current, [button.dataset.lookKind]: button.dataset.lookValue };
      updateLook(next);
      announce('Preview updated. Save it to keep this look in your gallery.', 'success');
    });
  });

  documentRef?.getElementById('look-reset-button')?.addEventListener('click', () => {
    if (!active) return;
    const result = updateLook(DEFAULT_LOOK);
    announce(result.persisted ? 'Back to the original Orbital night look.' : 'Preview reset; browser storage is unavailable.', result.persisted ? 'success' : 'error');
  });

  documentRef?.getElementById('look-save-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!active) return;
    const result = store.save(nameInput?.value, store.getState().current);
    if (!result.ok) {
      nameInput?.focus();
      announce('Give this look a short name before saving.', 'error');
      return;
    }
    if (nameInput) nameInput.value = '';
    renderGallery();
    announce(result.persisted ? 'Look saved in this browser.' : 'Look added for this session, but browser storage is unavailable.', result.persisted ? 'success' : 'error');
  });

  gallery?.addEventListener('click', (event) => {
    if (!active) return;
    const button = event.target.closest('button[data-look-action][data-look-id]');
    if (!button) return;
    if (button.dataset.lookAction === 'load') {
      const result = store.load(button.dataset.lookId);
      if (!result.ok) return;
      setAttributes(result.state.current);
      syncChoices(result.state.current);
      announce(result.persisted ? 'Saved look applied.' : 'Look applied for this session; browser storage is unavailable.', result.persisted ? 'success' : 'error');
      return;
    }
    if (button.dataset.lookAction === 'delete') {
      const result = store.remove(button.dataset.lookId);
      if (!result.ok) return;
      renderGallery();
      announce(result.persisted ? 'Saved look removed from this browser.' : 'Look removed for this session.', 'success');
    }
  });

  function setActive(enabled) {
    active = Boolean(enabled);
    const look = active ? store.getState().current : DEFAULT_LOOK;
    setAttributes(look);
    syncChoices(look);
    renderGallery();
    announce(active
      ? 'Customize this sample; your look and gallery stay in this browser only.'
      : 'Look Studio is available in the fictional demo only.');
  }

  setActive(false);
  return Object.freeze({ setActive, getActive: () => active, getLook: () => store.getState().current });
}
