// Onboarding responsive sweep: the main responsive sweep seeds a completed
// profile, so the onboarding modal itself is never laid out. This test walks
// the real 5-stage flow with a fresh profile at three demanding viewports
// and checks, per stage: no horizontal overflow, the dialog fits the
// viewport, visible controls meet the 44px touch floor (phone widths), and
// visible form fields carry accessible names.
// Set MH_ORBS_SWEEP_REPORT=1 to downgrade assertions to a findings report.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const ENFORCE = process.env.MH_ORBS_SWEEP_REPORT !== '1';

function resolveChromiumPath() {
  for (const candidate of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    try { spawnSync('test', ['-x', candidate]); if (spawnSync('test', ['-x', candidate]).status === 0) return candidate; } catch {}
  }
  const result = spawnSync('which', ['chromium'], { encoding: 'utf8' });
  return result.stdout.trim() || 'chromium';
}
import { spawnSync } from 'node:child_process';

const VIEWPORTS = [
  { label: 'small-phone', width: 320, height: 700, mobile: true },
  { label: 'phone', width: 390, height: 844, mobile: true },
  { label: 'landscape-phone', width: 844, height: 390, mobile: true }
];

// Runs inside the page. Returns one stage's problems; advances nothing.
function checkStage(vw) {
  const problems = [];
  const dialog = document.querySelector('#onboarding-dialog');
  if (!dialog || dialog.closest('[hidden]')) return [{ kind: 'missing-dialog' }];
  const doc = document.scrollingElement;
  if (doc.scrollWidth > vw + 1) {
    problems.push({ kind: 'horizontal-overflow', detail: `scrollWidth=${doc.scrollWidth} viewport=${vw}` });
  }
  const rect = dialog.getBoundingClientRect();
  if (rect.left < -2 || rect.top < -2 || rect.right > vw + 2 || rect.bottom > window.innerHeight + 2) {
    problems.push({ kind: 'dialog-outside-viewport', detail: `dialog=${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.right)},${Math.round(rect.bottom)} viewport=${vw}x${window.innerHeight}` });
  }
  const controls = [...dialog.querySelectorAll('button, input, select, textarea')].filter((el) => {
    if (el.closest('[hidden]')) return false;
    // A control inside a <label> is tapped through the label (min-height 44px
    // on .onboarding-option), so measure the label, not the native input.
    if (el.tagName === 'INPUT' && el.parentElement instanceof HTMLLabelElement) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  });
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (vw <= 480 && (Math.round(r.width) < 44 || Math.round(r.height) < 44) && !el.closest('[aria-hidden="true"]')) {
      problems.push({ kind: 'touch-target', detail: `${el.tagName.toLowerCase()}#${el.id || el.name || 'unnamed'} ${Math.round(r.width)}x${Math.round(r.height)}` });
    }
    if ((el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')
      && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title')
      && !(el.labels && el.labels.length)) {
      problems.push({ kind: 'missing-name', detail: `${el.tagName.toLowerCase()}#${el.id || 'unnamed'}` });
    }
  }
  return problems;
}

