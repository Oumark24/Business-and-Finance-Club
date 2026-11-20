import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const controllerModule = '/app.js';
const initialHash = '#access_token=fixture-access-token&refresh_token=fixture-refresh-token';
const baseUrl = `https://club.test/Business-and-Finance-Club/?page=activity&from=invite${initialHash}`;
const memberFixture = {
  id: 'bf000000-0000-4000-8000-000000000001',
  club_id: 'bf000000-0000-4000-8000-000000000002',
  display_name: 'Fixture Member',
  role: 'member'
};
const sessionFixture = {
  access_token: 'fixture-access-token',
  refresh_token: 'fixture-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1795120000,
  user: {
    id: memberFixture.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'fixture.member@example.test',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-01-01T00:00:00.000Z'
  }
};

const fakeSupabaseModule = {
  name: 'mh-orbs-controller-test-supabase',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/app.js')) return;
    const importPattern = /import\s+\{\s*createClient\s*\}\s+from\s+['"](?:https:\/\/esm\.sh\/@supabase\/supabase-js@2|@supabase\/supabase-js)['"];?/;
    if (!importPattern.test(code)) return;
    return code.replace(importPattern, "import { createClient } from 'virtual:mh-orbs-test-supabase';");
  },
  resolveId(source) {
    if (source === 'virtual:mh-orbs-test-supabase') return '\0mh-orbs-test-supabase';
  },
  load(id) {
    if (id === '\0mh-orbs-test-supabase') {
      return 'export function createClient() { return globalThis.__MH_ORBS_TEST_SUPABASE__; }';
    }
  }
};

function resultFor(table) {
  if (table === 'members') return { data: memberFixture, error: null };
  if (table === 'clubs') return { data: { name: 'Fixture Club', trade_fee_bps: 50 }, error: null };
  return { data: [], error: null };
}

class ReadOnlyQuery {
  constructor(table) {
    this.table = table;
  }

