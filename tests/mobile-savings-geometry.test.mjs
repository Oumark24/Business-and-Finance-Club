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

async function connectToPage(browserEndpoint, timeoutMs = 5000) {
  const { port } = new URL(browserEndpoint);
  const deadline = Date.now() + timeoutMs;
  let pageTarget;
  while (Date.now() < deadline) {
    const remainingMs = Math.max(1, deadline - Date.now());
    let targetsResponse;
    try {
      targetsResponse = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(remainingMs)
      });
    } catch (error) {
      if (error.name === 'TimeoutError'
        || !isTransientDevToolsNetworkError(error)
        || Date.now() >= deadline) throw error;
      await delay(Math.min(50, deadline - Date.now()));
      continue;
    }
    assert.equal(targetsResponse.ok, true, 'Chromium DevTools target list is available');
    const targets = await targetsResponse.json();
    pageTarget = targets.find((target) => target.type === 'page');
    if (pageTarget?.webSocketDebuggerUrl) break;
    if (Date.now() < deadline) await delay(50);
  }
  assert.ok(pageTarget?.webSocketDebuggerUrl, 'Chromium opened a page target within 5 seconds');

  const socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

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
