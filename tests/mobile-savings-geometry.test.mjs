import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'vite';
import {
  loadOnboardingState,
  ONBOARDING_LAST_PROFILE_KEY,
  ONBOARDING_SCHEMA_VERSION,
  ONBOARDING_STORAGE_KEY
} from '../src/features/onboarding/store.js';

let createPausedDocumentWaiter;
test('paused-document wait can be cancelled without leaving a listener', async () => {
  assert.equal(typeof createPausedDocumentWaiter, 'function', 'the pause waiter exposes a cancellation-safe helper');
  const listeners = new Set();
  const socketLike = {
    addEventListener(type, listener) { if (type === 'message') listeners.add(listener); },
    removeEventListener(type, listener) { if (type === 'message') listeners.delete(listener); }
  };
  const cancelled = createPausedDocumentWaiter(socketLike, 10000);
  assert.equal(listeners.size, 1, 'a pending pause wait registers one message listener');
  cancelled.cancel();
  assert.equal(await cancelled.promise, null, 'cancellation settles the pending wait without rejection');
  assert.equal(listeners.size, 0, 'cancellation detaches the message listener');

  const completed = createPausedDocumentWaiter(socketLike, 10000);
  const [listener] = listeners;
  listener({ data: JSON.stringify({ method: 'Fetch.requestPaused', params: { requestId: 'doc-1', resourceType: 'Document' } }) });
  assert.deepEqual(await completed.promise, { requestId: 'doc-1', resourceType: 'Document' });
  assert.equal(listeners.size, 0, 'a matching document request also detaches the message listener');
});

createPausedDocumentWaiter = (target, timeoutMs = 5000) => {
  let resolveWait;
  let timeout;
  let settled = false;
  const promise = new Promise((resolve) => { resolveWait = resolve; });
  const cleanup = () => {
    clearTimeout(timeout);
    target.removeEventListener('message', onMessage);
  };
  const finish = (params) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveWait(params);
  };
  const onMessage = (event) => {
    let message;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.method !== 'Fetch.requestPaused' || message.params?.resourceType !== 'Document') return;
    finish(message.params);
  };
  timeout = setTimeout(() => finish(null), timeoutMs);
  target.addEventListener('message', onMessage);
  return { promise, cancel: () => finish(null) };
};

let matchesExpectedOnboardingProfile;
test('profile readiness requires the expected profile and completion state', () => {
  assert.equal(typeof matchesExpectedOnboardingProfile, 'function', 'profile readiness has an explicit storage-state predicate');
  assert.equal(matchesExpectedOnboardingProfile(null, { status: 'loaded' }, false), false,
    'a populated store without the expected profile cannot pass');
  assert.equal(matchesExpectedOnboardingProfile({ completed: false }, { status: 'loaded' }, false), true);
  assert.equal(matchesExpectedOnboardingProfile({ completed: true }, { status: 'loaded' }, false), false);
  assert.equal(matchesExpectedOnboardingProfile({ completed: true }, { status: 'loaded' }, true), true);
  assert.equal(matchesExpectedOnboardingProfile(null, { status: 'empty' }, false), true,
    'a normalized empty store is a valid incomplete first run');
  assert.equal(matchesExpectedOnboardingProfile(null, { status: 'unavailable' }, false), true,
    'blocked storage remains tolerated for incomplete setup');
  assert.equal(matchesExpectedOnboardingProfile(null, { status: 'invalid' }, false), false,
    'invalid readable data is not treated as an empty first run');
  assert.equal(matchesExpectedOnboardingProfile(null, { status: 'unavailable' }, true), false,
    'a completed-state assertion cannot pass when storage is unreadable');
});

matchesExpectedOnboardingProfile = (profile, { status } = {}, expectedCompleted) => {
  if (status === 'empty' || status === 'unavailable') return !expectedCompleted && !profile;
  if (status !== 'loaded' || !profile) return false;
  return profile?.completed === expectedCompleted;
};

let readOnboardingReadinessState;
let findDiagnosticProfile;
let reloadTraceProfileLookupSource;
readOnboardingReadinessState = (storageOrGetter, onboardingKey, lastProfileKey, schemaVersion) => {
  let storage;
  let raw;
  try {
    storage = typeof storageOrGetter === 'function' ? storageOrGetter() : storageOrGetter;
    raw = storage.getItem(onboardingKey);
  }
  catch { return { status: 'unavailable', profiles: [] }; }
  if (raw === null || !String(raw).trim()) return { status: 'empty', profiles: [] };

  let parsed;
  try { parsed = JSON.parse(String(raw)); }
  catch { return { status: 'invalid', profiles: [] }; }
  const isRecord = Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed);
  if (!Array.isArray(parsed)
    && (!isRecord || (parsed.version !== schemaVersion && parsed.schemaVersion !== schemaVersion))) {
    return { status: 'invalid', profiles: [] };
  }
  try { storage.getItem(lastProfileKey); }
  catch { return { status: 'invalid', profiles: [] }; }

  const candidates = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.profiles) ? parsed.profiles : []);
  const reservedIds = new Set([
    'test-student', 'test-admin', 'demo-student', 'demo-admin',
    'sample-jordan', 'sample-riley', 'sample-casey'
  ]);
  const seenIds = new Set();
  const profiles = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || typeof candidate.alias !== 'string') continue;
    const id = String(candidate.id ?? '').trim().slice(0, 100);
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || reservedIds.has(id) || id.startsWith('sample-') || seenIds.has(id)) continue;
    seenIds.add(id);
    const alias = candidate.alias.trim().slice(0, 24).trim();
    profiles.push({ id, completed: Boolean(candidate.completed && alias) });
    if (profiles.length >= 12) break;
  }
  return { status: profiles.length ? 'loaded' : 'empty', profiles };
};