  select() { return this; }
  eq() { return this; }
  in() { return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { return Promise.resolve(resultFor(this.table)); }
  insert() { throw new Error('The controller test must not write to Supabase.'); }
  update() { throw new Error('The controller test must not write to Supabase.'); }
  delete() { throw new Error('The controller test must not write to Supabase.'); }
  then(resolve, reject) { return Promise.resolve(resultFor(this.table)).then(resolve, reject); }
}

let vite;
let browserWindow;
let originalGlobals;
let cacheDir;
let authStateListener;

before(async () => {
  const supabase = {
    auth: {
      async getSession() { return { data: { session: sessionFixture }, error: null }; },
      onAuthStateChange(listener) {
        authStateListener = listener;
        return { data: { subscription: { id: 'fixture-subscription', unsubscribe() {} } } };
      }
    },
    from(table) { return new ReadOnlyQuery(table); },
    rpc() { throw new Error('The member fixture must not call admin RPCs.'); }
  };

  browserWindow = new Window({ url: baseUrl });
  browserWindow.matchMedia = (media) => ({
    media,
    matches: media === '(max-width: 760px)',
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  });
  browserWindow.requestAnimationFrame = (callback) => {
    callback(0);
    return 1;
  };
  browserWindow.cancelAnimationFrame = () => {};

  const injected = {
    window: browserWindow,
    document: browserWindow.document,
    requestAnimationFrame: browserWindow.requestAnimationFrame.bind(browserWindow),
    __MH_ORBS_TEST_SUPABASE__: supabase
  };
  originalGlobals = new Map(Object.keys(injected).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(injected)) {
    Object.defineProperty(globalThis, key, { configurable: true, enumerable: true, writable: true, value });
  }

  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-controller-navigation-vite-'));
  vite = await createServer({
    configFile,
    root: projectRoot,
    cacheDir,
    plugins: [fakeSupabaseModule],
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });

  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: App } = await vite.ssrLoadModule('/src/App.svelte');
  browserWindow.document.body.innerHTML = render(App).body;
  await vite.ssrLoadModule(controllerModule);
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  browserWindow?.close();
  for (const [key, descriptor] of originalGlobals || []) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

test('controller applies the authenticated deep link and preserves the Supabase callback hash', () => {
  const page = browserWindow.document.querySelector('[data-portal-page="activity"]');
  assert.ok(page, 'Activity page must be mounted');
  assert.equal(page.hidden, false, 'the signed-in member deep link must select Activity after membership resolves');
  assert.equal(new URL(browserWindow.location.href).searchParams.get('page'), 'activity');
  assert.equal(new URL(browserWindow.location.href).searchParams.get('from'), 'invite');
  assert.equal(browserWindow.location.hash, initialHash, 'page routing must not consume the auth callback fragment');
});

test('selecting a secondary portal route updates the URL and keeps its unrelated query and auth hash', () => {
  const target = browserWindow.document.querySelector('#portal-nav [data-portal-target="savings"]');
  assert.ok(target && !target.hidden, 'an active member can navigate to Savings');
  target.click();

  assert.equal(browserWindow.document.querySelector('[data-portal-page="savings"]').hidden, false);
  const current = new URL(browserWindow.location.href);
  assert.equal(current.searchParams.get('page'), 'savings');
  assert.equal(current.searchParams.get('from'), 'invite');
  assert.equal(current.hash, initialHash);
});

test('a signed-in member can reach Look Studio from the secondary navigation', () => {
  const target = browserWindow.document.querySelector('#portal-nav [data-portal-target="look-studio"]');
  assert.ok(target && !target.hidden, 'an active member can navigate to Look Studio');
  target.click();

  assert.equal(browserWindow.document.querySelector('[data-portal-page="look-studio"]').hidden, false);
  const current = new URL(browserWindow.location.href);
  assert.equal(current.searchParams.get('page'), 'look-studio');
  assert.equal(current.hash, initialHash);
});

test('mobile More opens an accessible drawer and Escape restores the bottom-navigation focus', () => {
  const document = browserWindow.document;
  const bottomNav = document.querySelector('#mobile-bottom-nav');
  const toggle = document.querySelector('#nav-toggle');
  const drawer = document.querySelector('#portal-nav');
  assert.ok(bottomNav && toggle && drawer, 'mobile bottom navigation and drawer must be mounted');

  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(drawer.dataset.open, 'true');
  assert.equal(drawer.hasAttribute('inert'), false, 'the open drawer must be keyboard reachable');
  assert.equal(bottomNav.hasAttribute('inert'), true, 'the underlying bottom navigation must not remain interactive');
  assert.equal(bottomNav.getAttribute('aria-hidden'), 'true');

  document.dispatchEvent(new browserWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(drawer.dataset.open, 'false');
  assert.equal(drawer.hasAttribute('inert'), true, 'the closed drawer must leave the focus order');
  assert.equal(bottomNav.hasAttribute('inert'), false);
  assert.equal(bottomNav.hasAttribute('aria-hidden'), false);
  assert.equal(document.activeElement, toggle, 'closing the drawer returns focus to More');
});

test('SIGNED_OUT on a direct Admin URL shows sign-in and hides all portal content', () => {
  const requestedUrl = new URL(browserWindow.location.href);
  requestedUrl.searchParams.set('page', 'admin');
  browserWindow.history.replaceState({}, '', `${requestedUrl.pathname}${requestedUrl.search}${requestedUrl.hash}`);
  assert.equal(new URL(browserWindow.location.href).searchParams.get('page'), 'admin');
  assert.equal(typeof authStateListener, 'function', 'the Supabase auth listener must be captured');

  authStateListener('SIGNED_OUT', null);

  const document = browserWindow.document;
  assert.equal(document.querySelector('#auth-view').hidden, false);
  assert.equal(document.querySelector('#login-form').hidden, false);
  assert.equal(document.querySelector('#portal-view').hidden, true);
  assert.equal(document.querySelector('#admin-page').hidden, true);
  assert.equal(document.querySelector('#admin-tools-view').hidden, true);
});
