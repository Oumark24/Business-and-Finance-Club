import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';
import {
  ONBOARDING_LAST_PROFILE_KEY,
  ONBOARDING_STORAGE_KEY,
  ONBOARDING_SCHEMA_VERSION
} from '../src/features/onboarding/store.js';

// Live-browser responsive sweep: renders every portal route at phone, small
// phone, tablet, and desktop viewports and reports (or, in enforce mode,
// asserts) three classes of layout defects the static tests cannot see:
//   1. horizontal document overflow,
//   2. visible interactive controls whose boxes overlap,
//   3. interactive controls under a 40px touch floor on touch viewports.
// Default mode only reports; set MH_ORBS_SWEEP_ENFORCE=1 to assert.
const ENFORCE = process.env.MH_ORBS_SWEEP_ENFORCE === '1';
const ROUTES = ['overview', 'cash-flow', 'savings', 'investing', 'business', 'activity', 'profile', 'look-studio'];
const VIEWPORTS = [
  { label: 'phone', width: 390, height: 844, mobile: true },
  { label: 'small-phone', width: 320, height: 700, mobile: true },
  { label: 'tablet', width: 820, height: 1180, mobile: true },
  { label: 'desktop', width: 1440, height: 900, mobile: false }
];
const TOUCH_FLOOR_VIEWPORTS = new Set(['phone', 'small-phone']);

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

async function connectCdp(browserEndpoint, timeoutMs = 10000) {
  const { origin } = new URL(browserEndpoint.replace(/^ws:/, 'http:'));
  const list = await fetch(`${origin}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
  const targets = await list.json();
  if (!list.ok || !Array.isArray(targets) || !targets.length) throw new Error(`no DevTools targets at ${origin}/json/list`);
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('no page target exposed by Chromium');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevTools WebSocket did not open in time')), timeoutMs);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('DevTools WebSocket failed to open')); };
  });
  let nextId = 0;
  const pending = new Map();
  const eventListeners = new Set();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id && pending.has(message.id)) {
      const { resolve: res, reject: rej } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) rej(new Error(`${message.error.message}`));
      else res(message.result);
      return;
    }
    if (!message.id && eventListeners.size) {
      for (const listener of eventListeners) listener(message);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP ${method} timed out`)); }
    }, 20000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); }
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  return {
    send,
    close: () => socket.close(),
    onEvent: (listener) => eventListeners.add(listener)
  };
}

async function evaluate(send, fn, ...args) {
  const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text || 'evaluation failed');
  }
  return response.result.value;
}

const READY_CHECK = (route) => Boolean(
  document.querySelector(`[data-portal-page="${route}"]`)
  && !document.querySelector(`[data-portal-page="${route}"]`).hidden
  && document.documentElement.dataset.currentPage === route
);

// Runs in the page. Returns defect objects; must stay self-contained.
function sweepPage() {
  const problems = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const doc = document.scrollingElement;
  if (doc.scrollWidth > vw + 1) {
    const offenders = [...document.querySelectorAll('body *')]
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter(({ el, rect }) => {
        if (rect.width < 2 || (rect.right <= vw + 1 && rect.left >= -1)) return false;
        return getComputedStyle(el).position !== 'fixed';
      })
      .slice(0, 6)
      .map(({ el, rect }) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(rect.right)}`);
    problems.push({ kind: 'horizontal-overflow', detail: `scrollWidth=${doc.scrollWidth} viewport=${vw}`, offenders });
  }

  const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
  const controls = [...document.querySelectorAll(selector)]
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ el, rect }) => {
      if (rect.width < 2 || rect.height < 2) return false;
      if (el.closest('[hidden]') || !el.closest('body')) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
      return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
    })
    .map(({ el, rect }) => ({
      el,
      rect,
      label: el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '')
    }));
  const overlaps = [];
  for (let i = 0; i < controls.length; i += 1) {
    for (let j = i + 1; j < controls.length; j += 1) {
      const a = controls[i];
      const b = controls[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const x = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
      const y = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
      if (x > 2 && y > 2) overlaps.push(`${a.label} × ${b.label} (${Math.round(x)}x${Math.round(y)} at y=${Math.round(a.rect.top)})`);
    }
  }
  if (overlaps.length) problems.push({ kind: 'control-overlap', detail: overlaps.slice(0, 10) });

  if (vw <= 480) {
    const tiny = controls
      .filter(({ el, rect }) => rect.width < 40 && rect.height < 40 && !el.closest('[aria-hidden="true"]'))
      .map(({ label, rect }) => `${label} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
    if (tiny.length) problems.push({ kind: 'touch-target', detail: tiny.slice(0, 10) });
  }
  return { route: document.documentElement.dataset.currentPage, problems };
}