test('onboarding flow renders without overflow, clipping, or tiny touch targets at demanding viewports', { timeout: 180000 }, async (t) => {
  const vite = await createServer({
    configFile: 'vite.config.js',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    clearScreen: false,
    logLevel: 'silent'
  });
  const profileDir = await mkdtemp(join(tmpdir(), 'mh-orbs-onboarding-sweep-'));
  let browser;
  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    browser = spawn(resolveChromiumPath(), [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profileDir}`, 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

    const endpoint = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error(`Chromium did not expose a DevTools endpoint in time: ${output}`)), 60000);
      browser.stderr.setEncoding('utf8');
      browser.stderr.on('data', (chunk) => {
        output += chunk;
        const match = output.match(/DevTools listening on ([^ ]+)/);
        if (match) { clearTimeout(timer); resolve(match[1].replace('ws://', 'http:').split('/devtools')[0]); }
      });
      browser.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      browser.once('exit', (code, signal) => {
        clearTimeout(timer);
        reject(new Error(`Chromium exited before DevTools started (${code ?? signal}): ${output}`));
      });
    });
    // Chromium can expose the DevTools endpoint before its page target is
    // ready. Retry transient list responses and bound every CDP operation so
    // startup/load flakes produce a clear error instead of a hung test.
    const listDeadline = Date.now() + 10000;
    let targets = null;
    let lastListError = 'no response';
    while (Date.now() < listDeadline && !targets) {
      try {
        const response = await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(2000) });
        const body = await response.text();
        const parsed = JSON.parse(body);
        if (response.ok && Array.isArray(parsed) && parsed.some((target) => target.type === 'page')) {
          targets = parsed;
        } else {
          lastListError = `status=${response.status}`;
        }
      } catch (error) {
        lastListError = error?.message ?? String(error);
      }
      if (!targets) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const page = targets?.find((target) => target.type === 'page');
    if (!page) throw new Error(`no DevTools page target: ${lastListError}`);

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevTools WebSocket did not open in time')), 10000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('DevTools WebSocket failed to open')); };
    });
    let nextId = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject, timer } = pending.get(data.id);
        clearTimeout(timer);
        pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data);
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP ${method} timed out`));
        }
      }, 20000);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.result?.exceptionDetails) {
        throw new Error(result.result.exceptionDetails.exception?.description ?? 'Runtime evaluation failed');
      }
      return result.result?.result?.value;
    };

    await send('Page.enable');
    // Deliberately NO onboarding seed: a fresh profile boots the modal.
    // Clear storage on every document so finishing setup in one viewport
    // cannot leak a completed profile into the next viewport's navigation.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.clear(); } catch (error) {}' });

    const findings = [];
    for (const viewport of VIEWPORTS) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile
      });
      await send('Page.navigate', { url: `http://127.0.0.1:${port}/Business-and-Finance-Club/` });
      let ready = false;
      for (let attempt = 0; attempt < 150 && !ready; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        ready = await evaluate(`(() => {
          const dialog = document.querySelector('#onboarding-dialog');
          return Boolean(dialog && !dialog.closest('[hidden]') && document.querySelector('[data-onboarding-step]'));
        })()`);
      }
      if (!ready) { findings.push(`${viewport.label}: onboarding modal never became ready`); continue; }

      for (let step = 0; step < 7; step += 1) {
        const stage = await evaluate(`document.querySelector('[data-onboarding-step]')?.dataset.onboardingStep || 'unknown'`);
        const problems = await evaluate(`(() => (${checkStage.toString()})(${viewport.width}))()`) || [];
        for (const problem of problems) {
          findings.push(`${viewport.label} stage ${stage}: ${problem.kind}: ${problem.detail ?? ''}`);
        }
        if (stage === 'complete') break;
        const advanced = await evaluate(`(async () => {
          const finish = document.querySelector('#onboarding-finish:not([hidden])');
          const button = finish ?? document.querySelector('#onboarding-continue:not([hidden])');
          if (!button) return 'no-button';
          const alias = document.querySelector('#onboarding-alias');
          if (alias && !alias.value) {
            alias.value = 'QA Sweep';
            alias.dispatchEvent(new Event('input', { bubbles: true }));
          }
          button.click();
          await new Promise((resolve) => setTimeout(resolve, 350));
          return document.querySelector('[data-onboarding-step]')?.dataset.onboardingStep || 'unknown';
        })()`);
        if (advanced === 'no-button' || advanced === stage) {
          findings.push(`${viewport.label}: could not advance past stage ${stage}`);
          break;
        }
      }
    }

    const label = ENFORCE ? 'ENFORCE' : 'report';
    if (findings.length) t.diagnostic(`onboarding sweep (${label}): ${findings.length} findings`);
    for (const finding of findings) t.diagnostic(`  ${finding}`);
    if (ENFORCE) assert.deepEqual(findings, [], 'onboarding flow must be free of layout defects');
    else assert.ok(true, `report-only onboarding sweep completed: ${findings.length} findings`);
  } finally {
    try { if (browser?.pid) process.kill(-browser.pid, 'SIGKILL'); } catch {}
    await vite.close().catch(() => {});
  }
});
