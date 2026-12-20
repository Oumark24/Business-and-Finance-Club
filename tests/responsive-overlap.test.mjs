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
import { STYLE_IDS } from '../src/features/look-studio/catalog.js';

// Live-browser responsive sweep: renders every portal route at phone, small
// phone, tablet, and desktop viewports and asserts three classes of layout
// defects the static tests cannot see:
//   1. horizontal document overflow,
//   2. interactive controls whose tap point lands on a different control
//      (decided by hit-testing, so clipped ghost content inside closed
//      collapsibles and transient pass-under pinned bars do not false-positive),
//   3. interactive controls under a 40px touch floor on touch viewports.
// Set MH_ORBS_SWEEP_REPORT=1 to downgrade assertions to a findings report.
const ENFORCE = process.env.MH_ORBS_SWEEP_REPORT !== '1';
const ROUTES = ['overview', 'cash-flow', 'savings', 'investing', 'business', 'activity', 'profile', 'look-studio'];
const VIEWPORTS = [
  { label: 'phone', width: 390, height: 844, mobile: true },
  { label: 'phone-360', width: 360, height: 780, mobile: true },
  { label: 'phone-375', width: 375, height: 812, mobile: true },
  { label: 'small-phone', width: 320, height: 700, mobile: true },
  { label: 'landscape-phone', width: 844, height: 390, mobile: true },
  { label: 'tablet-768', width: 768, height: 1024, mobile: true },
  { label: 'tablet', width: 820, height: 1180, mobile: true },
  { label: 'desktop', width: 1440, height: 900, mobile: false }
];
const TOUCH_FLOOR_VIEWPORTS = new Set(['phone', 'phone-360', 'phone-375', 'small-phone']);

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
  // Chromium prints the DevTools endpoint before every target (including the
  // initial page) is guaranteed to be listed. Under load the first /json/list
  // response can be transiently empty, non-OK, or fail outright; retry within
  // the deadline instead of failing on the first response. Diagnostics record
  // the last status/body if no page target ever appears.
  const deadline = Date.now() + timeoutMs;
  let targets = null;
  let lastStatus = 'none';
  let lastBody = '';
  while (Date.now() < deadline) {
    try {
      const list = await fetch(`${origin}/json/list`, { signal: AbortSignal.timeout(2000) });
      lastStatus = String(list.status);
      lastBody = await list.text();
      const parsed = JSON.parse(lastBody);
      if (list.ok && Array.isArray(parsed) && parsed.some((target) => target.type === 'page')) {
        targets = parsed;
        break;
      }
    } catch {
      // Transient connection/startup errors: retry until the deadline.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!targets) {
    console.error(
      `[responsive-overlap] /json/list never returned a page target at ${origin}/json/list; ` +
        `last status=${lastStatus} body=${JSON.stringify(lastBody.slice(0, 500))}`
    );
    throw new Error(`no DevTools targets at ${origin}/json/list`);
  }
  console.error(
    `[responsive-overlap] Chromium launched at ${origin}; /json/list returned ${targets.length} targets ` +
      `(${[...new Set(targets.map((target) => target.type))].join(',')})`
  );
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

// Runs in the page. Scrolls to the very bottom first: content may legitimately
// pass under the fixed bottom nav mid-page, but after full scroll the
// container's bottom padding must hold every interactive control clear.
// Collisions are decided by hit-testing each control's center with
// elementFromPoint: that is what a finger would actually touch, and it
// automatically ignores clipped ghost content inside closed collapsibles.
// Returns defect objects; must stay self-contained.
function sweepPage(deviceWidth) {
  const problems = [];
  window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' });
  // Mobile Chromium can expand its layout viewport when content overflows.
  // Compare against the configured device width so that expansion cannot
  // hide a real horizontal document overflow.
  const vw = deviceWidth ?? window.innerWidth;
  const vh = window.innerHeight;
  const diagnostics = {
    scrollY: Math.round(window.scrollY),
    scrollHeight: document.scrollingElement.scrollHeight,
    innerHeight: vh,
    mainWrapPaddingBottom: getComputedStyle(document.querySelector('main.wrap') ?? document.body).paddingBottom,
    navHeight: getComputedStyle(document.querySelector('.mobile-bottom-nav') ?? document.body).height
  };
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
  const groupOf = (el) => {
    if (el.classList.contains('mobile-nav-tab')) return 'bottom-nav';
    if (el.closest('.topbar')) return el.id || el.tagName.toLowerCase();
    if (el.classList.contains('nav-toggle')) return 'nav-toggle';
    return null;
  };
  const describe = (el) => {
    const group = groupOf(el);
    return group ?? el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '');
  };
  const candidate = [...document.querySelectorAll(selector)]
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ el, rect }) => {
      if (rect.width < 2 || rect.height < 2) return false;
      if (el.closest('[hidden]') || !el.closest('body')) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
      return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
    });
  const controlOf = new Map(candidate.map(({ el }) => [el, el]));
  const labelOf = new Map(candidate.map(({ el }) => [el, describe(el)]));
  // A control whose tap point falls outside an overflow-clipping ancestor
  // (e.g. a closed collapsible that keeps laid-out ghost content) is invisible
  // and untouchable; the same applies to any control inside a closed
  // <details>, whose children keep their boxes in modern Chromium but paint
  // nothing. Exclude ghosts from collision and touch-target checks.
  const tapPointVisible = (el, cx, cy) => {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node instanceof HTMLDetailsElement && !node.open) return false;
      const style = getComputedStyle(node);
      if (style.overflowX === 'hidden' || style.overflowX === 'clip' || style.overflowY === 'hidden' || style.overflowY === 'clip') {
        const box = node.getBoundingClientRect();
        if (cx < box.left || cx > box.right || cy < box.top || cy > box.bottom) return false;
      }
    }
    return true;
  };
  const isPinned = (el) => {
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const position = getComputedStyle(node).position;
      if (position === 'sticky' || position === 'fixed') return true;
    }
    return false;
  };
  const collisions = [];
  const tinyTargets = [];
  const unnamedControls = [];
  for (const { el, rect } of candidate) {
    if (rect.top < 0 || rect.left < 0 || rect.right > vw || rect.bottom > vh) continue;
    const cx = Math.min(Math.max(rect.left + rect.width / 2, 1), vw - 1);
    const cy = Math.min(Math.max(rect.top + rect.height / 2, 1), vh - 1);
    if (!tapPointVisible(el, cx, cy)) continue;
    let hit = document.elementFromPoint(cx, cy);
    if (!hit) continue;
    let hitControl = null;
    for (let node = hit; node; node = node.parentElement) {
      if (controlOf.has(node)) { hitControl = node; break; }
    }
    if (hitControl === el) {
      if ((el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')
        && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title')
        && !(el.labels && el.labels.length)) {
        unnamedControls.push(`${labelOf.get(el)} (form field)`);
      }
      // Compare rounded values so the assertion matches the reported size;
      // a raw 43.6px height on a 44px-min-height control is sub-pixel noise.
      if (vw <= 480 && (Math.round(rect.width) < 44 || Math.round(rect.height) < 44) && !el.closest('[aria-hidden="true"]')) {
        tinyTargets.push(`${labelOf.get(el)} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
      if (el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA'
        && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title')
        && !(el.textContent || '').trim() && !el.querySelector('img[alt]')) {
        unnamedControls.push(labelOf.get(el));
      }
      continue;
    }
    // Form fields: an associated <label>, aria-label, or title is required.
    if (hitControl && hitControl !== el && !el.contains(hitControl)) {
      // Transient pass-under is not a collision: a flow control covered by a
      // pinned bar (topbar, sticky section nav) is reachable at another
      // scroll position — except under the fixed bottom nav, where max
      // scroll is the final resting position and the control stays covered.
      const coveredPinned = isPinned(el);
      const covererIsBottomNav = hitControl.classList.contains('mobile-nav-tab');
      if (coveredPinned || covererIsBottomNav || !isPinned(hitControl)) {
        const key = [labelOf.get(el), labelOf.get(hitControl)].sort().join(' × ');
        if (!collisions.some((entry) => entry.startsWith(`${key} `) || entry.startsWith(`${key}(`))) {
          collisions.push(`${key} — tap on ${labelOf.get(el)} lands on ${labelOf.get(hitControl)} (y=${Math.round(rect.top)})`);
        }
      }
    }
    // Covered by a non-control (scrim, decorative layer): not a control-collision.
  }
  if (collisions.length) problems.push({ kind: 'control-collision', detail: collisions.slice(0, 12) });
  if (tinyTargets.length) problems.push({ kind: 'touch-target', detail: tinyTargets.slice(0, 10) });
  if (unnamedControls.length) problems.push({ kind: 'missing-name', detail: [...new Set(unnamedControls)].slice(0, 10) });
  // Heading order: visible headings must not skip levels downward (h2 -> h4).
  let prevLevel = 0;
  const headingSkips = [];
  for (const heading of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (heading.closest('[hidden]') || !heading.getBoundingClientRect().width) continue;
    const level = Number(heading.tagName[1]);
    if (prevLevel && level > prevLevel + 1) {
      headingSkips.push(`h${prevLevel}->h${level} "${heading.textContent.trim().slice(0, 40)}"`);
    }
    prevLevel = level;
  }
  if (headingSkips.length) problems.push({ kind: 'heading-order', detail: headingSkips.slice(0, 8) });
  // No positive tabindex: it corrupts natural tab order (design-system rule).
  const positiveTabindex = [...document.querySelectorAll('[tabindex]')]
    .filter((el) => !el.closest('[hidden]') && Number(el.getAttribute('tabindex')) > 0)
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} tabindex=${el.getAttribute('tabindex')}`);
  if (positiveTabindex.length) problems.push({ kind: 'tabindex', detail: positiveTabindex.slice(0, 6) });
  return { route: document.documentElement.dataset.currentPage, problems, diagnostics };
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
    const navigateAndWait = async (route) => {
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/Business-and-Finance-Club/?page=${route}` });
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (await evaluate(cdp.send, READY_CHECK, route)) return true;
      }
      return false;
    };
    const collect = async (label, route, deviceWidth) => {
      const result = await evaluate(cdp.send, sweepPage, deviceWidth);
      for (const problem of result.problems) {
        findings.push(`${label} · ${route} · ${problem.kind}: ${
          Array.isArray(problem.detail) ? problem.detail.join(' | ') : problem.detail
        }${problem.offenders?.length ? ` [${problem.offenders.join(', ')}]` : ''}`);
      }
      if (result.problems.length) {
        const d = result.diagnostics;
        findings.push(`diag ${label} · ${route}: scrollY=${d.scrollY}/${d.scrollHeight} ih=${d.innerHeight} wrapPB=${d.mainWrapPaddingBottom} nav=${d.navHeight}`);
      }
    };
    for (const viewport of VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.mobile
      });
      for (const route of ROUTES) {
        if (!await navigateAndWait(route)) {
          readinessFailures.push(`${viewport.label}:${route}`);
          continue;
        }
        await collect(`${viewport.label} (${viewport.width}px) default`, route, viewport.width);
      }

      // Expanded + light states: closed collapsibles hide their content, so
      // the default pass cannot see collisions inside them. Open every
      // details, then repeat with the light look mode forced on.
      const expandedViewports = VIEWPORTS.filter((candidate) => ['phone', 'small-phone', 'desktop'].includes(candidate.label));
      if (expandedViewports.some((candidate) => candidate.width === viewport.width)) {
        for (const route of ROUTES) {
          for (const mode of ['dark', 'light']) {
            if (!await navigateAndWait(route)) {
              readinessFailures.push(`${viewport.label}:${route}:${mode}-expanded`);
              continue;
            }
            await evaluate(cdp.send, (lookMode) => {
              document.querySelectorAll('details').forEach((details) => { details.open = true; });
              document.documentElement.dataset.lookLight = lookMode === 'light' ? 'day' : 'night';
              return document.querySelectorAll('details[open]').length;
            }, mode);
            await collect(`${viewport.label} (${viewport.width}px) ${mode} expanded`, route, viewport.width);
          }
        }
        // Look Studio tabs: each active panel is real layout the default pass
        // never renders.
        if (await navigateAndWait('look-studio')) {
          for (const tab of ['color', 'details', 'saved']) {
            await evaluate(cdp.send, (tabId) => {
              document.querySelector(`[data-look-tab="${tabId}"]`)?.click();
              return document.documentElement.dataset.currentPage;
            }, tab);
            await collect(`${viewport.label} (${viewport.width}px) look-tab-${tab}`, 'look-studio', viewport.width);
          }
        }
      }
    }

    // Admin route: role-gated for the default student member. Seed the
    // test-only active member state directly; the public Profile switcher
    // intentionally never exposes test-admin.
    if (await navigateAndWait('overview')) {
      await evaluate(cdp.send, () => {
        const key = 'mh-orbs-local-demo-v1';
        const demo = JSON.parse(localStorage.getItem(key) || '{}');
        demo.active_member_id = 'test-admin';
        const raw = JSON.stringify(demo);
        localStorage.setItem(key, raw);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }));
        return true;
      });
      const switched = await evaluate(cdp.send, () => JSON.parse(localStorage.getItem('mh-orbs-local-demo-v1') || '{}').active_member_id === 'test-admin');
      if (switched) {
        for (const viewport of VIEWPORTS) {
          await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: viewport.width,
            height: viewport.height,
            deviceScaleFactor: 1,
            mobile: viewport.mobile
          });
          if (!await navigateAndWait('admin')) {
            readinessFailures.push(`${viewport.label}:admin`);
            continue;
          }
          await collect(`${viewport.label} (${viewport.width}px) admin`, 'admin', viewport.width);
        }
        // Restore the student fixture for any later passes.
        await navigateAndWait('overview');
        await evaluate(cdp.send, () => {
          const key = 'mh-orbs-local-demo-v1';
          const demo = JSON.parse(localStorage.getItem(key) || '{}');
          demo.active_member_id = 'test-student';
          const raw = JSON.stringify(demo);
          localStorage.setItem(key, raw);
          window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }));
          return true;
        });
      } else {
        readinessFailures.push('admin-persona-switch');
      }
    }

    // Look Studio style presets: token overrides (radius, borders, blur,
    // density) can introduce their own overflow. Sample the three most
    // layout-dense routes at phone width for every preset.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const styleId of STYLE_IDS) {
      for (const route of ['overview', 'business', 'look-studio']) {
        if (!await navigateAndWait(route)) {
          readinessFailures.push(`phone:${route}:${styleId}`);
          continue;
        }
        await evaluate(cdp.send, (style) => {
          document.documentElement.dataset.lookStyle = style;
          return document.documentElement.dataset.lookStyle;
        }, styleId);
        await collect(`phone preset ${styleId}`, route, 390);
      }
    }

    // Reduced motion: the OS-level setting must leave every route usable —
    // content reachable, no overflow, no collisions — with animations off.
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const route of ROUTES) {
      if (!await navigateAndWait(route)) {
        readinessFailures.push(`phone-reduced-motion:${route}`);
        continue;
      }
      await collect('phone reduced-motion', route, 390);
    }
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });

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