test('responsive sweep: every route renders without overflow, overlap, or tiny touch targets at all viewports', { timeout: 300000 }, async (t) => {
  if (process.platform === 'win32') {
    t.skip('live Chromium sweep is POSIX-only in this repo');
    return;
  }
  const chromiumPath = findChromium();
  if (!chromiumPath) {
    t.skip('install Chromium or set CHROME_BIN to run the responsive sweep');
    return;
  }

  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-responsive-sweep-'));
  let browser;
  let cdp;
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

    const endpoint = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Chromium did not expose a DevTools endpoint in time')), 15000);
      browser.stderr.setEncoding('utf8');
      browser.stderr.on('data', (chunk) => {
        output += chunk;
        const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      browser.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Chromium exited early (${code})`)); });
    });

    cdp = await connectCdp(endpoint);
    const pageErrors = [];
    cdp.onEvent((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        pageErrors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'unknown exception');
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    // Seed a completed practice profile so every route is unlocked at boot
    // (the sweep renders the authenticated shell, not onboarding).
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try {
        localStorage.setItem(${JSON.stringify(ONBOARDING_STORAGE_KEY)}, ${JSON.stringify(JSON.stringify({
          version: ONBOARDING_SCHEMA_VERSION,
          profiles: [{ id: 'practice-test-student', alias: 'Maya', completed: true }]
        }))});
        localStorage.setItem(${JSON.stringify(ONBOARDING_LAST_PROFILE_KEY)}, ${JSON.stringify('practice-test-student')});
      } catch (error) {}`
    });

    const findings = [];
    const readinessFailures = [];
    for (const viewport of VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.mobile
      });
      for (const route of ROUTES) {
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=${route}` });
        let ready = false;
        for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          ready = await evaluate(cdp.send, READY_CHECK, route);
        }
        if (!ready) {
          readinessFailures.push(`${viewport.label}:${route}`);
          continue;
        }
        const result = await evaluate(cdp.send, sweepPage);
        for (const problem of result.problems) {
          findings.push(`${viewport.label} (${viewport.width}px) · ${route} · ${problem.kind}: ${
            Array.isArray(problem.detail) ? problem.detail.join(' | ') : problem.detail
          }${problem.offenders?.length ? ` [${problem.offenders.join(', ')}]` : ''}`);
        }
      }
    }

    const label = ENFORCE ? 'ENFORCE' : 'report';
    if (findings.length) t.diagnostic(`responsive sweep (${label}): ${findings.length} findings`);
    for (const finding of findings) t.diagnostic(`  ${finding}`);
    if (readinessFailures.length) t.diagnostic(`  readiness failures: ${readinessFailures.join(', ')}`);
    if (pageErrors.length) t.diagnostic(`  page exceptions: ${pageErrors.slice(0, 5).join(' | ')}`);

    if (ENFORCE) {
      assert.deepEqual(readinessFailures, [], 'every route must render at every viewport');
      assert.deepEqual(findings, [], 'no layout defects expected once the sweep is enforced');
    } else {
      assert.ok(true, `report-only sweep completed: ${findings.length} findings, ${readinessFailures.length} readiness failures`);
    }
  } finally {
    try { if (cdp) cdp.close(); } catch { /* best effort */ }
    if (browser && !browser.exitCode && browser.pid) {
      try { process.kill(-browser.pid, 'SIGKILL'); } catch { try { browser.kill('SIGKILL'); } catch { /* already gone */ } }
    }
    await rm(profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    await vite.close();
  }
});
