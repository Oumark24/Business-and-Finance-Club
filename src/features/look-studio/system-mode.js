// System appearance resolution and browser-chrome (theme-color) sync.
//
// The app resolves "system" mode through matchMedia, but the saved preferences
// are applied from three independent paths (startup in app.js, onboarding, and
// the Look Studio controller). This module is the single source for resolving
// the OS scheme and for keeping <meta name="theme-color"> in step with the
// resolved mode, so installed-PWA browser chrome matches the app surface.

const THEME_COLOR_BY_MODE = Object.freeze({
  light: '#f2f2f7',
  // Dark chrome follows the deep-navy design canvas (--color-canvas), matching
  // the static tags in index.html and the manifest; never pure black.
  dark: '#080d18'
});

function schemeMediaList(doc) {
  try {
    return doc?.defaultView?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
  } catch {
    return null;
  }
}

export function resolveSystemMode(doc = globalThis.document) {
  const list = schemeMediaList(doc);
  // Without matchMedia the app cannot know the OS scheme; keep the historical
  // startup default (dark) instead of guessing light.
  if (!list) return 'dark';
  return list.matches ? 'dark' : 'light';
}

export function themeColorForMode(mode) {
  return THEME_COLOR_BY_MODE[mode === 'light' ? 'light' : 'dark'];
}

export function syncThemeColor(doc, mode) {
  const metas = doc?.querySelectorAll?.('meta[name="theme-color"]')
    ?? [doc?.querySelector?.('meta[name="theme-color"]')].filter(Boolean);
  if (!metas.length) return null;
  const color = themeColorForMode(mode);
  for (const meta of metas) meta.setAttribute('content', color);
  return color;
}

export function applyResolvedMode(root, mode) {
  if (!root?.dataset) return null;
  const resolved = mode === 'light' ? 'light' : 'dark';
  root.dataset.lookResolvedMode = resolved;
  root.dataset.lookLight = resolved === 'dark' ? 'night' : 'day';
  syncThemeColor(root.ownerDocument, resolved);
  return resolved;
}

export function watchSystemMode(doc, handler) {
  const list = schemeMediaList(doc);
  if (!list || typeof handler !== 'function') return () => {};
  const onChange = () => handler(resolveSystemMode(doc));
  if (typeof list.addEventListener === 'function') {
    list.addEventListener('change', onChange);
  } else if (typeof list.addListener === 'function') {
    list.addListener(onChange);
  } else {
    return () => {};
  }
  return () => {
    if (typeof list.removeEventListener === 'function') list.removeEventListener('change', onChange);
    else if (typeof list.removeListener === 'function') list.removeListener(onChange);
  };
}
