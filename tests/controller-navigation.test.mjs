import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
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

const accountFixtures = [
  { id: 'fixture-wallet', kind: 'wallet' },
  { id: 'fixture-savings', kind: 'savings' }
];
const marketAssetFixture = { symbol: 'ORB', name: 'Orb Co-op', sector: 'Classroom', description: 'Synthetic test fixture' };
const marketQuoteFixture = { symbol: 'ORB', price_cents: 1200, scenario_label: 'Fixture quote', fixture_revision: 1 };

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
  if (queryFailureTable === table) return { data: null, error: new Error('fixture refresh unavailable') };
  if (table === 'members') return { data: { ...memberFixture, display_name: memberDisplayName }, error: null };
  if (table === 'clubs') return { data: { name: 'Fixture Club', trade_fee_bps: 50 }, error: null };
  if (table === 'accounts') return { data: accountFixtures, error: null };
  if (table === 'simulated_market_assets') return { data: [marketAssetFixture], error: null };
  if (table === 'simulated_market_quotes') return { data: [marketQuoteFixture], error: null };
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
let originalFormAddEventListener;
let queryFailureTable = null;
let memberDisplayName = memberFixture.display_name;
const financialRpcCalls = [];
const rpcResponses = [];
const rpcCallWaiters = [];
const submitHandlerPromises = new Map();

function notifyRpcCallWaiters() {
  for (let index = rpcCallWaiters.length - 1; index >= 0; index -= 1) {
    const waiter = rpcCallWaiters[index];
    if (financialRpcCalls.length > waiter.callIndex) {
      rpcCallWaiters.splice(index, 1);
      waiter.resolve(financialRpcCalls[waiter.callIndex]);
    }
  }
}

function waitForRpcCall(callIndex) {
  if (financialRpcCalls[callIndex]) return Promise.resolve(financialRpcCalls[callIndex]);
  return new Promise((resolve, reject) => {
    const waiter = {
      callIndex,
      resolve(call) {
        clearTimeout(timer);
        resolve(call);
      }
    };
    const timer = setTimeout(() => {
      const index = rpcCallWaiters.indexOf(waiter);
      if (index >= 0) rpcCallWaiters.splice(index, 1);
      reject(new Error(`Timed out waiting for financial RPC ${callIndex + 1}`));
    }, 3000);
    rpcCallWaiters.push(waiter);
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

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
    rpc(name, args) {
      if (!['rpc_transfer', 'rpc_move', 'rpc_trade'].includes(name)) {
        throw new Error('The member fixture must not call admin or proposal RPCs.');
      }
      financialRpcCalls.push({ name, args });
      notifyRpcCallWaiters();
      const response = rpcResponses.shift();
      try { return response ? response() : Promise.resolve({ data: null, error: null }); }
      catch (error) { return Promise.reject(error); }
    }
  };

  browserWindow = new Window({ url: baseUrl });
  originalFormAddEventListener = browserWindow.HTMLFormElement.prototype.addEventListener;
  browserWindow.HTMLFormElement.prototype.addEventListener = function (type, listener, options) {
    if (type !== 'submit' || typeof listener !== 'function') {
      return originalFormAddEventListener.call(this, type, listener, options);
    }
    const formId = this.id;
    const wrapped = function (event) {
      const result = listener.call(this, event);
      if (result && typeof result.then === 'function') {
        const pending = submitHandlerPromises.get(formId) || [];
        pending.push(result);
        submitHandlerPromises.set(formId, pending);
      }
      return result;
    };
    return originalFormAddEventListener.call(this, type, wrapped, options);
  };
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
  const { default: AuthenticatedApp } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
  browserWindow.document.body.innerHTML = render(AuthenticatedApp).body;
  await vite.ssrLoadModule(controllerModule);
});