test('readiness preserves normalized empty, loaded, invalid, and unavailable store states', () => {
  assert.equal(typeof readOnboardingReadinessState, 'function', 'readiness has a store-contract reader');
  const memoryStorage = (items, blockedKeys = []) => ({
    getItem(key) {
      if (blockedKeys.includes(key)) throw new Error('storage blocked');
      return items.has(key) ? items.get(key) : null;
    }
  });

  const serializedEmpty = memoryStorage(new Map([
    [ONBOARDING_STORAGE_KEY, JSON.stringify({ version: 1, profiles: [] })]
  ]));
  assert.equal(loadOnboardingState(serializedEmpty).status, 'empty');
  const emptyState = readOnboardingReadinessState(
    serializedEmpty, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(emptyState.status, 'empty', 'a valid serialized empty profile list remains a first-run state');
  assert.deepEqual(emptyState.profiles, []);
  assert.equal(matchesExpectedOnboardingProfile(null, emptyState, false), true);
  const emptyStateFromStorageGetter = readOnboardingReadinessState(
    () => serializedEmpty, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(emptyStateFromStorageGetter.status, 'empty', 'the deferred localStorage provider is resolved inside the reader');
  const unavailableStateFromStorageGetter = readOnboardingReadinessState(
    () => { throw new Error('storage property blocked'); }, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY,
    ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(unavailableStateFromStorageGetter.status, 'unavailable', 'a throwing localStorage property getter is classified as unavailable');
  assert.equal(matchesExpectedOnboardingProfile(null, unavailableStateFromStorageGetter, false), true);

  const populated = memoryStorage(new Map([
    [ONBOARDING_STORAGE_KEY, JSON.stringify({
      version: 1,
      profiles: [{ id: 'practice-sample-jordan', alias: 'Jordan', completed: false }]
    })]
  ]));
  assert.equal(loadOnboardingState(populated).status, 'loaded');
  const populatedState = readOnboardingReadinessState(
    populated, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(populatedState.status, 'loaded');
  assert.equal(matchesExpectedOnboardingProfile(null, populatedState, false), false,
    'a populated store missing the expected profile cannot pass readiness');

  const malformed = memoryStorage(new Map([[ONBOARDING_STORAGE_KEY, 'not JSON']]));
  assert.equal(loadOnboardingState(malformed).status, 'invalid');
  const invalidState = readOnboardingReadinessState(
    malformed, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(invalidState.status, 'invalid');
  assert.equal(matchesExpectedOnboardingProfile(null, invalidState, false), false,
    'malformed readable storage is not treated as an empty first run');

  const unavailable = memoryStorage(new Map(), [ONBOARDING_STORAGE_KEY]);
  assert.equal(loadOnboardingState(unavailable).status, 'invalid', 'the store classifies a thrown key read as invalid');
  assert.equal(loadOnboardingState({}).status, 'unavailable', 'the store reserves unavailable for a missing storage backend');
  const unavailableState = readOnboardingReadinessState(
    unavailable, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  assert.equal(unavailableState.status, 'unavailable');
  assert.equal(matchesExpectedOnboardingProfile(null, unavailableState, false), true,
    'incomplete setup remains supported when storage is deliberately blocked');
  assert.equal(matchesExpectedOnboardingProfile(null, unavailableState, true), false);

  const completedStore = memoryStorage(new Map([
    [ONBOARDING_STORAGE_KEY, JSON.stringify({
      version: 1,
      profiles: [{ id: 'practice-test-student', alias: 'Maya', completed: true }]
    })]
  ]));
  const completedState = readOnboardingReadinessState(
    completedStore, ONBOARDING_STORAGE_KEY, ONBOARDING_LAST_PROFILE_KEY, ONBOARDING_SCHEMA_VERSION
  );
  const completedProfile = completedState.profiles.find(({ id }) => id === 'practice-test-student');
  assert.equal(matchesExpectedOnboardingProfile(completedProfile, completedState, true), true);
  assert.equal(matchesExpectedOnboardingProfile(completedProfile, completedState, false), false);
});

test('reload trace profile lookup tolerates null and malformed onboarding data', () => {
  const inlineTraceLookup = new Function('onboarding', 'memberId', `return ${reloadTraceProfileLookupSource};`);
  assert.equal(inlineTraceLookup(null, 'test-student'), null);
  assert.equal(inlineTraceLookup({ profiles: null }, 'test-student'), null);
  assert.equal(inlineTraceLookup({ profiles: { id: 'practice-test-student' } }, 'test-student'), null);
  assert.equal(inlineTraceLookup({ profiles: [null] }, 'test-student'), null);
});

test('failure diagnostics tolerate null and malformed onboarding profile records', () => {
  assert.equal(typeof findDiagnosticProfile, 'function', 'diagnostic profile lookup is defensive');
  assert.equal(findDiagnosticProfile(null, 'test-student'), null);
  assert.equal(findDiagnosticProfile({ profiles: null }, 'test-student'), null);
  const expected = { id: 'practice-test-student', completed: true };
  assert.equal(findDiagnosticProfile({ profiles: [null, expected] }, 'test-student'), expected);
});

findDiagnosticProfile = (onboarding, memberId) => {
  if (!Array.isArray(onboarding?.profiles)) return null;
  const expectedId = `practice-${memberId}`;
  return onboarding.profiles.find((item) => item?.id === expectedId) ?? null;
};
reloadTraceProfileLookupSource = `(${findDiagnosticProfile.toString()})(onboarding, memberId)`;

function findChromium() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.CHROMIUM_BIN,
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable'
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.includes('/') && spawnSync('test', ['-x', candidate]).status === 0) return candidate;
    const result = spawnSync('which', [candidate], { encoding: 'utf8' });
    if (result.status === 0) return result.stdout.trim();
  }

  return null;
}

function waitForDevTools(browser) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Chromium did not expose DevTools: ${output}`)), 30000);
    browser.stderr.setEncoding('utf8');
    browser.stderr.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (!match) return;
      clearTimeout(timeout);
      resolve(match[1]);
    });
    browser.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    browser.once('exit', (code, signal) => {
      clearTimeout(timeout);
      reject(new Error(`Chromium exited before DevTools started (${code ?? signal})`));
    });
  });
}

function browserHasExited(browser) {
  return !browser || browser.exitCode !== null || browser.signalCode !== null;
}

function signalBrowser(browser, signal) {
  if (!browser.pid || process.platform === 'win32') {
    browser.kill(signal);
    return;
  }

  try {
    process.kill(-browser.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

function waitForBrowserExit(browser, timeoutMs) {
  if (browserHasExited(browser)) return Promise.resolve(true);

  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timeout);
      resolve(true);
    };
    const timeout = setTimeout(() => {
      browser.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    browser.once('exit', onExit);
  });
}

async function waitForBrowserGroupExit(browser, timeoutMs) {
  if (process.platform === 'win32' || !browser.pid) return true;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(-browser.pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return true;
      throw error;
    }
    await delay(25);
  }

  return false;
}

async function stopBrowser(browser) {
  if (!browser) return;

  if (process.platform === 'win32') {
    // ChildProcess.kill targets only the leader on Windows; Chromium browser tests are skipped there.
    if (browserHasExited(browser)) return;
    signalBrowser(browser, 'SIGTERM');
    if (!await waitForBrowserExit(browser, 1000)) signalBrowser(browser, 'SIGKILL');
    if (!await waitForBrowserExit(browser, 1000)) throw new Error('Chromium did not exit after SIGKILL');
    return;
  }

  if (!browser.pid) return;
  signalBrowser(browser, 'SIGTERM');
  const [browserExitedGracefully, groupExitedGracefully] = await Promise.all([
    waitForBrowserExit(browser, 1000),
    waitForBrowserGroupExit(browser, 1000)
  ]);
  if (!browserExitedGracefully || !groupExitedGracefully) signalBrowser(browser, 'SIGKILL');
  if (!await waitForBrowserExit(browser, 1000)) throw new Error('Chromium did not exit after SIGKILL');
  if (!await waitForBrowserGroupExit(browser, 1000)) throw new Error('Chromium process group did not exit after SIGKILL');
}

async function runTestTeardown(cleanupSteps, primaryError) {
  const cleanupErrors = [];
  for (const cleanupStep of cleanupSteps) {
    try {
      await cleanupStep();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }

  if (primaryError) {
    if (cleanupErrors.length) {
      throw new AggregateError(
        [primaryError, ...cleanupErrors],
        'The browser regression and one or more teardown steps failed.',
        { cause: primaryError }
      );
    }
    throw primaryError;
  }

  if (cleanupErrors.length) {
    throw new AggregateError(cleanupErrors, 'One or more browser test teardown steps failed.', {
      cause: cleanupErrors[0]
    });
  }
}

test('teardown runs every cleanup step and retains the primary failure', async () => {
  const primaryError = new Error('browser assertion failed');
  const browserCleanupError = new Error('browser shutdown failed');
  const profileCleanupError = new Error('profile removal failed');
  const completed = [];

  await assert.rejects(runTestTeardown([
    async () => { completed.push('browser'); throw browserCleanupError; },
    async () => { completed.push('server'); },
    async () => { completed.push('profile'); throw profileCleanupError; }
  ], primaryError), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, primaryError);
    assert.deepEqual(error.errors, [primaryError, browserCleanupError, profileCleanupError]);
    return true;
  });
  assert.deepEqual(completed, ['browser', 'server', 'profile']);
});

test('browser shutdown stops descendant processes before removing the profile', { skip: process.platform === 'win32', timeout: 5000 }, async () => {
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-browser-shutdown-'));
  const heartbeatPath = join(profileDir, 'heartbeat');
  const workerScript = `const fs = require('node:fs'); let count = 0; setInterval(() => fs.writeFileSync(process.argv[1], String(++count)), 20);`;
  const browserScript = `const { spawn } = require('node:child_process'); process.on('SIGTERM', () => {}); spawn(process.execPath, ['-e', ${JSON.stringify(workerScript)}, process.argv[1]], { stdio: 'ignore' }); setInterval(() => {}, 1000);`;
  const browser = spawn(process.execPath, ['-e', browserScript, heartbeatPath], { stdio: 'ignore', detached: true });
  let primaryError;

  try {
    let initialHeartbeat;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        initialHeartbeat = await readFile(heartbeatPath, 'utf8');
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await delay(20);
      }
    }
    assert.ok(initialHeartbeat, 'a Chromium descendant writes into its temporary profile');

    await stopBrowser(browser);
    const heartbeatAfterShutdown = await readFile(heartbeatPath, 'utf8');
    await delay(80);
    assert.equal(await readFile(heartbeatPath, 'utf8'), heartbeatAfterShutdown, 'all profile writers stop before cleanup begins');
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => stopBrowser(browser),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});

test('browser shutdown stops descendants after the parent exits', { skip: process.platform === 'win32', timeout: 5000 }, async () => {
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-browser-parent-exit-'));
  const heartbeatPath = join(profileDir, 'heartbeat');
  const signalMarkerPath = join(profileDir, 'term-signal');
  const workerScript = `const fs = require('node:fs'); process.on('SIGTERM', () => { fs.writeFileSync(process.argv[2], 'received'); process.exit(0); }); let count = 0; setInterval(() => fs.writeFileSync(process.argv[1], String(++count)), 20);`;
  const browserScript = `const { spawn } = require('node:child_process'); spawn(process.execPath, ['-e', ${JSON.stringify(workerScript)}, process.argv[1], process.argv[2]], { stdio: 'ignore' }); setTimeout(() => process.exit(0), 100);`;
  const browser = spawn(process.execPath, ['-e', browserScript, heartbeatPath, signalMarkerPath], { stdio: 'ignore', detached: true });
  let primaryError;

  try {
    assert.equal(await waitForBrowserExit(browser, 1000), true, 'the browser parent exits before teardown starts');

    let initialHeartbeat;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        initialHeartbeat = await readFile(heartbeatPath, 'utf8');
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await delay(20);
      }
    }
    assert.ok(initialHeartbeat, 'the browser descendant continues writing after its parent exits');

    await stopBrowser(browser);
    let signalReceived = false;
    try {
      signalReceived = (await readFile(signalMarkerPath, 'utf8')) === 'received';
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    assert.equal(signalReceived, true, 'the surviving descendant receives SIGTERM before forced termination');

    const heartbeatAfterShutdown = await readFile(heartbeatPath, 'utf8');
    await delay(80);
    assert.equal(await readFile(heartbeatPath, 'utf8'), heartbeatAfterShutdown, 'all profile writers stop before cleanup begins');
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => stopBrowser(browser),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});

test('waits for Chromium DevTools to appear after a 12-second startup delay', { timeout: 30000 }, async () => {
  const browser = spawn(process.execPath, [
    '-e',
    "setTimeout(() => process.stderr.write('DevTools listening on ws://127.0.0.1:9222/devtools/browser/slow-start\\n'), 12200)"
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  try {
    assert.equal(
      await waitForDevTools(browser),
      'ws://127.0.0.1:9222/devtools/browser/slow-start'
    );
  } finally {
    if (browser.exitCode === null && browser.signalCode === null) {
      browser.kill('SIGKILL');
      await new Promise((resolve) => browser.once('exit', resolve));
    }
  }
});

const transientDevToolsNetworkCodes = new Set([
  'ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH',
  'ENETUNREACH', 'ETIMEDOUT', 'EAI_AGAIN', 'EADDRNOTAVAIL',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'
]);

function isTransientDevToolsNetworkError(error) {
  for (let cause = error; cause; cause = cause.cause) {
    if (transientDevToolsNetworkCodes.has(cause.code)) return true;
  }
  return false;
}

const DEVTOOLS_TARGET_REQUEST_TIMEOUT_MS = 1000;

async function connectToPage(browserEndpoint, timeoutMs = 5000) {
  const { port } = new URL(browserEndpoint);
  const deadline = Date.now() + timeoutMs;
  let pageTarget;
  while (Date.now() < deadline) {
    const remainingMs = Math.max(1, deadline - Date.now());
    const requestTimeoutMs = Math.min(remainingMs, DEVTOOLS_TARGET_REQUEST_TIMEOUT_MS);
    let targets;
    try {
      const targetsResponse = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
      assert.equal(targetsResponse.ok, true, 'Chromium DevTools target list is available');
      targets = await targetsResponse.json();
    } catch (error) {
      const retryable = error.name === 'TimeoutError' || isTransientDevToolsNetworkError(error);
      if (!retryable || Date.now() >= deadline) throw error;
      await delay(Math.min(50, deadline - Date.now()));
      continue;
    }
    pageTarget = targets.find((target) => target.type === 'page');
    if (pageTarget?.webSocketDebuggerUrl) break;
    if (Date.now() < deadline) await delay(50);
  }
  assert.ok(pageTarget?.webSocketDebuggerUrl, `Chromium opened a page target within ${timeoutMs}ms`);

  const socketOpenTimeoutMessage = `Chromium DevTools WebSocket did not open within ${timeoutMs}ms readiness deadline`;
  if (Date.now() >= deadline) throw new Error(socketOpenTimeoutMessage);
  const socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  let socketOpenTimeout;
  let onSocketOpen;
  let onSocketError;
  try {
    await new Promise((resolve, reject) => {
      onSocketOpen = resolve;
      onSocketError = reject;
      socket.addEventListener('open', onSocketOpen, { once: true });
      socket.addEventListener('error', onSocketError, { once: true });
      socketOpenTimeout = setTimeout(
        () => reject(new Error(socketOpenTimeoutMessage)),
        Math.max(0, deadline - Date.now())
      );
    });
  } catch (error) {
    socket.close();
    throw error;
  } finally {
    clearTimeout(socketOpenTimeout);
    if (onSocketOpen) socket.removeEventListener('open', onSocketOpen);
    if (onSocketError) socket.removeEventListener('error', onSocketError);
  }

  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

  return { socket, send };
}

test('connectToPage waits until a page target appears in the DevTools target list', async () => {
  let targetRequests = 0;
  let port;
  const server = createHttpServer((_request, response) => {
    targetRequests += 1;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(targetRequests === 1 ? [] : [{
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/fixture`
    }]));
  });
  server.on('upgrade', (request, socket) => {
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      ''
    ].join('\r\n'));
    socket.on('data', () => socket.end(Buffer.from([0x88, 0x00])));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;

  try {
    const { socket } = await connectToPage(`ws://127.0.0.1:${port}/devtools/browser/fixture`);
    const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
    socket.close();
    await closed;
    assert.equal(targetRequests, 2, 'connectToPage should retry until Chromium opens a page target');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('connectToPage retries a transient target-list network failure', { timeout: 3000 }, async () => {
  let targetRequests = 0;
  let port;
  const server = createHttpServer((request, response) => {
    targetRequests += 1;
    if (targetRequests === 1) {
      request.socket.destroy();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify([{
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/recovered`
    }]));
  });
  server.on('upgrade', (request, socket) => {
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      ''
    ].join('\r\n'));
    socket.on('data', () => socket.end(Buffer.from([0x88, 0x00])));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
  let socket;

  try {
    ({ socket } = await connectToPage(`ws://127.0.0.1:${port}/devtools/browser/retry`, 1000));
    assert.equal(targetRequests, 2, 'connectToPage should retry after the connection reset');
  } finally {
    socket?.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('connectToPage retries a stalled target-list response body within its readiness deadline', { timeout: 5000 }, async () => {
  let targetRequests = 0;
  let port;
  let delayedBody;
  const server = createHttpServer((_request, response) => {
    targetRequests += 1;
    if (targetRequests === 1) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.flushHeaders();
      delayedBody = setTimeout(() => response.end('[]'), 1300);
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify([{
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/after-body-timeout`
    }]));
  });
  server.on('upgrade', (request, socket) => {
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      ''
    ].join('\r\n'));
    socket.on('data', () => socket.end(Buffer.from([0x88, 0x00])));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
  let socket;

  try {
    ({ socket } = await connectToPage(`ws://127.0.0.1:${port}/devtools/browser/stalled-body-then-ready`, 2500));
    assert.equal(targetRequests, 2, 'connectToPage should retry after a target-list response body times out');
  } finally {
    clearTimeout(delayedBody);
    socket?.close();
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('connectToPage retries a stalled target-list request while readiness time remains', { timeout: 4000 }, async () => {
  let targetRequests = 0;
  let port;
  const server = createHttpServer((_request, response) => {
    targetRequests += 1;
    if (targetRequests === 1) return;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify([{
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/after-timeout`
    }]));
  });
  server.on('upgrade', (request, socket) => {
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      ''
    ].join('\r\n'));
    socket.on('data', () => socket.end(Buffer.from([0x88, 0x00])));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
  let socket;

  try {
    ({ socket } = await connectToPage(`ws://127.0.0.1:${port}/devtools/browser/stalled-then-ready`, 1500));
    assert.equal(targetRequests, 2, 'connectToPage should retry after one target-list request times out');
  } finally {
    socket?.close();
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('connectToPage aborts a target-list request that exceeds its readiness deadline', { timeout: 3000 }, async () => {
  let requestSeen = false;
  const server = createHttpServer(() => { requestSeen = true; });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  let attempt;

  try {
    attempt = connectToPage(`ws://127.0.0.1:${port}/devtools/browser/stalled`, 100).then(
      () => ({ status: 'connected' }),
      (error) => ({ status: 'rejected', error })
    );
    const result = await Promise.race([
      attempt,
      delay(500).then(() => ({ status: 'pending' }))
    ]);
    assert.equal(requestSeen, true, 'connectToPage requested the DevTools target list');
    assert.equal(result.status, 'rejected', 'a stalled target-list request is bounded by the readiness deadline');
    assert.equal(result.error.name, 'TimeoutError');
  } finally {
    server.closeAllConnections();
    if (attempt) await attempt;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('connectToPage bounds the DevTools WebSocket handshake by the readiness deadline', { timeout: 4000 }, async () => {
  let port;
  let upgradeSeen = false;
  let stalledSocket;
  const server = createHttpServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify([{
      type: 'page',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/stalled-handshake`
    }]));
  });
  server.on('upgrade', (_request, socket) => {
    upgradeSeen = true;
    stalledSocket = socket;
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
  let attempt;

  try {
    attempt = connectToPage(`ws://127.0.0.1:${port}/devtools/browser/stalled-handshake`, 250).then(
      () => ({ status: 'connected' }),
      (error) => ({ status: 'rejected', error })
    );
    const result = await Promise.race([
      attempt,
      delay(1000).then(() => ({ status: 'pending' }))
    ]);
    assert.equal(upgradeSeen, true, 'connectToPage reached the listed page target');
    assert.equal(result.status, 'rejected', 'a stalled WebSocket handshake is bounded by the readiness deadline');
    assert.match(result.error.message, /readiness deadline/i);
    const clientShutdownObserved = await Promise.race([
      new Promise((resolve) => {
        if (stalledSocket?.readableEnded) resolve(true);
        else stalledSocket?.once('end', () => resolve(true));
      }),
      delay(250).then(() => false)
    ]);
    assert.equal(clientShutdownObserved, true, 'the server observes the client closing its stalled handshake before forced test cleanup');
  } finally {
    stalledSocket?.destroy();
    server.closeAllConnections();
    if (attempt) await attempt;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

async function evaluate(send, expression) {
  const response = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text || 'Browser evaluation failed');
  }
  return response.result.value;
}

const NAVIGATION_RACE_MESSAGES = [
  'Inspected target navigated or closed',
  'Execution context was destroyed',
  'Cannot find context with specified id'
];

function isNavigationRaceError(error) {
  const message = String(error?.message ?? '');
  return NAVIGATION_RACE_MESSAGES.some((expected) => message.includes(expected));
}

// Readiness polls deliberately run while Chrome replaces a document after reload.
// A Runtime.evaluate issued across that boundary is rejected even though the next
// document is still loading normally, so retry only that navigation race inside
// the caller's existing attempt budget. Product/runtime failures still throw.
async function pollUntil(send, expression, description, predicate = Boolean, {
  attempts = 160,
  intervalMs = 50
} = {}) {
  let value;
  let navigationError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      value = await evaluate(send, expression);
      navigationError = null;
    } catch (error) {
      if (!isNavigationRaceError(error)) throw error;
      navigationError = error;
      if (attempt + 1 < attempts) await delay(intervalMs);
      continue;
    }
    if (predicate(value)) return value;
    if (attempt + 1 < attempts) await delay(intervalMs);
  }
  if (navigationError) {
    throw new Error(`${description}; the document did not settle after navigation: ${navigationError.message}`);
  }
  assert.fail(`${description}; last value was ${JSON.stringify(value)}`);
}

test('readiness polling retries across a document navigation race', async () => {
  let calls = 0;
  const send = async () => {
    calls += 1;
    if (calls === 1) throw new Error('Inspected target navigated or closed');
    return { result: { value: calls < 3 ? 'loading' : 'ready' } };
  };
  assert.equal(
    await pollUntil(send, 'ignored', 'the new document should hydrate', (value) => value === 'ready',
      { attempts: 5, intervalMs: 0 }),
    'ready'
  );
  assert.equal(calls, 3, 'the previous document rejection is retried instead of failing the test');
});

test('readiness polling preserves real evaluation failures', async () => {
  const send = async () => {
    throw new Error('ReferenceError: brokenProductState is not defined');
  };
  await assert.rejects(
    () => pollUntil(send, 'ignored', 'the new document should hydrate', Boolean,
      { attempts: 2, intervalMs: 0 }),
    /brokenProductState/
  );
});

test('readiness polling reports a document that never settles', async () => {
  const send = async () => {
    throw new Error('Execution context was destroyed');
  };
  await assert.rejects(
    () => pollUntil(send, 'ignored', 'the new document should hydrate', Boolean,
      { attempts: 3, intervalMs: 0 }),
    /did not settle after navigation/
  );
});

async function revealOverviewSimulator(send) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const state = await evaluate(send, `(() => {
      const simulator = document.querySelector('#overview-simulator');
      return {
        visible: Boolean(simulator && !simulator.hidden && getComputedStyle(simulator).display !== 'none'),
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null
      };
    })()`);
    if (state.visible) return;
    if (state.stage === 'personalization') {
      await evaluate(send, `(() => {
        const field = document.querySelector('#onboarding-alias');
        if (field && !field.value.trim()) {
          field.value = 'Practice student';
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
        }
        document.querySelector('#onboarding-continue')?.click();
        return true;
      })()`);
    } else if (state.stage === 'welcome' || state.stage === 'goals' || state.stage === 'preferences') {
      await evaluate(send, `document.querySelector('#onboarding-continue')?.click(); true`);
    } else if (state.stage === 'review') {
      await evaluate(send, `document.querySelector('#onboarding-finish')?.click(); true`);
    } else if (state.stage === 'complete') {
      await evaluate(send, `document.querySelector('#onboarding-go-to-overview')?.click(); true`);
    }
    await delay(50);
  }
  throw new Error('Completing the five-stage onboarding flow did not reveal the Overview simulator.');
}

function scrollIntoViewAndWaitExpression(selector) {
  return `(async () => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target) throw new Error('Cannot scroll to missing element: ' + ${JSON.stringify(selector)});
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    let previousScrollY = scrollY;
    let stableFrames = 0;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await new Promise(requestAnimationFrame);
      const currentScrollY = scrollY;
      stableFrames = Math.abs(currentScrollY - previousScrollY) < 1 ? stableFrames + 1 : 0;
      previousScrollY = currentScrollY;
      if (stableFrames >= 4) return;
    }
    throw new Error('Document scrolling did not settle before geometry measurement');
  })()`;
}

const geometryExpression = `(() => {
  const button = document.querySelector('#savings-goal-submit').getBoundingClientRect();
  const nav = document.querySelector('.mobile-bottom-nav').getBoundingClientRect();
  return {
    warningVisible: !document.querySelector('#demo-storage-status').hidden,
    buttonBottom: button.bottom,
    navTop: nav.top,
    clearance: nav.top - button.bottom,
    viewport: { width: innerWidth, height: innerHeight }
  };
})()`;

test('budget-stress jump keeps the monthly-bills slider clear of fixed mobile navigation', { timeout: 60000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Chromium descendant cleanup uses POSIX process groups; this live browser regression is POSIX-only.');
    return;
  }

  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('Install Chromium or set CHROME_BIN to run the browser geometry regression.');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-mobile-budget-stress-'));
  let browser;
  let socket;
  let primaryError;

  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(chromiumPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

    const endpoint = await waitForDevTools(browser);
    const page = await connectToPage(endpoint);
    socket = page.socket;
    const { send } = page;

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await send('Page.navigate', {
      url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=overview`
    });

    let ready = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      ready = await evaluate(send, `Boolean(document.querySelector('#budget-stress-title')
        && document.querySelector('#budget-stress-bills')
        && document.querySelector('.mobile-bottom-nav')
        && !document.querySelector('#overview-page').hidden
        && document.querySelector('#portal-status')?.textContent.startsWith('LOCAL LEARNING SIMULATION · BROWSER ONLY ·')
        && document.querySelector('#budget-stress-results-title')
        && innerWidth === 390 && innerHeight === 844)`);
      if (ready) break;
      await delay(50);
    }
    const readiness = await evaluate(send, `(() => {
      const q = (selector) => document.querySelector(selector);
      return {
        overviewVisible: Boolean(q('#overview-page') && !q('#overview-page').hidden),
        cashCushionCardAttached: Boolean(q('#overview-page')?.querySelector('.cash-cushion-card')),
        budgetStressReady: Boolean(q('#budget-stress-results-title')),
        viewport: [innerWidth, innerHeight],
        startupError: q('#startup-status')?.textContent ?? null
      };
    })()`);
    assert.equal(readiness.cashCushionCardAttached, true, `Overview keeps its dynamic cash-cushion card after collapsing the economy section; readiness=${JSON.stringify(readiness)}`);
    assert.equal(ready, true, `Overview and its budget controls initialize at the requested mobile viewport; readiness=${JSON.stringify(readiness)}`);
    await revealOverviewSimulator(send);

    let previousLayout = null;
    let stableLayoutSamples = 0;
    let layout;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      layout = await evaluate(send, `(() => {
        const title = document.querySelector('#budget-stress-title').getBoundingClientRect();
        return { titleDocumentTop: title.top + scrollY, documentHeight: document.documentElement.scrollHeight };
      })()`);
      if (previousLayout
        && Math.abs(layout.titleDocumentTop - previousLayout.titleDocumentTop) < 1
        && layout.documentHeight === previousLayout.documentHeight) {
        stableLayoutSamples += 1;
      } else {
        stableLayoutSamples = 0;
      }
      if (stableLayoutSamples >= 4) break;
      previousLayout = layout;
      await delay(50);
    }
    assert.ok(stableLayoutSamples >= 4, `Overview layout should settle before the jump; got ${JSON.stringify(layout)}`);

    await evaluate(send, `window.__budgetStressScrollEnded = false;
      document.addEventListener('scrollend', () => { window.__budgetStressScrollEnded = true; }, { once: true });
      document.querySelector('nav[aria-label="Overview sections"] a[href="#budget-stress-title"]').click(); true`);
    let geometry;
    let previousScrollY = null;
    let stableSamples = 0;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      geometry = await evaluate(send, `(() => {
        const title = document.querySelector('#budget-stress-title').getBoundingClientRect();
        const slider = document.querySelector('#budget-stress-bills').getBoundingClientRect();
        const nav = document.querySelector('.mobile-bottom-nav').getBoundingClientRect();
        const hit = document.elementFromPoint(slider.left + slider.width / 2, slider.top + slider.height / 2);
        return {
          hash: location.hash,
          scrollY,
          scrollEnded: window.__budgetStressScrollEnded,
          scrollEndSupported: 'onscrollend' in document,
          titleTop: title.top,
          titleDocumentTop: title.top + scrollY,
          documentHeight: document.documentElement.scrollHeight,
          viewportHeight: innerHeight,
          sliderBottom: slider.bottom,
          navTop: nav.top,
          clearance: nav.top - slider.bottom,
          sliderOwnsHit: hit?.closest('input')?.id === 'budget-stress-bills'
        };
      })()`);
      if (geometry.hash === '#budget-stress-title' && previousScrollY !== null && Math.abs(geometry.scrollY - previousScrollY) < 1) {
        stableSamples += 1;
      } else {
        stableSamples = 0;
      }
      if (geometry.hash === '#budget-stress-title'
        && (geometry.scrollEnded || (!geometry.scrollEndSupported && stableSamples >= 10))) break;
      previousScrollY = geometry.scrollY;
      await delay(50);
    }

    assert.equal(geometry.hash, '#budget-stress-title', 'the section jump reaches its target');
    assert.ok(geometry.clearance >= 8, `the monthly-bills slider should clear the fixed nav by 8px; got ${JSON.stringify(geometry)}`);
    assert.equal(geometry.sliderOwnsHit, true, `the slider should receive touch input after the jump; got ${JSON.stringify(geometry)}`);
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => socket?.close(),
      () => stopBrowser(browser),
      () => vite.close(),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});

test('mobile Savings submit clears the fixed nav in normal and memory-only storage states', { timeout: 60000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Chromium descendant cleanup uses POSIX process groups; this live browser regression is POSIX-only.');
    return;
  }

  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('Install Chromium or set CHROME_BIN to run the browser geometry regression.');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-mobile-savings-'));
  let browser;
  let socket;
  let primaryError;

  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(chromiumPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32' });

    const endpoint = await waitForDevTools(browser);
    const page = await connectToPage(endpoint);
    socket = page.socket;
    const { send } = page;

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await send('Page.navigate', {
      url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=overview`
    });
    await revealOverviewSimulator(send);
    await send('Page.navigate', {
      url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=savings`
    });

    let ready = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      ready = await evaluate(send, `Boolean(document.querySelector('#savings-goal-submit')) && !document.querySelector('#savings-page').hidden && document.querySelector('#portal-status').textContent.includes('LOCAL LEARNING SIMULATION') && innerWidth === 390 && innerHeight === 844`);
      if (ready) break;
      await delay(50);
    }
    assert.equal(ready, true, 'Savings page and controller initialize at the requested mobile viewport');

    // A fresh profile shows the one-time first-run hint above the portal; dismiss it
    // so the measurements reflect the stable app layout rather than the transient tip.
    await evaluate(send, `document.querySelector('#first-run-hint button')?.click()`);

    await evaluate(send, scrollIntoViewAndWaitExpression('#savings-goal-submit'));
    const normal = await evaluate(send, geometryExpression);
    assert.equal(normal.warningVisible, false, 'normal storage keeps the fallback warning hidden');
    assert.ok(normal.clearance >= 8, `normal storage should leave 8px clearance; got ${JSON.stringify(normal)}`);

    const fallback = await evaluate(send, `(async () => {
      const originalSetItemDescriptor = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem');
      let result;
      try {
        Object.defineProperty(Storage.prototype, 'setItem', {
          configurable: true,
          value() { throw new DOMException('Simulated storage failure', 'QuotaExceededError'); }
        });
        document.querySelector('#savings-goal-name').value = 'Temporary QA goal';
        document.querySelector('#savings-goal-target').value = '25.00';
        document.querySelector('#savings-goal-form').requestSubmit();
        // Let the portal page-in transition finish so the geometry is measured at rest.
        await Promise.all(document.querySelector('#savings-page')
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => {})));
        await ${scrollIntoViewAndWaitExpression('#savings-goal-submit')};
        const button = document.querySelector('#savings-goal-submit').getBoundingClientRect();
        const nav = document.querySelector('.mobile-bottom-nav').getBoundingClientRect();
        const warning = document.querySelector('#demo-storage-status').getBoundingClientRect();
        const heading = document.querySelector('#savings-page > #savings-goals-view > .section-title').getBoundingClientRect();
        const toggle = document.querySelector('.savings-form-toggle').getBoundingClientRect();
        const form = document.querySelector('#savings-goal-form').getBoundingClientRect();
        result = {
          warningVisible: !document.querySelector('#demo-storage-status').hidden,
          warningText: document.querySelector('#demo-storage-status').textContent,
          temporaryGoalVisible: document.querySelector('#savings-goal-list').textContent.includes('Temporary QA goal'),
          warningToHeading: heading.top - warning.bottom,
          headingToToggle: toggle.top - heading.bottom,
          toggleToForm: form.top - toggle.bottom,
          buttonBottom: button.bottom,
          navTop: nav.top,
          clearance: nav.top - button.bottom,
          viewport: { width: innerWidth, height: innerHeight }
        };
      } finally {
        Object.defineProperty(Storage.prototype, 'setItem', originalSetItemDescriptor);
      }
      const restoredSetItemDescriptor = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem');
      return {
        ...result,
        storageMethodRestored: Object.keys(originalSetItemDescriptor).length === Object.keys(restoredSetItemDescriptor).length
          && Object.keys(originalSetItemDescriptor).every((key) => originalSetItemDescriptor[key] === restoredSetItemDescriptor[key])
      };
    })()`);
    assert.equal(fallback.warningVisible, true, `a failed storage write reveals the memory-only warning: ${JSON.stringify(fallback)}`);
    assert.match(fallback.warningText, /memory|page only|disappear/i);
    assert.ok(fallback.warningToHeading >= 8, `the storage warning should be separated from the Savings heading by 8px; got ${JSON.stringify(fallback)}`);
    assert.ok(fallback.headingToToggle >= 8, `the Savings heading should be separated from the form toggle by 8px; got ${JSON.stringify(fallback)}`);
    assert.ok(fallback.toggleToForm >= 8, `the form toggle should be separated from the Savings form by 8px; got ${JSON.stringify(fallback)}`);
    assert.equal(fallback.temporaryGoalVisible, true, 'the submitted goal exists only in this page session');
    assert.ok(fallback.clearance >= 8, `memory-only mode should leave 8px clearance; got ${JSON.stringify(fallback)}`);
    assert.equal(fallback.storageMethodRestored, true, 'the browser storage method is restored after simulating a failed write');
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => socket?.close(),
      () => stopBrowser(browser),
      () => vite.close(),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});


test('mobile scenario save reveals the complete outcome above the fixed navigation', { timeout: 60000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Chromium descendant cleanup uses POSIX process groups; this live browser regression is POSIX-only.');
    return;
  }

  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('Install Chromium or set CHROME_BIN to run the browser geometry regression.');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-mobile-scenario-'));
  let browser;
  let socket;
  let primaryError;

  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(chromiumPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

    const endpoint = await waitForDevTools(browser);
    const page = await connectToPage(endpoint);
    socket = page.socket;
    const { send } = page;

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await send('Page.navigate', {
      url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=overview`
    });

    let ready = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      ready = await evaluate(send, `Boolean(document.querySelector('#shared-scenario-save')
        && !document.querySelector('#overview-page').hidden
        && document.querySelector('.mobile-bottom-nav')
        && document.querySelector('#portal-status')?.textContent.startsWith('LOCAL LEARNING SIMULATION · BROWSER ONLY ·')
        && innerWidth === 390 && innerHeight === 844)`);
      if (ready) break;
      await delay(50);
    }
    assert.equal(ready, true, 'Overview and the shared-scenario flow initialize at the requested mobile viewport');
    await revealOverviewSimulator(send);

    await evaluate(send, `document.querySelector('[data-scenario-select="campus-job-study-plan"]').click()`);
    let scenarioReady = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      scenarioReady = await evaluate(send, `Boolean(document.querySelector('#shared-scenario-choice-trial-schedule'))`);
      if (scenarioReady) break;
      await delay(50);
    }
    assert.equal(scenarioReady, true, 'the selected shared scenario renders its student choices');
    await evaluate(send, `document.querySelector('#shared-scenario-save').scrollIntoView({ block: 'center' })`);
    await evaluate(send, `(() => {
      document.querySelector('#shared-scenario-choice-trial-schedule').click();
      document.querySelector('#shared-scenario-opportunity-accept').click();
      return true;
    })()`);

    let saveEnabled = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      saveEnabled = await evaluate(send, `!document.querySelector('#shared-scenario-save')?.disabled`);
      if (saveEnabled) break;
      await delay(50);
    }
    assert.equal(saveEnabled, true, 'the selected plan enables Save after both choices render');
    await evaluate(send, `document.querySelector('#shared-scenario-save').click()`);

    let saved = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      saved = await evaluate(send, `Boolean(document.querySelector('#shared-scenario-outcome')
        && document.querySelector('#shared-scenario-message')?.textContent.includes('Saved for this profile'))`);
      if (saved) break;
      await delay(50);
    }
    assert.equal(saved, true, 'the selected student plan saves and renders its outcome');

    const geometryExpression = `(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const outcome = rect('#shared-scenario-outcome');
      const header = rect('.topbar');
      const nav = rect('.mobile-bottom-nav');
      return {
        headingFocused: document.activeElement.id === 'shared-scenario-outcome-title',
        outcomeTop: outcome.top,
        outcomeBottom: outcome.bottom,
        headerBottom: header.bottom,
        navTop: nav.top,
        scrollY
      };
    })()`;
    let geometry;
    let previousScrollY = null;
    let stableSamples = 0;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      geometry = await evaluate(send, geometryExpression);
      const fullyVisible = geometry.headingFocused
        && geometry.outcomeTop >= geometry.headerBottom + 8
        && geometry.outcomeBottom <= geometry.navTop - 8;
      if (fullyVisible) break;
      if (previousScrollY !== null && Math.abs(geometry.scrollY - previousScrollY) < 1) stableSamples += 1;
      else stableSamples = 0;
      if (stableSamples >= 6) break;
      previousScrollY = geometry.scrollY;
      await delay(50);
    }

    assert.equal(geometry.headingFocused, true, `the saved outcome heading should receive focus; got ${JSON.stringify(geometry)}`);
    assert.ok(geometry.outcomeTop >= geometry.headerBottom + 8, `the saved outcome should clear the sticky header; got ${JSON.stringify(geometry)}`);
    assert.ok(geometry.outcomeBottom <= geometry.navTop - 8, `the complete outcome should clear the fixed mobile navigation; got ${JSON.stringify(geometry)}`);
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => socket?.close(),
      () => stopBrowser(browser),
      () => vite.close(),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});

test('guided onboarding enforces profile-scoped required setup', { timeout: 180000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Chromium descendant cleanup uses POSIX process groups; this live browser regression is POSIX-only.');
    return;
  }

  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('Install Chromium or set CHROME_BIN to run the hydrated onboarding regression.');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-guided-onboarding-'));
  let browser;
  let socket;
  let primaryError;

  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(chromiumPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

    const endpoint = await waitForDevTools(browser);
    const page = await connectToPage(endpoint);
    socket = page.socket;
    const { send } = page;
    const appUrl = `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=overview`;
    const onboardingKey = 'mh-orbs-onboarding-profiles:v1';
    const onboardingLastKey = 'mh-orbs-onboarding-last-profile:v1';
    const demoKey = 'mh-orbs-local-demo-v1';
    const lookKey = 'mh-orbs-product-look-studio:v1';
    const failureFlag = '__mh_orbs_test_block_onboarding_storage';
    const reloadTraceKey = '__mh_orbs_onboarding_reload_trace';
    const reloadTraceArmKey = '__mh_orbs_onboarding_reload_trace_armed';

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    const reloadTraceScript = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const traceKey = ${JSON.stringify(reloadTraceKey)};
        const armKey = ${JSON.stringify(reloadTraceArmKey)};
        try {
          if (sessionStorage.getItem(armKey) !== '1') return;
          sessionStorage.removeItem(armKey);
        } catch { return; }
        const capture = (cause, detail = null) => {
          let demo = null;
          let onboarding = null;
          try { demo = JSON.parse(localStorage.getItem('mh-orbs-local-demo-v1') || 'null'); } catch {}
          try { onboarding = JSON.parse(localStorage.getItem('mh-orbs-onboarding-profiles:v1') || '{}'); } catch {}
          const memberId = demo?.active_member_id ?? null;
          const profile = ${reloadTraceProfileLookupSource};
          const simulator = document.querySelector('#overview-simulator');
          const overview = document.querySelector('#overview-page');
          let rows = [];
          try { rows = JSON.parse(sessionStorage.getItem(traceKey) || '[]'); } catch {}
          rows.push({
            cause, detail, at: Math.round(performance.now()), readyState: document.readyState,
            url: location.href, shell: Boolean(document.querySelector('.app-shell')),
            overviewPresent: Boolean(overview), overviewHidden: overview?.hidden ?? null,
            currentMember: document.querySelector('#demo-persona-select')?.value ?? null,
            demoMemberId: memberId,
            profileId: document.querySelector('#profile-id')?.textContent?.trim() ?? null,
            profileCompleted: profile?.completed ?? null,
            stage: overview?.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
            editPresent: Boolean(document.querySelector('#onboarding-status-card #onboarding-edit')),
            simulatorHidden: simulator?.hidden ?? null,
            simulatorDisplay: simulator ? getComputedStyle(simulator).display : null,
            serviceWorkerController: navigator.serviceWorker?.controller?.scriptURL ?? null
          });
          sessionStorage.setItem(traceKey, JSON.stringify(rows.slice(-40)));
        };
        const observer = new MutationObserver((records) => {
          const shellOrOverviewChanged = records.some(({ target, addedNodes, removedNodes, attributeName }) => {
            const nodes = [target, ...addedNodes, ...removedNodes]
              .filter((node) => node?.nodeType === Node.ELEMENT_NODE);
            return nodes.some((node) => node.matches('.app-shell, #overview-page, #overview-simulator')
              || node.querySelector('.app-shell, #overview-page, #overview-simulator'))
              || (attributeName === 'hidden' && target?.closest?.('#overview-page'));
          });
          if (shellOrOverviewChanged) capture('mutation');
        });
        const observe = () => {
          if (document.documentElement) observer.observe(document.documentElement, {
            subtree: true, childList: true, attributes: true, attributeFilter: ['hidden']
          });
          capture('dom-ready');
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe, { once: true });
        else observe();
        window.addEventListener('mh-orbs:member-changed', (event) => capture('member-change', event.detail?.memberId));
        window.addEventListener('mh-orbs:page-change', (event) => capture('page-change', event.detail?.page));
        window.addEventListener('mh-orbs:sw-controller-changed', () => capture('sw-controller-change'));
        window.addEventListener('error', (event) => capture('window-error', {
          message: event.message, filename: event.filename, line: event.lineno, column: event.colno
        }), true);
        window.addEventListener('unhandledrejection', (event) => capture('unhandled-rejection',
          String(event.reason?.stack ?? event.reason)), true);
        for (const offset of [10, 50, 100, 250, 500, 1000]) setTimeout(() => capture('t+' + offset + 'ms'), offset);
      })();`
    });
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true
    });
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const blocked = new Set([${JSON.stringify(onboardingKey)}, ${JSON.stringify(onboardingLastKey)}]);
        const flag = ${JSON.stringify(failureFlag)};
        const getItem = Storage.prototype.getItem;
        const setItem = Storage.prototype.setItem;
        const removeItem = Storage.prototype.removeItem;
        Storage.prototype.getItem = function (key) {
          if (this === window.localStorage && blocked.has(String(key)) && window.sessionStorage.getItem(flag) === '1') {
            throw new DOMException('Onboarding storage is blocked for this test.', 'SecurityError');
          }
          return getItem.call(this, key);
        };
        Storage.prototype.setItem = function (key, value) {
          if (this === window.localStorage && blocked.has(String(key))) {
            const mode = window.sessionStorage.getItem(flag);
            if (mode === '1') throw new DOMException('Onboarding storage is blocked for this test.', 'SecurityError');
            if (mode === 'noop') return;
          }
          return setItem.call(this, key, value);
        };
        Storage.prototype.removeItem = function (key) {
          if (this === window.localStorage && blocked.has(String(key)) && window.sessionStorage.getItem(flag) === '1') {
            throw new DOMException('Onboarding storage is blocked for this test.', 'SecurityError');
          }
          return removeItem.call(this, key);
        };
      })();`
    });
    await send('Page.navigate', { url: appUrl });

    const waitForValue = (expression, description, predicate = Boolean) =>
      pollUntil(send, expression, description, predicate);
    const waitForStage = async (expected) => waitForValue(
      `document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null`,
      `the guided setup should reach ${expected}`,
      (value) => value === expected
    );
    const currentStage = async () => evaluate(
      send,
      `document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null`
    );
    const assertWelcome = async () => {
      assert.equal(await currentStage(), 'welcome', 'the active student starts at the Welcome stage inside Overview');
      const dialog = await evaluate(send, `(() => {
        const element = document.querySelector('#onboarding-dialog');
        return { exists: Boolean(element), open: Boolean(element?.open), modal: Boolean(element?.matches(':modal')), ariaModal: element?.getAttribute('aria-modal') ?? null };
      })()`);
      assert.deepEqual(dialog, { exists: true, open: true, modal: true, ariaModal: 'true' },
        'incomplete setup opens one native modal dialog');
    };
    const click = async (selector) => {
      await evaluate(send, `(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        if (!element) throw new Error('Missing expected onboarding control: ' + ${JSON.stringify(selector)});
        element.click();
        return true;
      })()`);
      await delay(40);
    };
    const fill = async (selector, value) => {
      await evaluate(send, `(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        if (!element) throw new Error('Missing expected onboarding field: ' + ${JSON.stringify(selector)});
        element.focus();
        element.value = ${JSON.stringify(value)};
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await delay(50);
    };
    const readProfile = async (memberId = 'test-student') => evaluate(send, `(() => {
      const state = JSON.parse(localStorage.getItem(${JSON.stringify(onboardingKey)}) || '{}');
      const wanted = ${JSON.stringify(`practice-${memberId}`)};
      return state.profiles?.find((profile) => profile.id === wanted) ?? null;
    })()`);
    const visible = async (selector) => evaluate(send, `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      return Boolean(element && !element.hidden && getComputedStyle(element).display !== 'none');
    })()`);
    const armReloadTrace = async () => evaluate(send, `(() => {
      sessionStorage.setItem(${JSON.stringify(reloadTraceArmKey)}, '1');
      sessionStorage.setItem(${JSON.stringify(reloadTraceKey)}, '[]');
      return true;
    })()`);
    const readReloadTrace = async () => evaluate(send,
      `JSON.parse(sessionStorage.getItem(${JSON.stringify(reloadTraceKey)}) || '[]')`);
    const readOverviewState = async () => evaluate(send, `(() => {
      let demo = null;
      let onboarding = null;
      try { demo = JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || 'null'); } catch {}
      try { onboarding = JSON.parse(localStorage.getItem(${JSON.stringify(onboardingKey)}) || '{}'); } catch {}
      const memberId = demo?.active_member_id ?? null;
      const profile = (${findDiagnosticProfile.toString()})(onboarding, memberId);
      const simulator = document.querySelector('#overview-simulator');
      const overview = document.querySelector('#overview-page');
      return {
        url: location.href, readyState: document.readyState,
        shell: Boolean(document.querySelector('.app-shell')),
        overviewPresent: Boolean(overview), overviewHidden: overview?.hidden ?? null,
        currentMember: document.querySelector('#demo-persona-select')?.value ?? null,
        demoMemberId: memberId, profileId: document.querySelector('#profile-id')?.textContent?.trim() ?? null,
        profileCompleted: profile?.completed ?? null,
        stage: overview?.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        editPresent: Boolean(document.querySelector('#onboarding-status-card #onboarding-edit')),
        simulatorHidden: simulator?.hidden ?? null,
        simulatorDisplay: simulator ? getComputedStyle(simulator).display : null,
        serviceWorkerController: navigator.serviceWorker?.controller?.scriptURL ?? null
      };
    })()`);
    const waitForOverviewReady = async (
      expectedSelector = '[data-onboarding-step="welcome"]',
      expectedSimulatorVisible = false,
      expectedMemberId = 'test-student',
      expectedProfileCompleted = false,
      previousDocumentTimeOrigin = null
    ) => waitForValue(
      `(() => {
        const shell = document.querySelector('.app-shell');
        const page = document.querySelector('#overview-page');
        const route = new URL(location.href).searchParams.get('page');
        const select = document.querySelector('#demo-persona-select');
        const status = document.querySelector('#portal-status');
        const profileMarker = document.querySelector('#profile-id');
        let demo = {};
        try { demo = JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}'); } catch {}
        const setupState = (${readOnboardingReadinessState.toString()})(
          () => localStorage,
          ${JSON.stringify(onboardingKey)},
          ${JSON.stringify(onboardingLastKey)},
          ${JSON.stringify(ONBOARDING_SCHEMA_VERSION)}
        );
        const profile = setupState.profiles.find((item) => item.id === 'practice-' + ${JSON.stringify(expectedMemberId)});
        const profileStateMatches = (${matchesExpectedOnboardingProfile.toString()})(
          profile,
          setupState,
          ${JSON.stringify(expectedProfileCompleted)}
        );
        const expected = page?.querySelector(${JSON.stringify(expectedSelector)});
        const simulator = document.querySelector('#overview-simulator');
        const isVisible = (element) => {
          if (!element || element.hidden) return false;
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== 'none'
            && style.visibility !== 'hidden'
            && style.visibility !== 'collapse'
            && rect.width > 0 && rect.height > 0;
        };
        const pageActive = Boolean(page && !page.hidden && getComputedStyle(page).display !== 'none');
        const pageRect = page?.getBoundingClientRect();
        const simulatorVisible = isVisible(simulator);
        return {
          ready: performance.timeOrigin !== ${JSON.stringify(previousDocumentTimeOrigin)}
            && isVisible(shell)
            && route === 'overview'
            && page?.dataset.portalPage === 'overview' && pageActive
            && select?.options.length >= 5
            && select.value === ${JSON.stringify(expectedMemberId)}
            && demo.active_member_id === ${JSON.stringify(expectedMemberId)}
            && profileMarker?.textContent.trim() === ${JSON.stringify(expectedMemberId)}
            && profileStateMatches
            && status?.textContent.includes('LOCAL LEARNING SIMULATION')
            && isVisible(expected)
            && simulator && simulatorVisible === ${JSON.stringify(expectedSimulatorVisible)},
          origin: performance.timeOrigin,
          previousOrigin: ${JSON.stringify(previousDocumentTimeOrigin)},
          shellPresent: Boolean(shell), shellVisible: isVisible(shell), route,
          pageDataset: page?.dataset.portalPage ?? null, pageActive, pageHidden: page?.hidden ?? null,
          pageDisplay: page ? getComputedStyle(page).display : null,
          pageVisibility: page ? getComputedStyle(page).visibility : null,
          pageRect: pageRect ? { width: pageRect.width, height: pageRect.height } : null,
          selectOptions: select?.options.length ?? null, selectValue: select?.value ?? null,
          demoMemberId: demo.active_member_id ?? null,
          profileMarker: profileMarker?.textContent.trim() ?? null,
          storageStatus: setupState.status, profile, profileStateMatches,
          statusMatches: Boolean(status?.textContent.includes('LOCAL LEARNING SIMULATION')),
          expectedSelector: ${JSON.stringify(expectedSelector)}, expectedVisible: isVisible(expected),
          simulatorPresent: Boolean(simulator), simulatorVisible,
          expectedSimulatorVisible: ${JSON.stringify(expectedSimulatorVisible)}
        };
      })()`,
      `the visible app shell, active Overview route, profile ${expectedMemberId} (completed: ${expectedProfileCompleted}), expected state ${expectedSelector}, and simulator visibility ${expectedSimulatorVisible} should hydrate`,
      (value) => value?.ready === true
    );
    const reloadAndWaitForOverview = async (
      expectedSelector = '[data-onboarding-step="welcome"]',
      expectedSimulatorVisible = false,
      expectedMemberId = 'test-student',
      expectedProfileCompleted = false
    ) => {
      const previousDocumentTimeOrigin = await evaluate(send, 'performance.timeOrigin');
      await send('Page.reload', { ignoreCache: true });
      await waitForOverviewReady(
        expectedSelector,
        expectedSimulatorVisible,
        expectedMemberId,
        expectedProfileCompleted,
        previousDocumentTimeOrigin
      );
    };
    const resetOnboarding = async () => {
      await evaluate(send, `(() => {
        window.sessionStorage.removeItem(${JSON.stringify(failureFlag)});
        window.localStorage.removeItem(${JSON.stringify(onboardingKey)});
        window.localStorage.removeItem(${JSON.stringify(onboardingLastKey)});
        const demo = JSON.parse(window.localStorage.getItem(${JSON.stringify(demoKey)}) || 'null');
        if (demo && Array.isArray(demo.members) && demo.members.some((member) => member.id === 'test-student')) {
          demo.active_member_id = 'test-student';
          window.localStorage.setItem(${JSON.stringify(demoKey)}, JSON.stringify(demo));
        }
        return true;
      })()`);
      await armReloadTrace();
      await reloadAndWaitForOverview('[data-onboarding-step="welcome"]');
    };
    const setActiveMember = async (memberId) => {
      await evaluate(send, `(() => {
        const select = document.querySelector('#demo-persona-select');
        if (!select || ![...select.options].some((option) => option.value === ${JSON.stringify(memberId)})) {
          throw new Error('The local profile switcher is missing ' + ${JSON.stringify(memberId)});
        }
        select.value = ${JSON.stringify(memberId)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitForValue(
        `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`,
        `the local profile switch should select ${memberId}`,
        (value) => value === memberId
      );
      await delay(80);
    };
    const moveToStage = async (expected) => {
      const order = ['welcome', 'personalization', 'goals', 'preferences', 'review'];
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const stage = await currentStage();
        if (stage === expected) return;
        const index = order.indexOf(stage);
        assert.ok(index >= 0 && index < order.indexOf(expected), `cannot advance from ${stage} to ${expected}`);
        if (stage === 'personalization') {
          const alias = await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? ''`);
          if (!alias.trim()) await fill('#onboarding-alias', 'Practice student');
        }
        await click('#onboarding-continue');
        await waitForStage(order[index + 1]);
      }
      assert.equal(await currentStage(), expected, `the setup should reach ${expected}`);
    };
    const installLookMotion = async (motion) => {
      const preferences = {
        schemaVersion: 1,
        global: {
          style: 'liquid-glass', mode: 'dark', lighting: 'night',
          colors: { primary: '#e8c477', secondary: '#8bb4cf', accent: '#8ed0cb' },
          typography: 'dm-sans', icons: { size: 18, strokeWidth: 1.8 }, radius: 16,
          border: 'subtle', shadow: 'soft', density: 'comfortable', art: 'aurora', motion
        },
        pageOverrides: {},
        presets: []
      };
      await evaluate(send, `localStorage.setItem(${JSON.stringify(lookKey)}, ${JSON.stringify(JSON.stringify(preferences))}); true`);
    };

    await waitForOverviewReady('[data-onboarding-step="welcome"]');

    await t.test('Overview readiness waits for the delayed app shell', async () => {
      await resetOnboarding();
      await evaluate(send, `(() => {
        const shell = document.querySelector('.app-shell');
        if (!shell) throw new Error('The test needs the mounted shell before delaying it');
        shell.dataset.testDelayedShellMount = '1';
        shell.classList.remove('app-shell');
        return true;
      })()`);

      let readiness;
      let returnedBeforeShellMount;
      try {
        readiness = waitForOverviewReady('[data-onboarding-step="welcome"]').then(() => true, () => false);
        returnedBeforeShellMount = await Promise.race([
          readiness,
          delay(100).then(() => false)
        ]);
        assert.equal(returnedBeforeShellMount, false,
          'readiness must not return while the app shell has not mounted');
      } finally {
        await evaluate(send, `(() => {
          const shell = document.querySelector('[data-test-delayed-shell-mount]');
          if (!shell) return false;
          shell.classList.add('app-shell');
          delete shell.dataset.testDelayedShellMount;
          return true;
        })()`);
      }
      assert.equal(await readiness, true, 'readiness completes after the app shell mounts');
    });

    await t.test('Overview readiness waits for the expected visible profile state', async () => {
      await resetOnboarding();
      const originalProfileState = await evaluate(send, `(() => {
        const select = document.querySelector('#demo-persona-select');
        const profile = document.querySelector('#profile-id');
        const serializedDemo = localStorage.getItem(${JSON.stringify(demoKey)});
        const demo = JSON.parse(serializedDemo || 'null');
        if (!select || !profile || !demo) throw new Error('The test needs an active local profile');
        const previous = { serializedDemo, selectedMember: select.value, profileId: profile.textContent };
        demo.active_member_id = 'sample-jordan';
        localStorage.setItem(${JSON.stringify(demoKey)}, JSON.stringify(demo));
        select.value = 'sample-jordan';
        profile.textContent = 'sample-jordan';
        return previous;
      })()`);
      let mismatchedProfileReadiness;
      let readyBeforeExpectedProfile;
      try {
        mismatchedProfileReadiness = waitForOverviewReady(
          '[data-onboarding-step="welcome"]', false, 'test-student'
        ).then(() => true, () => false);
        readyBeforeExpectedProfile = await Promise.race([
          mismatchedProfileReadiness,
          delay(100).then(() => false)
        ]);
      } finally {
        await evaluate(send, `(() => {
          localStorage.setItem(${JSON.stringify(demoKey)}, ${JSON.stringify(originalProfileState.serializedDemo)});
          document.querySelector('#demo-persona-select').value = ${JSON.stringify(originalProfileState.selectedMember)};
          document.querySelector('#profile-id').textContent = ${JSON.stringify(originalProfileState.profileId)};
          return true;
        })()`);
      }
      assert.equal(await mismatchedProfileReadiness, true, 'readiness resumes after the expected profile is restored');

      const hiddenOverviewStyleId = '__mh_orbs_test_hide_overview';
      await evaluate(send, `(() => {
        const style = document.createElement('style');
        style.id = ${JSON.stringify(hiddenOverviewStyleId)};
        style.textContent = '#overview-page { display: none !important; }';
        document.head.append(style);
        return true;
      })()`);
      let hiddenOverviewReadiness;
      let readyBeforeOverviewVisible;
      try {
        hiddenOverviewReadiness = waitForOverviewReady(
          '[data-onboarding-step="welcome"]', false, 'test-student'
        ).then(() => true, () => false);
        readyBeforeOverviewVisible = await Promise.race([
          hiddenOverviewReadiness,
          delay(100).then(() => false)
        ]);
      } finally {
        await evaluate(send, `document.getElementById(${JSON.stringify(hiddenOverviewStyleId)})?.remove(); true`);
      }
      assert.equal(await hiddenOverviewReadiness, true, 'readiness resumes after Overview becomes visible');
      assert.deepEqual(
        [readyBeforeExpectedProfile, readyBeforeOverviewVisible],
        [false, false],
        'readiness must reject a different active profile and an Overview hidden by CSS'
      );
    });

    await t.test('reload readiness does not accept the previous document', async () => {
      const previousTimeOrigin = await evaluate(send, 'performance.timeOrigin');
      let pausedRequest;
      let reloadCommand;
      let readiness;
      let fetchEnableAttempted = false;
      const pausedDocument = createPausedDocumentWaiter(socket);
      try {
        fetchEnableAttempted = true;
        await send('Fetch.enable', {
          patterns: [{ urlPattern: `${appUrl}*`, resourceType: 'Document', requestStage: 'Request' }]
        });
        reloadCommand = send('Page.reload', { ignoreCache: true });
        await reloadCommand;
        readiness = waitForOverviewReady(
          '[data-onboarding-step="welcome"]', false, 'test-student', false, previousTimeOrigin
        ).then(() => true, () => false);
        const readyBeforeDocumentResponse = await Promise.race([
          readiness,
          delay(100).then(() => false)
        ]);
        pausedRequest = await pausedDocument.promise;
        assert.ok(pausedRequest?.requestId, 'Chromium pauses the reloaded document request');
        assert.equal(
          readyBeforeDocumentResponse,
          false,
          'the onboarding readiness check must not accept the pre-reload page while navigation is paused'
        );
      } finally {
        pausedDocument.cancel();
        const requestToContinue = pausedRequest ?? await pausedDocument.promise;
        if (requestToContinue?.requestId) {
          await send('Fetch.continueRequest', { requestId: requestToContinue.requestId }).catch(() => {});
        }
        if (fetchEnableAttempted) await send('Fetch.disable').catch(() => {});
        await reloadCommand?.catch(() => {});
        await readiness;
      }
      await waitForOverviewReady('[data-onboarding-step="welcome"]', false, 'test-student', false, previousTimeOrigin);
      assert.notEqual(await evaluate(send, 'performance.timeOrigin'), previousTimeOrigin,
        'the ready state after reload must belong to a new document');
    });

    await t.test('reload readiness waits for a newer document even when the old Welcome page is ready', async () => {
      await waitForOverviewReady('[data-onboarding-step="welcome"]');
      const previousTimeOrigin = await evaluate(send, 'performance.timeOrigin');
      const readiness = waitForOverviewReady(
        '[data-onboarding-step="welcome"]', false, 'test-student', false, previousTimeOrigin
      ).then(() => true, () => false);
      const readyBeforeReload = await Promise.race([
        readiness,
        delay(100).then(() => false)
      ]);
      await send('Page.reload', { ignoreCache: true });
      const readyAfterReload = await readiness;
      assert.equal(readyBeforeReload, false,
        'readiness must not resolve from the still-matching document that existed before reload');
      assert.equal(readyAfterReload, true, 'readiness resolves after the reloaded Welcome document hydrates');
      assert.notEqual(await evaluate(send, 'performance.timeOrigin'), previousTimeOrigin,
        'the accepted Welcome state belongs to the document loaded by this reload');
    });

    await t.test('welcome stays inside Overview with privacy and shell navigation', async () => {
      await resetOnboarding();
      const snapshot = await evaluate(send, `(() => {
        const welcome = document.querySelector('#overview-page [data-onboarding-step="welcome"]');
        const shell = document.querySelector('.app-shell');
        const privacy = document.querySelector('.demo-banner')?.textContent ?? '';
        const fields = welcome ? [...welcome.querySelectorAll('label, input, select, textarea')]
          .map((element) => [element.textContent, element.name, element.placeholder, element.getAttribute('autocomplete')].join(' '))
          .join(' ') : '';
        return {
          stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
          insideOverview: Boolean(welcome && welcome.closest('#overview-page')),
          shell: Boolean(shell),
          url: location.href,
          readyState: document.readyState,
          overviewHidden: document.querySelector('#overview-page')?.hidden ?? null,
          currentMember: document.querySelector('#demo-persona-select')?.value ?? null,
          simulatorHidden: document.querySelector('#overview-simulator')?.hidden ?? null,
          serviceWorkerController: navigator.serviceWorker?.controller?.scriptURL ?? null,
          topBar: Boolean(shell?.querySelector('header')),
          nav: Boolean(document.querySelector('#portal-nav') && document.querySelector('.mobile-bottom-nav')),
          privacy,
          fields
        };
      })()`);
      assert.equal(snapshot.shell, true, `the app shell stays mounted; ${JSON.stringify({ snapshot, reloadTrace: await readReloadTrace() })}`);
      assert.equal(snapshot.nav, true, 'persistent navigation remains available');
      assert.equal(snapshot.insideOverview, true, 'the Welcome stage is mounted inside Overview');
      assert.equal(snapshot.stage, 'welcome', `the student sees the Welcome stage first; got ${JSON.stringify(snapshot)}`);
      assert.match(snapshot.privacy, /browser only/i);
      assert.match(snapshot.privacy, /not secure/i);
      assert.match(snapshot.privacy, /not shared or synced/i);
      assert.doesNotMatch(snapshot.fields, /legal name|last name|date of birth|e-?mail|phone|street address|home address|postal code|social security|account number|income amount|real balance/i);
      await evaluate(send, `(() => { window.__onboardingNavEvent = { captured: false, bubbled: false }; const root = document.querySelector('#portal-view'); root?.addEventListener('click', (event) => { if (event.target?.closest?.('[data-portal-target="savings"]')) window.__onboardingNavEvent.captured = true; }, { capture: true, once: true }); root?.addEventListener('click', (event) => { if (event.target?.closest?.('[data-portal-target="savings"]')) window.__onboardingNavEvent.bubbled = true; }, { once: true }); return Boolean(root?.contains(document.querySelector('#mobile-bottom-nav [data-portal-target="savings"]'))); })()`);
      try {
      await click('#mobile-bottom-nav [data-portal-target="savings"]');
      const navResult = await evaluate(send, `(() => { const page = document.querySelector('[data-portal-page="savings"]'); const button = document.querySelector('#mobile-bottom-nav [data-portal-target="savings"]'); return { ...window.__onboardingNavEvent, visible: Boolean(page && !page.hidden), href: location.href, pageHidden: page?.hidden ?? null, buttonHidden: button?.hidden ?? null, buttonDisabled: button?.disabled ?? null, buttonDisplay: button ? getComputedStyle(button).display : null, buttonAriaCurrent: button?.getAttribute('aria-current') ?? null, portalView: document.querySelector('#portal-view')?.hidden ?? null }; })()`);
      assert.equal(navResult.visible, false, `the modal gate must prevent access to Savings: ${JSON.stringify(navResult)}`);
      assert.equal(new URL(navResult.href).searchParams.get('page'), 'overview', 'the visible route and address bar remain clamped');
      assert.equal(await currentStage(), 'welcome');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-dialog')?.matches(':modal') ?? false`), true);
      await evaluate(send, `history.pushState({}, '', '/Business-and-Finance-Club/?page=activity&from=fixture'); window.dispatchEvent(new PopStateEvent('popstate')); true`);
      const historyResult = await evaluate(send, `({ page: document.documentElement.dataset.currentPage, urlPage: new URL(location.href).searchParams.get('page'), activityHidden: document.querySelector('[data-portal-page="activity"]')?.hidden })`);
      assert.deepEqual(historyResult, { page: 'overview', urlPage: 'overview', activityHidden: true },
        'direct history changes are also clamped while setup is incomplete');
      } finally {
        await evaluate(send, `history.replaceState({}, '', '/Business-and-Finance-Club/?page=overview'); window.dispatchEvent(new PopStateEvent('popstate')); true`);
      }
    });

    await t.test('five stages validate, focus, and retain exact goals', async () => {
      await resetOnboarding();
      await assertWelcome();
      const initialProgress = await evaluate(send, `(() => {
        const bar = document.querySelector('#overview-page [role="progressbar"]');
        return { label: bar?.getAttribute('aria-label'), min: bar?.getAttribute('aria-valuemin'), max: bar?.getAttribute('aria-valuemax'), now: bar?.getAttribute('aria-valuenow'), copy: document.querySelector('#overview-page [data-onboarding-step="welcome"]')?.textContent ?? '' };
      })()`);
      assert.equal(initialProgress.label, 'Setup progress');
      assert.equal(initialProgress.min, '1');
      assert.equal(initialProgress.max, '5', 'the persisted setup has five steps only');
      assert.match(initialProgress.copy, /Step 1 of 5/);

      await click('#onboarding-continue');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.activeElement === document.querySelector('[data-onboarding-heading]')`), true,
        'the next stage heading receives focus after Continue');
      await fill('#onboarding-alias', '   ');
      await click('#onboarding-continue');
      const validation = await evaluate(send, `(() => {
        const input = document.querySelector('#onboarding-alias');
        const describedBy = input?.getAttribute('aria-describedby')?.split(/\\s+/) ?? [];
        const error = describedBy.map((id) => document.getElementById(id)).find(Boolean);
        return { focused: document.activeElement === input, invalid: input?.getAttribute('aria-invalid'), described: Boolean(error), message: error?.textContent ?? '' };
      })()`);
      assert.equal(validation.focused, true, 'invalid nickname returns focus to the labelled input');
      assert.equal(validation.invalid, 'true');
      assert.equal(validation.described, true, 'the inline error is connected with aria-describedby');
      assert.match(validation.message, /nickname/i);
      assert.equal(await currentStage(), 'personalization', 'the invalid nickname does not advance the flow');

      await fill('#onboarding-alias', 'Riley');
      await waitForValue(
        `(() => { const p = JSON.parse(localStorage.getItem(${JSON.stringify(onboardingKey)}) || '{}').profiles?.find((item) => item.id === 'practice-test-student'); return p?.alias === 'Riley' && p.step === 2 ? p : null; })()`,
        'a changed personalization draft is autosaved under the canonical student profile'
      );
      await click('#onboarding-continue');
      await waitForStage('goals');
      assert.equal(await evaluate(send, `document.activeElement === document.querySelector('[data-onboarding-heading]')`), true,
        'the Goals heading receives focus after Continue');
      const labels = await evaluate(send, `(() => {
        const fieldset = [...document.querySelectorAll('[data-onboarding-step="goals"] fieldset')]
          .find((item) => /club goals/i.test(item.querySelector('legend')?.textContent ?? ''));
        return [...(fieldset?.querySelectorAll('label') ?? [])].map((label) => label.textContent.replace(/\\s+/g, ' ').trim());
      })()`);
      assert.deepEqual(labels, [
        'Keep monthly cash flow positive after the scenario’s bills',
        'Build a reserve equal to one month of those bills',
        'Run the income-drop/cost-increase stress test to see how the shortfall changes'
      ]);
      const saved = await readProfile();
      assert.equal(saved.step, 3, 'only steps 1 through 5 are persisted');
      assert.equal(saved.completed, false);
    });

    await t.test('choice limits and copy stay within the approved profile options', async () => {
      await resetOnboarding();
      await assertWelcome();
      await moveToStage('personalization');
      const choiceCounts = await evaluate(send, `(async () => {
        const root = document.querySelector('[data-onboarding-step="personalization"]');
        const findSet = (pattern) => [...root.querySelectorAll('fieldset')]
          .find((item) => pattern.test(item.querySelector('legend')?.textContent ?? ''));
        const clickFirst = async (fieldset, count) => {
          for (const label of [...(fieldset?.querySelectorAll('label') ?? [])].slice(0, count)) {
            label.click();
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          return [...(fieldset?.querySelectorAll('input[type="checkbox"]') ?? [])].filter((input) => input.checked).length;
        };
        const careers = await clickFirst(findSet(/career/i), 3);
        const boroughs = findSet(/borough/i);
        for (const label of [...(boroughs?.querySelectorAll('label') ?? [])]
          .filter((item) => /Manhattan|Brooklyn/.test(item.textContent)).slice(0, 2)) {
          label.click();
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        const neighborhoodsSet = findSet(/neighborhood/i);
        const neighborhoods = await clickFirst(neighborhoodsSet, 5);
        return {
          careers,
          neighborhoods,
          neighborhoodLegend: neighborhoodsSet?.querySelector('legend')?.textContent ?? '',
          copy: root?.textContent ?? ''
        };
      })()`);
      assert.equal(choiceCounts.careers, 2, 'no more than two career lenses can be selected');
      assert.equal(choiceCounts.neighborhoods, 4, 'no more than four neighborhoods can be selected');
      assert.match(choiceCounts.neighborhoodLegend, /NYC|interest/i, 'neighborhoods are described as NYC interests, not addresses');
      assert.doesNotMatch(choiceCounts.copy, /guaranteed salary|you will earn|salary of \\$|income will be/i,
        'career lenses do not promise a salary or outcome');

      await moveToStage('goals');
      const learningInterests = await evaluate(send, `(async () => {
        const root = document.querySelector('[data-onboarding-step="goals"]');
        const fieldset = [...(root?.querySelectorAll('fieldset') ?? [])]
          .find((item) => /learning interests/i.test(item.querySelector('legend')?.textContent ?? ''));
        for (const label of [...(fieldset?.querySelectorAll('label') ?? [])].slice(0, 4)) {
          label.click();
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return [...(fieldset?.querySelectorAll('input[type="checkbox"]') ?? [])].filter((input) => input.checked).length;
      })()`);
      assert.equal(learningInterests, 3, 'no more than three optional learning interests can be selected');
      await moveToStage('preferences');
      await click('input[name="onboarding-accent"][value="blue"]');
      await click('input[name="onboarding-mode"][value="light"]');
      const preview = await evaluate(send, `(() => {
        const element = document.querySelector('#onboarding-look-preview');
        return { text: element?.textContent ?? '', style: element ? getComputedStyle(element).backgroundColor : '' };
      })()`);
      assert.ok(preview.text, 'the Preferences stage previews the selected Look Studio appearance');
      await click('#onboarding-continue');
      await waitForStage('review');
      const appearance = await evaluate(send, `(() => {
        const profileState = JSON.parse(localStorage.getItem(${JSON.stringify(onboardingKey)}) || '{}');
        const profile = profileState.profiles?.find((item) => item.id === 'practice-test-student');
        const look = JSON.parse(localStorage.getItem(${JSON.stringify(lookKey)}) || 'null');
        return { accent: profile?.accent, mode: profile?.mode, primary: look?.global?.colors?.primary, lookMode: look?.global?.mode };
      })()`);
      assert.equal(appearance.accent, 'blue');
      assert.equal(appearance.mode, 'light');
      assert.equal(appearance.primary, '#8bb4cf', 'the selected accent maps to the existing Look Studio primary color');
      assert.equal(appearance.lookMode, 'light', 'the selected mode uses the existing Look Studio mode');
    });

    await t.test('the modal stays open on every stage, blocks Escape, and contains focus', async () => {
      for (const target of ['welcome', 'personalization', 'goals', 'preferences', 'review']) {
        await resetOnboarding();
        await assertWelcome();
        await moveToStage(target);
        const isolation = await evaluate(send, `(() => {
          const dialog = document.querySelector('#onboarding-dialog');
          const outside = document.querySelector('#mobile-bottom-nav [data-portal-target="savings"]');
          outside?.focus();
          return {
            open: Boolean(dialog?.open), modal: Boolean(dialog?.matches(':modal')),
            focusInside: Boolean(dialog?.contains(document.activeElement)),
            skipAction: [...(dialog?.querySelectorAll('button') ?? [])].some((button) => /skip/i.test(button.textContent)),
            simulatorVisible: Boolean(document.querySelector('#overview-simulator') && !document.querySelector('#overview-simulator').hidden)
          };
        })()`);
        assert.equal(isolation.open, true, `the ${target} stage remains open`);
        assert.equal(isolation.modal, true, `the ${target} stage remains a native modal`);
        assert.equal(isolation.focusInside, true, `focus cannot move to shell navigation during ${target}`);
        assert.equal(isolation.skipAction, false, `the ${target} stage exposes no Skip action`);
        assert.equal(isolation.simulatorVisible, false, `the Overview simulator stays behind the ${target} gate`);
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await delay(40);
        assert.equal(await evaluate(send, `document.querySelector('#onboarding-dialog')?.open ?? false`), true,
          `Escape must not close the ${target} modal`);
        assert.equal(await currentStage(), target);
        const profile = await readProfile();
        assert.notEqual(profile?.completed, true, `the ${target} stage cannot claim completion`);
      }
    });

    await t.test('completion returns directly to Overview and edits resume', async () => {
      await resetOnboarding();
      await assertWelcome();
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Maya');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await click('#onboarding-continue');
      await waitForStage('preferences');
      await click('#onboarding-continue');
      await waitForStage('review');
      await evaluate(send, `document.querySelector('#onboarding-finish')?.focus(); true`);
      await evaluate(send, `(() => { window.__onboardingFinishKeyboard = { clicks: 0, keydowns: 0 }; const button = document.querySelector('#onboarding-finish'); button?.addEventListener('click', () => { window.__onboardingFinishKeyboard.clicks += 1; }, { once: true }); button?.addEventListener('keydown', (event) => { if (event.key === 'Enter') window.__onboardingFinishKeyboard.keydowns += 1; }); return true; })()`);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      const finishActivation = await evaluate(send, `(() => ({ ...window.__onboardingFinishKeyboard, activeElement: document.activeElement?.id ?? null, stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null }))()`);
      assert.ok(finishActivation.clicks > 0, `Enter activates the focused Finish button: ${JSON.stringify(finishActivation)}`);
      await waitForStage('complete');
      assert.equal(await evaluate(send, `document.activeElement === document.querySelector('[data-onboarding-heading]')`), true,
        'keyboard-initiated Finish shows immediate completion and moves focus without waiting for motion');
      let saved = await readProfile();
      assert.equal(saved.completed, true);
      assert.equal(saved.step, 5, 'completion is transient and never persists as step 6');
      await click('#onboarding-go-to-overview');
      await waitForValue(
        `Boolean(document.querySelector('#overview-simulator') && !document.querySelector('#overview-simulator').hidden && getComputedStyle(document.querySelector('#overview-simulator')).display !== 'none')`,
        'Finish returns directly to the Overview simulator'
      );
      await armReloadTrace();
      await reloadAndWaitForOverview('#onboarding-status-card #onboarding-edit', true, 'test-student', true);
      const hiddenSimulatorStyleId = '__mh_orbs_test_hide_simulator';
      await evaluate(send, `(() => {
        const style = document.createElement('style');
        style.id = ${JSON.stringify(hiddenSimulatorStyleId)};
        style.textContent = '#overview-simulator { visibility: hidden !important; }';
        document.head.append(style);
        return true;
      })()`);
      let completedProfileReadiness;
      let readyBeforeSimulatorVisible;
      try {
        completedProfileReadiness = waitForOverviewReady(
          '#onboarding-status-card #onboarding-edit', true, 'test-student', true
        ).then(() => true, () => false);
        readyBeforeSimulatorVisible = await Promise.race([
          completedProfileReadiness,
          delay(100).then(() => false)
        ]);
      } finally {
        await evaluate(send, `document.getElementById(${JSON.stringify(hiddenSimulatorStyleId)})?.remove(); true`);
      }
      assert.equal(await completedProfileReadiness, true,
        'readiness resumes when the completed-profile simulator is visible');
      assert.equal(readyBeforeSimulatorVisible, false,
        'readiness must not return while the completed-profile simulator is CSS-hidden');
      assert.equal(await currentStage(), null, 'a completed profile does not reopen the wizard on reload');
      const simulatorVisibleAfterReload = await visible('#overview-simulator');
      const completionReloadTrace = await readReloadTrace();
      if (process.env.MH_ORBS_TRACE_ONBOARDING === '1') {
        console.error(`MH_ORBS_COMPLETION_RELOAD_TRACE ${JSON.stringify(completionReloadTrace)}`);
      }
      const simulatorFailureDetails = simulatorVisibleAfterReload
        ? 'the completed profile keeps the Overview simulator visible'
        : `the completed profile keeps the Overview simulator visible; ${JSON.stringify({ state: await readOverviewState(), reloadTrace: completionReloadTrace })}`;
      assert.equal(simulatorVisibleAfterReload, true, simulatorFailureDetails);
      assert.equal(await visible('#onboarding-edit'), true, 'Edit setup stays available on the Overview');
      await click('#onboarding-edit');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Maya');
      await fill('#onboarding-alias', 'Maya Rivera');
      await click('#onboarding-continue');
      await waitForStage('goals');
      saved = await readProfile();
      assert.equal(saved.alias, 'Maya Rivera');
      assert.equal(saved.step, 3);
      assert.equal(saved.completed, false, 'a confirmed edit draft is incomplete until Review is saved');
    });

    await t.test('profile changes isolate drafts and Admin skips student setup', async () => {
      await resetOnboarding();
      await assertWelcome();
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Student draft');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await setActiveMember('sample-jordan');
      await waitForStage('welcome');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? ''`), '',
        'the second fictional profile starts with its own empty draft');
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Jordan draft');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await setActiveMember('test-student');
      await waitForStage('goals');
      await click('#onboarding-back');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Student draft');
      assert.equal((await readProfile('sample-jordan')).alias, 'Jordan draft');
      await setActiveMember('test-admin');
      await waitForValue(
        `Boolean(document.querySelector('#overview-page') && document.querySelector('#profile-id')?.textContent.trim() === 'test-admin')`,
        'the Admin profile becomes active'
      );
      assert.equal(await currentStage(), null, 'Admin does not see student setup');
      assert.equal(await visible('#onboarding-status-card'), false, 'Admin does not see a student setup status card');
      assert.equal(await visible('#overview-simulator'), true, 'the normal Overview remains available to Admin');
    });

    await t.test('profileRecoveryControlsSwitchReopenAndResetInsideTheGate', async () => {
      await resetOnboarding();
      await assertWelcome();
      const initialRecovery = await evaluate(send, `(() => {
        const details = document.querySelector('.onboarding-recovery');
        return {
          exists: Boolean(details),
          open: Boolean(details?.open),
          options: [...document.querySelectorAll('#onboarding-profile-select option')].map((option) => option.value),
          groups: [...document.querySelectorAll('#onboarding-profile-select optgroup')].map((group) => group.label)
        };
      })()`);
      assert.equal(initialRecovery.exists, true, 'the gate contains a separated recovery surface');
      assert.equal(initialRecovery.open, false, 'recovery controls stay calm and collapsed until requested');
      assert.ok(initialRecovery.options.includes('test-student'), 'the student fixture is offered for recovery');
      assert.ok(initialRecovery.options.includes('sample-jordan'), 'practice fixtures are offered for recovery');
      assert.equal(initialRecovery.options.includes('test-admin'), false, 'the Admin bypass is never offered inside student setup');
      assert.deepEqual(initialRecovery.groups, ['Practice fixtures'], 'fixture profiles are labelled as practice samples');

      await click('.onboarding-recovery summary');
      await waitForValue(`document.querySelector('.onboarding-recovery')?.open === true`, 'the recovery controls open');
      await click('#onboarding-new-profile');
      const createdId = await waitForValue(
        `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`,
        'the new local practice profile becomes active',
        (value) => typeof value === 'string' && value.startsWith('practice-') && !value.startsWith('practice-sample-')
      );
      assert.match(createdId, /^practice-/);
      await waitForStage('welcome');
      assert.deepEqual(
        await evaluate(send, `[...document.querySelectorAll('#onboarding-profile-select optgroup')].map((group) => group.label)`),
        ['Practice fixtures', 'Your local profiles'],
        'local profiles are visibly separate from shared practice fixtures'
      );

      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Kai');
      const savedKai = await evaluate(send, `(() => {
        const state = JSON.parse(localStorage.getItem(${JSON.stringify(onboardingKey)}) || '{}');
        return state.profiles?.find((profile) => profile.id === ${JSON.stringify(createdId)}) ?? null;
      })()`);
      assert.equal(savedKai?.alias, 'Kai', 'the new local profile saves its own draft');
      assert.equal(savedKai?.completed, false);

      const switchFromGate = async (memberId) => {
        await evaluate(send, `(() => {
          const select = document.querySelector('#onboarding-profile-select');
          select.value = ${JSON.stringify(memberId)};
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })()`);
        await waitForValue(
          `document.querySelector('#onboarding-switch-profile')?.disabled === false`,
          `the switch control enables for ${memberId}`
        );
        await click('#onboarding-switch-profile');
        await waitForValue(
          `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`,
          `the gate switches to ${memberId}`,
          (value) => value === memberId
        );
        await delay(80);
      };

      await switchFromGate('test-student');
      await waitForStage('welcome');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), null,
        'the fixture does not inherit the local profile draft');

      await switchFromGate(createdId);
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Kai',
        'switching back reopens the local profile at its saved step and draft');

      const blocked = await evaluate(send, `({
        page: document.documentElement.dataset.currentPage,
        savingsHidden: document.querySelector('[data-portal-page="savings"]')?.hidden ?? null,
        dialogOpen: Boolean(document.querySelector('#onboarding-dialog')?.open),
        simulatorVisible: Boolean(document.querySelector('#overview-simulator') && !document.querySelector('#overview-simulator').hidden)
      })`);
      assert.deepEqual(blocked, { page: 'overview', savingsHidden: true, dialogOpen: true, simulatorVisible: false },
        'profile recovery never exposes a blocked page or the simulator');

      await click('#onboarding-reset-data');
      await waitForValue(`Boolean(document.querySelector('#onboarding-reset-confirm'))`, 'reset exposes its local-data warning');
      assert.match(await evaluate(send, `document.querySelector('.onboarding-reset-warning')?.textContent ?? ''`),
        /simulation balances and activity|roster entries|Look Studio/i);
      await click('#onboarding-reset-cancel');
      await waitForValue(`!document.querySelector('#onboarding-reset-confirm')`, 'cancelling reset removes the warning');
      assert.equal(
        await evaluate(send, `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`),
        createdId,
        'cancelling reset keeps the active local profile'
      );
      assert.notEqual(await evaluate(send, `localStorage.getItem(${JSON.stringify(onboardingKey)})`), null,
        'cancelling reset keeps the saved local setup');

      await click('#onboarding-reset-data');
      await waitForValue(`Boolean(document.querySelector('#onboarding-reset-confirm'))`, 'reset is armed again');
      await click('#onboarding-reset-confirm');
      await waitForValue(
        `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`,
        'a confirmed reset restores the default student fixture',
        (value) => value === 'test-student'
      );
      await waitForStage('welcome');
      const resetState = await evaluate(send, `({
        onboarding: localStorage.getItem(${JSON.stringify(onboardingKey)}),
        roster: localStorage.getItem('mh-orbs-public-roster:v1'),
        dialogOpen: Boolean(document.querySelector('#onboarding-dialog')?.open),
        message: document.querySelector('.onboarding-message')?.textContent ?? ''
      })`);
      assert.equal(resetState.onboarding, null, 'a confirmed reset clears local profiles and setup');
      assert.equal(resetState.roster, null, 'a confirmed reset keeps the public roster blank');
      assert.equal(resetState.dialogOpen, true, 'the reset profile stays gated until onboarding is completed');
      assert.match(resetState.message, /reset/i);
    });

    await t.test('refusedOnboardingResetStaysGatedAndNonDestructive', async () => {
      await resetOnboarding();
      await assertWelcome();
      await click('.onboarding-recovery summary');
      await waitForValue(`document.querySelector('.onboarding-recovery')?.open === true`, 'the recovery controls open');
      await click('#onboarding-new-profile');
      const createdId = await waitForValue(
        `JSON.parse(localStorage.getItem(${JSON.stringify(demoKey)}) || '{}').active_member_id ?? null`,
        'the new local practice profile becomes active',
        (value) => typeof value === 'string' && value.startsWith('practice-') && !value.startsWith('practice-sample-')
      );
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Preserved');
      const onboardingBefore = await evaluate(send, `localStorage.getItem(${JSON.stringify(onboardingKey)})`);
      assert.notEqual(onboardingBefore, null);

      await evaluate(send, `sessionStorage.setItem(${JSON.stringify(failureFlag)}, '1'); true`);
      await click('#onboarding-reset-data');
      await waitForValue(`Boolean(document.querySelector('#onboarding-reset-confirm'))`, 'reset exposes its local-data warning');
      await click('#onboarding-reset-confirm');
      await waitForValue(
        `(document.querySelector('.onboarding-recovery-notice')?.textContent ?? '').length > 0`,
        'the refused reset reports an outcome'
      );
      const refusedState = await evaluate(send, `({
        notice: document.querySelector('.onboarding-recovery-notice')?.textContent ?? '',
        dialogOpen: Boolean(document.querySelector('#onboarding-dialog')?.open),
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        currentMember: document.querySelector('#demo-persona-select')?.value ?? null
      })`);
      assert.match(refusedState.notice, /reset is incomplete|nothing was cleared/i,
        'a blocked removal reports exactly what storage refused');
      assert.equal(refusedState.dialogOpen, true, 'a failed reset never silently dismisses the gate');
      assert.ok(refusedState.stage, 'the student remains on an onboarding stage');

      await evaluate(send, `sessionStorage.removeItem(${JSON.stringify(failureFlag)}); true`);
      const onboardingAfter = await evaluate(send, `localStorage.getItem(${JSON.stringify(onboardingKey)})`);
      assert.equal(onboardingAfter, onboardingBefore, 'the onboarding store that refused removal keeps its previous bytes');
      assert.notEqual(createdId, 'test-student');
      await resetOnboarding();
    });

    await t.test('browserStorageFailureLeavesDraftVolatileAndNeverShowsFalseSave', async () => {
      await resetOnboarding();
      await assertWelcome();
      await evaluate(send, `sessionStorage.setItem(${JSON.stringify(failureFlag)}, '1'); true`);
      await reloadAndWaitForOverview('[data-onboarding-step="welcome"]');
      await assertWelcome();
      assert.equal(await evaluate(send, `(() => { localStorage.setItem('mh-orbs-test-unrelated-storage', 'ok'); return localStorage.getItem('mh-orbs-test-unrelated-storage'); })()`), 'ok',
        'unrelated browser storage remains usable');
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Volatile draft');
      await click('#onboarding-continue');
      await waitForStage('goals');
      const unsaved = await evaluate(send, `(() => {
        const status = document.querySelector('[data-onboarding-save-state]');
        return { state: status?.getAttribute('data-onboarding-save-state'), text: status?.textContent ?? '' };
      })()`);
      assert.equal(unsaved.state, 'unsaved', 'blocked reads or writes are visibly marked as not confirmed saved');
      assert.match(unsaved.text, /not saved|unsaved|this visit/i);
      await click('#onboarding-back');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Volatile draft',
        'the in-session draft remains available after a failed write');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await click('#onboarding-continue');
      await waitForStage('preferences');
      await click('#onboarding-continue');
      await waitForStage('review');
      await click('#onboarding-finish');
      await delay(80);
      assert.notEqual(await currentStage(), 'complete', 'a failed save never claims completion');
      await setActiveMember('sample-jordan');
      await waitForStage('welcome');
      await setActiveMember('test-student');
      const afterReturningToProfile = await evaluate(send, `(() => ({
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        status: document.querySelector('[data-onboarding-save-state]')?.getAttribute('data-onboarding-save-state') ?? null,
        card: document.querySelector('#onboarding-status-card')?.textContent ?? ''
      }))()`);
      assert.equal(afterReturningToProfile.stage, 'review', 'the unconfirmed completed draft stays resumable at Review');
      assert.equal(afterReturningToProfile.status, 'unsaved', 'the failed completion remains visibly unsaved');
      assert.doesNotMatch(afterReturningToProfile.card, /setup complete/i, 'a profile switch never turns an unconfirmed write into a completion claim');
      const failureCopy = await evaluate(send, `({ message: document.querySelector('.onboarding-message')?.textContent ?? '', dialogOpen: document.querySelector('#onboarding-dialog')?.open ?? false })`);
      assert.match(failureCopy.message, /retry Finish/i, 'the visible storage error offers a real retry path');
      assert.equal(failureCopy.dialogOpen, true, 'failed persistence leaves the dialog open');
      await click('#mobile-bottom-nav [data-portal-target="savings"]');
      const blockedAfterFailure = await evaluate(send, `({
        page: document.documentElement.dataset.currentPage,
        urlPage: new URL(location.href).searchParams.get('page'),
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        dialogOpen: document.querySelector('#onboarding-dialog')?.open ?? false,
        simulatorVisible: Boolean(document.querySelector('#overview-simulator') && !document.querySelector('#overview-simulator').hidden)
      })`);
      assert.deepEqual(blockedAfterFailure, {
        page: 'overview', urlPage: 'overview', stage: 'review', dialogOpen: true, simulatorVisible: false
      }, 'an unsaved setup remains locked even after a route request');
    });

    await t.test('silentNoOpOnboardingWritesNeverShowCompletionOrUnlockRoutes', async () => {
      await resetOnboarding();
      await assertWelcome();
      await evaluate(send, `sessionStorage.setItem(${JSON.stringify(failureFlag)}, 'noop'); true`);
      await reloadAndWaitForOverview('[data-onboarding-step="welcome"]');
      await assertWelcome();
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'No-op draft');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await click('#onboarding-continue');
      await waitForStage('preferences');
      await click('#onboarding-continue');
      await waitForStage('review');
      await click('#onboarding-finish');
      await delay(80);

      const failedFinish = await evaluate(send, `({
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        saveState: document.querySelector('[data-onboarding-save-state]')?.getAttribute('data-onboarding-save-state') ?? null,
        message: document.querySelector('.onboarding-message')?.textContent ?? '',
        dialogOpen: document.querySelector('#onboarding-dialog')?.open ?? false
      })`);
      assert.notEqual(failedFinish.stage, 'complete', 'a silent no-op write never displays the completion stage');
      assert.equal(failedFinish.saveState, 'unsaved', 'the profile stays marked as unconfirmed');
      assert.match(failedFinish.message, /could not be confirmed as saved/i);
      assert.equal(failedFinish.dialogOpen, true, 'the onboarding modal remains open');

      await click('#mobile-bottom-nav [data-portal-target="savings"]');
      const blockedAfterNoOp = await evaluate(send, `({
        page: document.documentElement.dataset.currentPage,
        urlPage: new URL(location.href).searchParams.get('page'),
        stage: document.querySelector('#overview-page [data-onboarding-step]')?.getAttribute('data-onboarding-step') ?? null,
        dialogOpen: document.querySelector('#onboarding-dialog')?.open ?? false,
        simulatorVisible: Boolean(document.querySelector('#overview-simulator') && !document.querySelector('#overview-simulator').hidden)
      })`);
      assert.deepEqual(blockedAfterNoOp, {
        page: 'overview', urlPage: 'overview', stage: 'review', dialogOpen: true, simulatorVisible: false
      }, 'a silent no-op write cannot unlock a non-Overview route');
    });

    await t.test('profileSwitchKeepsVolatileDraftUnderOriginalProfile', async () => {
      await resetOnboarding();
      await assertWelcome();
      await evaluate(send, `sessionStorage.setItem(${JSON.stringify(failureFlag)}, '1'); true`);
      await reloadAndWaitForOverview('[data-onboarding-step="welcome"]');
      await assertWelcome();
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Original only');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await setActiveMember('sample-jordan');
      await waitForStage('welcome');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? ''`), '',
        'the original profile draft does not leak to another profile');
      await moveToStage('personalization');
      await fill('#onboarding-alias', 'Jordan only');
      await click('#onboarding-continue');
      await waitForStage('goals');
      await setActiveMember('test-student');
      await waitForStage('goals');
      await click('#onboarding-back');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Original only',
        'the unsaved session draft returns only under its original canonical profile ID');
      await setActiveMember('sample-jordan');
      await waitForStage('goals');
      await click('#onboarding-back');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Jordan only',
        'the other profile retains its separate volatile draft');
    });

    await t.test('completedProfileEditCanResumeAfterConfirmedDraftWrite', async () => {
      await resetOnboarding();
      const completed = {
        id: 'practice-test-student', alias: 'Avery', goals: ['positive-cash-flow'], interests: [],
        boroughs: [], neighborhoods: [], careers: [], mode: 'dark', accent: 'gold',
        step: 5, completed: true, updatedAt: new Date().toISOString()
      };
      await evaluate(send, `(() => {
        localStorage.setItem(${JSON.stringify(onboardingKey)}, JSON.stringify({ version: 1, profiles: [${JSON.stringify(completed)}] }));
        localStorage.setItem(${JSON.stringify(onboardingLastKey)}, 'practice-test-student');
        return true;
      })()`);
      await reloadAndWaitForOverview('#onboarding-status-card #onboarding-edit', true, 'test-student', true);
      assert.equal(await currentStage(), null, 'completed setup stays on the dashboard until Edit setup is selected');
      await click('#onboarding-edit');
      await waitForStage('personalization');
      await fill('#onboarding-alias', 'Avery revised');
      await click('#onboarding-continue');
      await waitForStage('goals');
      const edit = await readProfile();
      assert.equal(edit.alias, 'Avery revised');
      assert.equal(edit.completed, false, 'the confirmed edit draft no longer claims completion');
      assert.equal(edit.step, 3);
      await reloadAndWaitForOverview('[data-onboarding-step="goals"]');
      const resumed = await readProfile();
      assert.equal(resumed.alias, 'Avery revised');
      assert.equal(resumed.completed, false, 'reload resumes the draft without a false completion claim');
      await click('#onboarding-back');
      await waitForStage('personalization');
      assert.equal(await evaluate(send, `document.querySelector('#onboarding-alias')?.value ?? null`), 'Avery revised');
    });

    await t.test('nicknameValidationFocusesAliasAndPreserves24CharacterLimit', async () => {
      await resetOnboarding();
      await assertWelcome();
      await moveToStage('personalization');
      await evaluate(send, `document.querySelector('#onboarding-alias')?.focus(); true`);
      await send('Input.insertText', { text: 'N'.repeat(25) });
      const input = await evaluate(send, `(() => {
        const field = document.querySelector('#onboarding-alias');
        return { max: field?.getAttribute('maxlength'), length: field?.value.length, value: field?.value };
      })()`);
      assert.equal(input.max, '24');
      assert.equal(input.length, 24, 'the browser enforces the existing 24-character nickname limit');
      await click('#onboarding-continue');
      await waitForStage('goals');
      const saved = await readProfile();
      assert.equal(saved.alias.length, 24);
      assert.equal(saved.completed, false);
    });

    await t.test('guidedSetupFitsMobileAndHonorsReducedMotion', async () => {
      for (const scenario of [
        { width: 320, height: 844, media: 'reduce', look: 'standard' },
        { width: 390, height: 844, media: 'no-preference', look: 'reduced' },
        { width: 320, height: 520, media: 'no-preference', look: 'standard' },
        { width: 844, height: 390, media: 'no-preference', look: 'standard' }
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width: scenario.width,
          height: scenario.height,
          deviceScaleFactor: 1,
          mobile: true
        });
        await send('Emulation.setEmulatedMedia', {
          media: 'screen',
          features: [{ name: 'prefers-reduced-motion', value: scenario.media }]
        });
        await installLookMotion(scenario.look);
        await resetOnboarding();
        await assertWelcome();
        const firstStage = await evaluate(send, `(() => {
          const wizard = document.querySelector('[data-onboarding-step="welcome"]');
          const buttons = [...(wizard?.querySelectorAll('button') ?? [])]
            .filter((button) => (button.checkVisibility ? button.checkVisibility() : button.getClientRects().length > 0));
          const rects = buttons.map((button) => ({
            name: (button.getAttribute('aria-label') || button.innerText || '').trim(),
            height: button.getBoundingClientRect().height
          }));
          return {
            width: innerWidth,
            screenWidth: screen.width,
            visualWidth: visualViewport?.width ?? null,
            clientWidth: document.documentElement.clientWidth,
            scrollbarGutter: getComputedStyle(document.documentElement).scrollbarGutter,
            documentWidth: document.documentElement.scrollWidth,
            wizardWidth: wizard?.scrollWidth ?? null,
            buttons: rects,
            nav: Boolean(document.querySelector('.mobile-bottom-nav'))
          };
        })()`);
        assert.equal(firstStage.width, scenario.width, `device emulation should expose the requested ${scenario.width}px viewport: ${JSON.stringify(firstStage)}`);
        assert.ok(firstStage.documentWidth <= scenario.width, `the ${scenario.width}px setup has no horizontal page overflow: ${JSON.stringify(firstStage)}`);
        assert.ok(firstStage.wizardWidth <= scenario.width, `the ${scenario.width}px wizard has no horizontal overflow`);
        assert.equal(firstStage.nav, true, 'the app navigation remains mounted beside setup');
        assert.ok(firstStage.buttons.length >= 1 && firstStage.buttons.every((item) => item.name), `visible setup actions have accessible names: ${JSON.stringify(firstStage.buttons)}`);
        assert.ok(firstStage.buttons.every((item) => item.height >= 44), `setup actions remain 44px touch targets: ${JSON.stringify(firstStage.buttons)}`);

        await click('.onboarding-recovery summary');
        await waitForValue(`document.querySelector('.onboarding-recovery')?.open === true`, 'the recovery options should open');
        const recoveryLayout = await evaluate(send, `(() => {
          const dialog = document.querySelector('#onboarding-dialog');
          const details = document.querySelector('.onboarding-recovery');
          const select = document.querySelector('#onboarding-profile-select');
          const buttons = [...(details?.querySelectorAll('button') ?? [])];
          return {
            documentWidth: document.documentElement.scrollWidth,
            dialogClientWidth: dialog?.clientWidth ?? null,
            dialogScrollWidth: dialog?.scrollWidth ?? null,
            selectWidth: select?.getBoundingClientRect().width ?? null,
            buttons: buttons.map((button) => ({
              name: (button.getAttribute('aria-label') || button.innerText || '').trim(),
              height: button.getBoundingClientRect().height
            }))
          };
        })()`);
        assert.ok(recoveryLayout.documentWidth <= scenario.width,
          `the ${scenario.width}px setup keeps recovery options free of page overflow: ${JSON.stringify(recoveryLayout)}`);
        assert.ok(recoveryLayout.dialogScrollWidth <= recoveryLayout.dialogClientWidth + 1,
          `open recovery options add no horizontal dialog scroll: ${JSON.stringify(recoveryLayout)}`);
        assert.ok(recoveryLayout.selectWidth <= recoveryLayout.dialogClientWidth,
          'the profile select fits inside the dialog content width');
        assert.ok(recoveryLayout.buttons.length >= 3 && recoveryLayout.buttons.every((item) => item.name && item.height >= 44),
          `open recovery actions keep accessible names and 44px targets: ${JSON.stringify(recoveryLayout.buttons)}`);
        await click('.onboarding-recovery summary');
        await waitForValue(`document.querySelector('.onboarding-recovery')?.open === false`, 'the recovery options should close');

        await moveToStage('personalization');
        const dialogLayout = await evaluate(send, `(() => {
          const dialog = document.querySelector('#onboarding-dialog');
          const action = dialog?.querySelector('#onboarding-continue');
          if (dialog) dialog.scrollTop = dialog.scrollHeight;
          const box = dialog?.getBoundingClientRect();
          const actionBox = action?.getBoundingClientRect();
          return {
            modal: Boolean(dialog?.matches(':modal')),
            headingFocused: document.activeElement === dialog?.querySelector('[data-onboarding-heading]'),
            viewportHeight: visualViewport?.height ?? innerHeight,
            dialogTop: box?.top ?? null,
            dialogBottom: box?.bottom ?? null,
            dialogHeight: box?.height ?? null,
            dialogClientWidth: dialog?.clientWidth ?? null,
            dialogScrollWidth: dialog?.scrollWidth ?? null,
            dialogScrollHeight: dialog?.scrollHeight ?? null,
            dialogClientHeight: dialog?.clientHeight ?? null,
            actionTop: actionBox?.top ?? null,
            actionBottom: actionBox?.bottom ?? null,
            documentWidth: document.documentElement.scrollWidth
          };
        })()`);
        assert.equal(dialogLayout.modal, true, 'short and landscape viewports keep setup modal');
        assert.equal(dialogLayout.headingFocused, true, 'stage entry moves focus to its heading without waiting for motion');
        assert.ok(dialogLayout.dialogTop >= -1 && dialogLayout.dialogBottom <= dialogLayout.viewportHeight + 1,
          `the dialog stays inside the usable viewport: ${JSON.stringify(dialogLayout)}`);
        assert.ok(dialogLayout.dialogScrollHeight >= dialogLayout.dialogClientHeight,
          `the dialog exposes a vertical scroll surface: ${JSON.stringify(dialogLayout)}`);
        assert.ok(dialogLayout.actionTop >= dialogLayout.dialogTop - 1 && dialogLayout.actionBottom <= dialogLayout.dialogBottom + 1,
          `the primary action can be scrolled into view: ${JSON.stringify(dialogLayout)}`);
        assert.ok(dialogLayout.dialogScrollWidth <= dialogLayout.dialogClientWidth + 1,
          `the dialog has no horizontal scroll region: ${JSON.stringify(dialogLayout)}`);
        assert.ok(dialogLayout.documentWidth <= scenario.width,
          `the page has no horizontal overflow in ${scenario.width}x${scenario.height}: ${JSON.stringify(dialogLayout)}`);

        await evaluate(send, `document.querySelector('#onboarding-continue')?.focus(); true`);
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
          const visibleFocus = await evaluate(send, `document.activeElement?.matches(':focus-visible') ?? false`);
          if (visibleFocus) break;
        }
        assert.equal(await evaluate(send, `document.activeElement?.matches(':focus-visible') ?? false`), true,
          'keyboard navigation exposes a visible focus indicator');
        await fill('#onboarding-alias', 'Mobile student');
        await click('#onboarding-continue');
        await waitForStage('goals');
        const reduced = await evaluate(send, `(() => {
          const stage = document.querySelector('[data-onboarding-step="goals"]');
          const style = getComputedStyle(stage);
          const labels = [...(stage?.querySelectorAll('label.onboarding-option') ?? [])];
          return {
            headingFocused: document.activeElement === stage?.querySelector('[data-onboarding-heading]'),
            reducedMotion: stage?.getAttribute('data-reduced-motion') === 'true',
            transitionProperty: style.transitionProperty,
            transform: style.transform,
            optionTargets: labels.map((label) => label.getBoundingClientRect().height),
            overflow: document.documentElement.scrollWidth <= innerWidth
          };
        })()`);
        assert.equal(reduced.headingFocused, true, 'stage focus changes immediately rather than waiting for motion');
        assert.equal(reduced.overflow, true, `the personalization stage fits at ${scenario.width}px`);
        assert.ok(reduced.optionTargets.length > 0 && reduced.optionTargets.every((height) => height >= 44),
          'choice labels remain reachable 44px touch targets');
        const shouldReduceMotion = scenario.media === 'reduce' || scenario.look === 'reduced';
        assert.equal(reduced.reducedMotion, shouldReduceMotion, 'system and Look Studio motion settings combine predictably');
        if (shouldReduceMotion) {
          assert.doesNotMatch(reduced.transitionProperty, /transform/i, 'reduced motion removes movement transitions');
          assert.equal(reduced.transform, 'none', 'reduced motion has no stage movement transform');
        }
      }
    });
  } catch (error) {
    primaryError = error;
  } finally {
    await runTestTeardown([
      () => socket?.close(),
      () => stopBrowser(browser),
      () => vite.close(),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});


test('PWA install guidance adapts to iOS Safari, Android install prompts, and standalone mode', { timeout: 60000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('Chromium descendant cleanup uses POSIX process groups; this live browser regression is POSIX-only.');
    return;
  }

  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('Install Chromium or set CHROME_BIN to run the PWA install-guidance regression.');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-pwa-install-'));
  let browser;
  let socket;
  let send;
  let standaloneScriptId;
  let primaryError;
  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(chromiumPath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

    const endpoint = await waitForDevTools(browser);
    const page = await connectToPage(endpoint);
    socket = page.socket;
    send = page.send;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true
    });

    const appUrl = `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=overview`;
    const completedProfile = {
      id: 'practice-test-student', alias: 'Avery', goals: ['positive-cash-flow'], interests: [],
      boroughs: [], neighborhoods: [], careers: [], mode: 'dark', accent: 'gold',
      step: 5, completed: true, updatedAt: '2026-12-04T00:00:00.000Z'
    };
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const profile = ${JSON.stringify(completedProfile)};
        localStorage.setItem(${JSON.stringify(ONBOARDING_STORAGE_KEY)}, JSON.stringify({
          version: ${JSON.stringify(ONBOARDING_SCHEMA_VERSION)}, profiles: [profile]
        }));
        localStorage.setItem(${JSON.stringify(ONBOARDING_LAST_PROFILE_KEY)}, profile.id);
      })();`
    });
    const startupHarnessUrl = `http://127.0.0.1:${port}/Business-and-Finance-Club/tests/fixtures/pwa-install-startup.html`;
    const openWithProfile = async (userAgent, platform) => {
      const previousTimeOrigin = await evaluate(send, 'performance.timeOrigin').catch(() => null);
      await send('Emulation.setUserAgentOverride', { userAgent, platform });
      await send('Page.navigate', { url: appUrl });
      let ready = false;
      let snapshot;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        snapshot = await evaluate(send, `({
          ready: Boolean(document.querySelector('.app-shell') && document.querySelector('#portal-view')),
          completedProfileReady: Boolean(document.querySelector('#onboarding-status-card #onboarding-edit')
            && !document.querySelector('#onboarding-dialog')?.open),
          timeOrigin: performance.timeOrigin,
          userAgent: navigator.userAgent,
          platform: navigator.platform
        })`);
        ready = snapshot.ready && snapshot.completedProfileReady
          && snapshot.userAgent === userAgent
          && snapshot.platform === platform
          && (previousTimeOrigin === null || snapshot.timeOrigin !== previousTimeOrigin);
        if (ready) break;
        await delay(50);
      }
      assert.equal(ready, true, `a fresh hydrated app shell uses the requested mobile profile and completed setup: ${JSON.stringify(snapshot)}`);
    };

    const captureSafeAreaLayout = async () => evaluate(send, `(() => {
      const root = document.documentElement;
      root.style.setProperty('--safe-area-top', '28px');
      root.style.setProperty('--safe-area-right', '14px');
      root.style.setProperty('--safe-area-bottom', '24px');
      root.style.setProperty('--safe-area-left', '10px');
      const styleFor = (selector) => {
        const element = document.querySelector(selector);
        return element ? getComputedStyle(element) : null;
      };
      const topbar = styleFor('.topbar');
      const main = styleFor('main.wrap');
      const drawer = styleFor('#portal-view > .portal-nav');
      const bottomNav = styleFor('.mobile-bottom-nav');
      const bottomNavElement = document.querySelector('.mobile-bottom-nav');
      const brand = document.querySelector('.brand');
      const brandRect = brand?.getBoundingClientRect();
      const brandHitTargetAt = (y) => {
        const hit = document.elementFromPoint(brandRect.left + brandRect.width / 2, y);
        return hit === brand || hit?.closest('.brand') === brand;
      };
      return {
        viewportMeta: document.querySelector('meta[name="viewport"]')?.content ?? null,
        rootPlatform: document.documentElement.dataset.platform ?? null,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        topbarPaddingTop: topbar?.paddingTop ?? null,
        drawerTimingFunction: drawer?.transitionTimingFunction ?? null,
        mainPaddingInline: main ? [main.paddingLeft, main.paddingRight] : null,
        drawerPadding: drawer ? [drawer.paddingTop, drawer.paddingRight, drawer.paddingBottom, drawer.paddingLeft] : null,
        bottomNavPaddingBottom: bottomNav?.paddingBottom ?? null,
        bottomNavBottom: bottomNavElement?.getBoundingClientRect().bottom ?? null,
        brandVisualHeight: brandRect?.height ?? null,
        brandHitAreaTop: brandRect ? brandHitTargetAt(brandRect.top - 1) : false,
        brandHitAreaBottom: brandRect ? brandHitTargetAt(brandRect.bottom + 1) : false,
        viewportHeight: window.innerHeight
      };
    })()`);

    const iosSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    await openWithProfile(iosSafari, 'iPhone');
    const iosSafeArea = await captureSafeAreaLayout();
    assert.match(iosSafeArea.viewportMeta, /viewport-fit=cover/i, `iOS profile opts into the full safe-area viewport: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.rootPlatform, 'ios', `iOS startup identifies the platform before rendering: ${JSON.stringify(iosSafeArea)}`);
    assert.match(iosSafeArea.drawerTimingFunction ?? '', /^cubic-bezier\(0\.16, 1, 0\.3, 1\)/,
      `the mobile drawer uses the canonical ease-out token: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.viewportWidth, 390, `iOS profile uses the requested phone viewport: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.documentWidth, 390, `iOS safe-area layout has no horizontal overflow: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.topbarPaddingTop, '28px', `iOS shell header clears the simulated top inset: ${JSON.stringify(iosSafeArea)}`);
    assert.deepEqual(iosSafeArea.mainPaddingInline, ['10px', '14px'], `iOS main content clears both simulated side insets: ${JSON.stringify(iosSafeArea)}`);
    assert.deepEqual(iosSafeArea.drawerPadding, ['43px', '28px', '39px', '24px'], `iOS drawer content clears all simulated safe edges: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.bottomNavPaddingBottom, '24px', `iOS bottom navigation uses the simulated gesture inset: ${JSON.stringify(iosSafeArea)}`);
    assert.equal(iosSafeArea.bottomNavBottom, iosSafeArea.viewportHeight, `iOS bottom navigation remains fixed to the viewport edge with its content inset: ${JSON.stringify(iosSafeArea)}`);
    await send('Page.bringToFront');
    const ios = await evaluate(send, `(() => {
      const guide = document.querySelector('[data-install-guidance]');
      return {
        platform: guide?.dataset.platform ?? null,
        steps: guide?.querySelectorAll('ol li').length ?? 0,
        copy: guide?.innerText ?? '',
        labelled: Boolean(guide?.getAttribute('aria-labelledby')),
        dismissName: guide?.querySelector('[data-install-dismiss]')?.textContent?.trim() ?? null
      };
    })()`);
    assert.equal(ios.platform, 'ios', `iOS Safari shows its Add to Home Screen guide: ${JSON.stringify(ios)}`);
    assert.equal(ios.steps, 2, 'iOS instructions are presented as two concise, ordered steps');
    assert.match(ios.copy, /Share/i);
    assert.match(ios.copy, /Add to Home Screen/i);
    assert.equal(ios.labelled, true, 'install guidance is exposed as a labelled region');
    assert.equal(ios.dismissName, 'Not now', 'the guide has a clearly named dismissal action');

    await evaluate(send, `(() => {
      document.querySelector('[data-install-dismiss]')?.focus();
      document.querySelector('[data-install-dismiss]')?.click();
      return true;
    })()`);
    let dismissed;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      dismissed = await evaluate(send, `(() => {
        const focusTarget = document.activeElement;
        const focusStyle = getComputedStyle(focusTarget);
        return {
          visible: Boolean(document.querySelector('[data-install-guidance]')),
          focusTarget: focusTarget?.id ?? null,
          focusOutline: focusStyle.outlineStyle,
          focusOutlineWidth: focusStyle.outlineWidth
        };
      })()`);
      if (!dismissed.visible && dismissed.focusTarget === 'portal-view') break;
      await delay(25);
    }
    assert.equal(dismissed.visible, false, 'dismissal removes the install guide');
    assert.equal(dismissed.focusTarget, 'portal-view', 'keyboard focus moves to the labelled app region after dismissal');
    assert.equal(dismissed.focusOutline, 'solid', `the focus target retains a visible outline: ${JSON.stringify(dismissed)}`);
    assert.equal(dismissed.focusOutlineWidth, '3px', 'the app-region focus outline meets the shared focus-ring size');

    const androidChrome = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
    await openWithProfile(androidChrome, 'Android');
    const androidSafeArea = await captureSafeAreaLayout();
    assert.match(androidSafeArea.viewportMeta, /viewport-fit=cover/i, `Android profile opts into the full safe-area viewport: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.rootPlatform, 'android', `Android startup identifies the platform before rendering: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.viewportWidth, 390, `Android profile uses the requested phone viewport: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.documentWidth, 390, `Android safe-area layout has no horizontal overflow: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.topbarPaddingTop, '28px', `Android shell header clears the simulated top inset: ${JSON.stringify(androidSafeArea)}`);
    assert.deepEqual(androidSafeArea.mainPaddingInline, ['10px', '14px'], `Android main content clears both simulated side insets: ${JSON.stringify(androidSafeArea)}`);
    assert.deepEqual(androidSafeArea.drawerPadding, ['43px', '28px', '39px', '24px'], `Android drawer content clears all simulated safe edges: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.bottomNavPaddingBottom, '24px', `Android bottom navigation uses the simulated gesture inset: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.bottomNavBottom, androidSafeArea.viewportHeight, `Android bottom navigation remains fixed to the viewport edge with its content inset: ${JSON.stringify(androidSafeArea)}`);
    // a36cc57 raised the mobile brand to the 48px mobile-nav floor (DESIGN.md);
    // the ::after hit slop still extends the target beyond the visual box.
    assert.equal(androidSafeArea.brandVisualHeight, 48, `Android brand link retains its 48px visual target: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.brandHitAreaTop, true, `Android brand link extends its hit area above the visual target: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(androidSafeArea.brandHitAreaBottom, true, `Android brand link extends its hit area below the visual target: ${JSON.stringify(androidSafeArea)}`);
    assert.equal(await evaluate(send, `Boolean(document.querySelector('[data-install-guidance]'))`), false,
      'Android does not show a nonfunctional install guide before the browser offers its native prompt');

    await send('Page.navigate', { url: startupHarnessUrl });
    let startupCapture;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      startupCapture = await evaluate(send, `(() => ({
        event: window.__mhStartupEvent ?? null,
        platform: document.querySelector('[data-install-guidance]')?.dataset.platform ?? null
      }))()`);
      if (startupCapture.event && startupCapture.platform === 'android') break;
      await delay(25);
    }
    assert.deepEqual(startupCapture, {
      event: { prevented: true, guidePresentBeforeMount: false },
      platform: 'android'
    }, 'an install event captured before component mount is retained and shown after mount');

    await openWithProfile(androidChrome, 'Android');
    assert.equal(await evaluate(send, `Boolean(document.querySelector('[data-install-guidance]'))`), false,
      'a fresh Android app page waits for its own browser install event');

    const promptPrevented = await evaluate(send, `(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => { window.__mhInstallPromptCalls = (window.__mhInstallPromptCalls || 0) + 1; };
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    })()`);
    let capturedPlatform;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      capturedPlatform = await evaluate(send, `document.querySelector('[data-install-guidance]')?.dataset.platform ?? null`);
      if (capturedPlatform === 'android') break;
      await delay(25);
    }
    const captured = { platform: capturedPlatform, prevented: promptPrevented };
    assert.deepEqual(captured, { platform: 'android', prevented: true },
      'Android guidance appears only after beforeinstallprompt is captured and deferred');

    await evaluate(send, `(() => {
      const dismiss = document.querySelector('[data-install-dismiss]');
      dismiss?.focus();
      dismiss?.click();
      return true;
    })()`);
    let androidDismissed;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      androidDismissed = await evaluate(send, `(() => {
        const focusTarget = document.activeElement;
        const focusStyle = getComputedStyle(focusTarget);
        return {
          visible: Boolean(document.querySelector('[data-install-guidance]')),
          focusTarget: focusTarget?.id ?? null,
          focusOutline: focusStyle.outlineStyle,
          focusOutlineWidth: focusStyle.outlineWidth
        };
      })()`);
      if (!androidDismissed.visible && androidDismissed.focusTarget === 'portal-view') break;
      await delay(25);
    }
    assert.deepEqual(androidDismissed, {
      visible: false,
      focusTarget: 'portal-view',
      focusOutline: 'solid',
      focusOutlineWidth: '3px'
    }, 'dismissing Android guidance returns focus to the app region with its visible focus ring');

    await send('Emulation.setEmulatedMedia', {
      media: 'screen',
      features: [{ name: 'forced-colors', value: 'active' }]
    });
    const forcedColorsFocus = await evaluate(send, `(() => {
      const target = document.getElementById('portal-view');
      target?.focus();
      const probe = document.createElement('span');
      probe.style.color = 'Highlight';
      document.body.append(probe);
      const result = {
        active: matchMedia('(forced-colors: active)').matches,
        actual: getComputedStyle(target).outlineColor,
        expected: getComputedStyle(probe).color
      };
      probe.remove();
      return result;
    })()`);
    assert.equal(forcedColorsFocus.active, true, 'Chromium is emulating forced-colors mode');
    assert.equal(forcedColorsFocus.actual, forcedColorsFocus.expected,
      `the app-region focus ring uses the system Highlight color: ${JSON.stringify(forcedColorsFocus)}`);
    await send('Emulation.setEmulatedMedia', { media: 'screen', features: [] });

    await openWithProfile(androidChrome, 'Android');
    await evaluate(send, `(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => { window.__mhInstallPromptCalls = (window.__mhInstallPromptCalls || 0) + 1; };
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
      return true;
    })()`);
    let readyToPrompt = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      readyToPrompt = await evaluate(send, `Boolean(document.querySelector('[data-install-action]'))`);
      if (readyToPrompt) break;
      await delay(25);
    }
    assert.equal(readyToPrompt, true, 'the fresh Android page captures its own install prompt before use');

    await evaluate(send, `document.querySelector('[data-install-action]')?.click(); true`);
    let promptState;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      promptState = await evaluate(send, `({
        calls: window.__mhInstallPromptCalls || 0,
        visible: Boolean(document.querySelector('[data-install-guidance]'))
      })`);
      if (promptState.calls > 0 && !promptState.visible) break;
      await delay(25);
    }
    assert.deepEqual(promptState, { calls: 1, visible: false },
      'the install action invokes the browser prompt once and then removes the one-use guide');

    const repeatedPromptPrevented = await evaluate(send, `(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => {};
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    })()`);
    await delay(50);
    const repeatedPromptState = await evaluate(send, `({
      calls: window.__mhInstallPromptCalls || 0,
      visible: Boolean(document.querySelector('[data-install-guidance]'))
    })`);
    assert.deepEqual({ prevented: repeatedPromptPrevented, ...repeatedPromptState }, {
      prevented: true,
      calls: 1,
      visible: false
    }, 'a later beforeinstallprompt event stays suppressed after the one-use install attempt');

    await openWithProfile(androidChrome, 'Android');
    await evaluate(send, `(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => {};
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
      return true;
    })()`);
    let shown = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      shown = await evaluate(send, `Boolean(document.querySelector('[data-install-guidance]'))`);
      if (shown) break;
      await delay(25);
    }
    await evaluate(send, `window.dispatchEvent(new Event('appinstalled')); true`);
    let hiddenAfterInstall = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      hiddenAfterInstall = !(await evaluate(send, `Boolean(document.querySelector('[data-install-guidance]'))`));
      if (hiddenAfterInstall) break;
      await delay(25);
    }
    const reinstalledPrompt = { shown, hiddenAfterInstall };
    assert.deepEqual(reinstalledPrompt, { shown: true, hiddenAfterInstall: true },
      'the appinstalled event also clears a pending Android guide');

    const standalone = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });"
    });
    standaloneScriptId = standalone.identifier;
    await openWithProfile(iosSafari, 'iPhone');
    assert.equal(await evaluate(send, `Boolean(document.querySelector('[data-install-guidance]'))`), false,
      'installed iOS standalone mode never shows install instructions');

    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: standaloneScriptId });
    standaloneScriptId = null;
    const displayModeScript = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const nativeMatchMedia = window.matchMedia.bind(window);
        window.matchMedia = (query) => query === '(display-mode: standalone)'
          ? {
              media: query,
              matches: true,
              onchange: null,
              addEventListener() {},
              removeEventListener() {},
              addListener() {},
              removeListener() {},
              dispatchEvent() { return true; }
            }
          : nativeMatchMedia(query);
      })();`
    });
    standaloneScriptId = displayModeScript.identifier;
    await openWithProfile(androidChrome, 'Android');
    const displayMode = await evaluate(send, `(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => {};
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
      return new Promise((resolve) => requestAnimationFrame(() => resolve({
        standalone: matchMedia('(display-mode: standalone)').matches,
        navigatorStandalone: navigator.standalone === true,
        visible: Boolean(document.querySelector('[data-install-guidance]'))
      })));
    })()`);
    assert.deepEqual(displayMode, { standalone: true, navigatorStandalone: false, visible: false },
      'display-mode standalone also hides the install guide without the iOS navigator flag');
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: standaloneScriptId });
    standaloneScriptId = null;
  } catch (error) {
    primaryError = error;
  } finally {
    if (standaloneScriptId && socket?.readyState === WebSocket.OPEN) {
      try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: standaloneScriptId }); } catch {}
    }
    await runTestTeardown([
      () => socket?.close(),
      () => stopBrowser(browser),
      () => vite.close(),
      () => rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    ], primaryError);
  }
});
