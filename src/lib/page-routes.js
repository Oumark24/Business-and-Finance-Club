const DEFAULT_PAGE = 'overview';
const ROUTE_PAGE_IDS = new Set([
  'overview',
  'cash-flow',
  'savings',
  'investing',
  'business',
  'activity',
  'profile',
  'admin',
  'look-studio'
]);
const FALLBACK_BASE_URL = 'https://mh-orbs.invalid/';

function toUrl(input) {
  if (input instanceof URL) return new URL(input.href);
  const base = globalThis.window?.location?.href ?? FALLBACK_BASE_URL;
  return new URL(input, base);
}

function normalizePageId(pageId) {
  return typeof pageId === 'string' && ROUTE_PAGE_IDS.has(pageId) ? pageId : DEFAULT_PAGE;
}

export function pageFromUrl(input) {
  try {
    const values = toUrl(input).searchParams.getAll('page');
    if (values.length !== 1) return DEFAULT_PAGE;
    return normalizePageId(values[0]);
  } catch {
    return DEFAULT_PAGE;
  }
}

export function urlWithPage(input, pageId) {
  const url = toUrl(input);
  url.searchParams.set('page', normalizePageId(pageId));
  return `${url.pathname}${url.search}${url.hash}`;
}

export function mountPageRouter({ root, onPageChange }) {
  if (!root || typeof root.addEventListener !== 'function') {
    throw new TypeError('mountPageRouter requires a root event target');
  }
  if (typeof onPageChange !== 'function') {
    throw new TypeError('mountPageRouter requires an onPageChange callback');
  }

  const browserWindow = globalThis.window;
  if (!browserWindow?.location || !browserWindow.history || typeof browserWindow.addEventListener !== 'function') {
    throw new Error('mountPageRouter can only run in a browser window');
  }

  const handleNavigationClick = (event) => {
    const button = event.target?.closest?.('button[data-portal-target]');
    if (!button || button.hidden || button.disabled) return;

    const page = normalizePageId(button.dataset?.portalTarget);
    if (pageFromUrl(browserWindow.location.href) === page) {
      // Re-selecting the active route must still reach the shell so an open
      // drawer closes and focus returns, but it must not add a history entry.
      onPageChange(page, { source: 'navigation' });
      return;
    }

    browserWindow.history.pushState(
      { page },
      '',
      urlWithPage(browserWindow.location.href, page)
    );
    onPageChange(page, { source: 'navigation' });
  };

  const handlePopState = () => onPageChange(pageFromUrl(browserWindow.location.href), { source: 'history' });

  root.addEventListener('click', handleNavigationClick);
  browserWindow.addEventListener('popstate', handlePopState);

  const cleanup = () => {
    root.removeEventListener('click', handleNavigationClick);
    browserWindow.removeEventListener('popstate', handlePopState);
  };

  try {
    onPageChange(pageFromUrl(browserWindow.location.href), { source: 'initial' });
  } catch (error) {
    cleanup();
    throw error;
  }

  return cleanup;
}