beforeEach(() => {
  financialRpcCalls.length = 0;
  rpcResponses.length = 0;
  rpcCallWaiters.length = 0;
  queryFailureTable = null;
  memberDisplayName = memberFixture.display_name;
  browserWindow.sessionStorage.clear();
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  if (browserWindow && originalFormAddEventListener) {
    browserWindow.HTMLFormElement.prototype.addEventListener = originalFormAddEventListener;
  }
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

const financialActions = [
  {
    operation: 'transfer', formId: 'transfer-form', buttonId: 'transfer-button', messageId: 'transfer-message', rpcName: 'rpc_transfer',
    fill(document) {
      document.getElementById('recipient-id').value = 'bf000000-0000-4000-8000-000000000003';
      document.getElementById('transfer-amount').value = '12.87';
      document.getElementById('transfer-note').value = 'Private test note';
    }
  },
  {
    operation: 'move', formId: 'move-form', buttonId: 'move-button', messageId: 'move-message', rpcName: 'rpc_move',
    fill(document) {
      document.getElementById('move-direction').value = 'wallet_to_savings';
      document.getElementById('move-amount').value = '5.25';
    }
  },
  {
    operation: 'trade', formId: 'trade-form', buttonId: 'trade-button', messageId: 'trade-message', rpcName: 'rpc_trade',
    fill(document) {
      document.getElementById('trade-symbol').value = 'ORB';
      document.getElementById('trade-side').value = 'buy';
      document.getElementById('trade-shares').value = '3';
    }
  }
];

function submitFinancialForm(action) {
  const form = browserWindow.document.getElementById(action.formId);
  const previousCount = submitHandlerPromises.get(action.formId)?.length || 0;
  const event = new browserWindow.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  const current = submitHandlerPromises.get(action.formId) || [];
  assert.ok(current[previousCount], `the real ${action.operation} submit listener must run`);
  return { form, event, promise: current[previousCount] };
}

for (const action of financialActions) {
  test(`${action.operation} reuses the request ID after a rejected RPC and restores its form`, async () => {
    const document = browserWindow.document;
    action.fill(document);
    const balanceBefore = document.getElementById('wallet-balance').textContent;
    const firstResponse = deferred();
    rpcResponses.push(() => firstResponse.promise);
    const firstCallWait = waitForRpcCall(0);
    const firstSubmit = submitFinancialForm(action);
    const firstCall = await firstCallWait;
    assert.equal(firstCall.name, action.rpcName);
    firstResponse.reject(new Error('connection lost before confirmation'));
    const firstError = await firstSubmit.promise.then(() => null, (error) => error);
    const firstButtonRestored = !document.getElementById(action.buttonId).disabled;
    const firstMessage = document.getElementById(action.messageId).textContent;
    const balanceAfterFailure = document.getElementById('wallet-balance').textContent;

    rpcResponses.push(() => Promise.resolve({ data: null, error: null }));
    const retryCallWait = waitForRpcCall(1);
    const retrySubmit = submitFinancialForm(action);
    const retryCall = await retryCallWait;
    await retrySubmit.promise;

    assert.deepEqual({
      rejectedHandler: Boolean(firstError),
      buttonRestoredAfterFailure: firstButtonRestored,
      retryReusesRequestId: firstCall.args.p_request_id === retryCall.args.p_request_id,
      failureFeedbackExplainsUncertainty: /could not confirm|could not be confirmed|not confirmed/i.test(firstMessage),
      balanceUnchangedAfterFailure: balanceBefore === balanceAfterFailure,
      buttonRestoredAfterRetry: !document.getElementById(action.buttonId).disabled
    }, {
      rejectedHandler: false,
      buttonRestoredAfterFailure: true,
      retryReusesRequestId: true,
      failureFeedbackExplainsUncertainty: true,
      balanceUnchangedAfterFailure: true,
      buttonRestoredAfterRetry: true
    });
  });

  test(`${action.operation} ignores a second submit while the first RPC is pending`, async () => {
    const document = browserWindow.document;
    action.fill(document);
    const pendingResponse = deferred();
    rpcResponses.push(() => pendingResponse.promise);
    const firstCallWait = waitForRpcCall(0);
    const firstSubmit = submitFinancialForm(action);
    await firstCallWait;

    const secondSubmit = submitFinancialForm(action);
    await secondSubmit.promise;
    const callCountWhilePending = financialRpcCalls.length;
    pendingResponse.resolve({ data: null, error: null });
    await firstSubmit.promise;

    assert.equal(callCountWhilePending, 1, 'one in-flight financial action must not start a second RPC');
    assert.equal(financialRpcCalls.length, 1);
    assert.equal(document.getElementById(action.buttonId).disabled, false);
  });

  test(`${action.operation} fails closed when request-ID persistence is unavailable`, async () => {
    const document = browserWindow.document;
    const storage = browserWindow.sessionStorage;
    const originalSetItem = Object.getPrototypeOf(storage).setItem;
    Object.defineProperty(storage, 'setItem', {
      configurable: true,
      value() { throw new Error('session storage denied'); }
    });
    try {
      action.fill(document);
      const submit = submitFinancialForm(action);
      await submit.promise;

      assert.equal(financialRpcCalls.length, 0, 'a memory-only request ID must never reach a financial RPC');
      const message = document.getElementById(action.messageId).textContent;
      assert.match(message, /action was not sent/i);
      assert.doesNotMatch(message, /is unavailable/i, 'the registry does not identify which safety prerequisite failed');
      assert.equal(document.getElementById(action.buttonId).disabled, false);
    } finally {
      Object.defineProperty(storage, 'setItem', { configurable: true, writable: true, value: originalSetItem });
    }
  });

  test(`${action.operation} duplicate response refreshes member data before reporting success`, async () => {
    const document = browserWindow.document;
    action.fill(document);
    memberDisplayName = 'Server Refreshed Member';
    rpcResponses.push(() => Promise.resolve({ data: null, error: { message: 'duplicate_request' } }));
    const callWait = waitForRpcCall(0);
    const submit = submitFinancialForm(action);
    const call = await callWait;
    assert.equal(call.name, action.rpcName);
    await submit.promise;

    assert.equal(document.getElementById('member-name').textContent, 'Server Refreshed Member', 'duplicate handling must perform a server-backed reload');
    assert.match(document.getElementById(action.messageId).textContent, /already.*refreshed/i);
    assert.equal(document.getElementById(action.buttonId).disabled, false);
  });

  test(`${action.operation} duplicate response reports a failed refresh without claiming refreshed data`, async () => {
    const document = browserWindow.document;
    action.fill(document);
    const memberNameBeforeRefresh = document.getElementById('member-name').textContent;
    queryFailureTable = 'members';
    rpcResponses.push(() => Promise.resolve({ data: null, error: { message: 'duplicate_request' } }));
    const callWait = waitForRpcCall(0);
    const submit = submitFinancialForm(action);
    await callWait;
    await submit.promise;

    const message = document.getElementById(action.messageId).textContent;
    assert.match(message, /could not be refreshed|could not refresh|refresh failed/i);
    assert.doesNotMatch(message, /has been refreshed|were refreshed/i);
    assert.equal(document.getElementById('member-name').textContent, memberNameBeforeRefresh, 'a failed reload must preserve the last successfully loaded profile');
    assert.equal(document.getElementById(action.buttonId).disabled, false);
  });
}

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
