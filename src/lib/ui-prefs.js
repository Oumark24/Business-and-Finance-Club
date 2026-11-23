const KEY = 'mh-orbs-ui-prefs-v1';

export function readUiPrefs() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberLastPage(pageId) {
  try {
    const prefs = readUiPrefs();
    prefs.lastPage = pageId;
    globalThis.localStorage?.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* Storage may be unavailable; remembering is an enhancement. */
  }
}

export function clearUiPrefs() {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* Ignore */
  }
}
