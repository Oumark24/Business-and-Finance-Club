import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';

function installWindowGlobals(window) {
  const keys = ['window', 'document', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const before = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const values = {
    window,
    document: window.document,
    MutationObserver: window.MutationObserver,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window)
  };
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  return () => {
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
}

test('topbar hides while scrolling down and returns on scroll-up or keyboard focus', async () => {
  const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
  const restoreGlobals = installWindowGlobals(window);
  window.matchMedia = () => ({ matches: false });
  window.document.body.innerHTML = '<header class="topbar"><button type="button">Menu</button></header>';
  Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });

  try {
    const moduleUrl = new URL('../src/features/motion/enhance.js', import.meta.url);
    moduleUrl.searchParams.set('test', `${Date.now()}-${Math.random()}`);
    const { initMotionEnhancements } = await import(moduleUrl.href);
    initMotionEnhancements();
    const topbar = window.document.querySelector('.topbar');

    assert.equal(topbar.classList.contains('is-hidden'), false, 'the header starts visible');
    window.scrollY = 120;
    window.dispatchEvent(new window.Event('scroll'));
    assert.equal(topbar.classList.contains('is-hidden'), true, 'downward scrolling hides the header');

    window.scrollY = 119;
    window.dispatchEvent(new window.Event('scroll'));
    assert.equal(topbar.classList.contains('is-hidden'), false, 'the first small upward scroll reveals the header');

    window.scrollY = 140;
    window.dispatchEvent(new window.Event('scroll'));
    assert.equal(topbar.classList.contains('is-hidden'), true, 'the header may hide again on downward scrolling');
    topbar.querySelector('button').focus();
    assert.equal(topbar.classList.contains('is-hidden'), false, 'keyboard focus brings the header back into view');

    window.scrollY = 0;
    window.dispatchEvent(new window.Event('scroll'));
    assert.equal(topbar.classList.contains('is-hidden'), false, 'the header stays visible at the top of the page');
  } finally {
    window.close();
    restoreGlobals();
  }
});


test('topbar stays visible when the system or Look Studio requests reduced motion', async () => {
  const controlWindow = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
  const restoreControlGlobals = installWindowGlobals(controlWindow);
  controlWindow.matchMedia = () => ({ matches: false });
  controlWindow.document.body.innerHTML = '<header class="topbar"><button type="button">Menu</button></header>';
  Object.defineProperty(controlWindow, 'scrollY', { configurable: true, writable: true, value: 0 });

  try {
    const moduleUrl = new URL('../src/features/motion/enhance.js', import.meta.url);
    moduleUrl.searchParams.set('test', `motion-control-${Date.now()}-${Math.random()}`);
    const { initMotionEnhancements } = await import(moduleUrl.href);
    initMotionEnhancements();
    controlWindow.scrollY = 120;
    controlWindow.dispatchEvent(new controlWindow.Event('scroll'));
    assert.equal(controlWindow.document.querySelector('.topbar').classList.contains('is-hidden'), true,
      'normal motion is an active control for the reduced-motion cases');
  } finally {
    controlWindow.close();
    restoreControlGlobals();
  }

  for (const preferenceSource of ['system', 'look-studio']) {
    const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
    const restoreGlobals = installWindowGlobals(window);
    window.matchMedia = (query) => ({ matches: preferenceSource === 'system' && query === '(prefers-reduced-motion: reduce)' });
    if (preferenceSource === 'look-studio') window.document.documentElement.dataset.lookMotion = 'reduced';
    window.document.body.innerHTML = '<header class="topbar"><button type="button">Menu</button></header>';
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });

    try {
      const moduleUrl = new URL('../src/features/motion/enhance.js', import.meta.url);
      moduleUrl.searchParams.set('test', `${preferenceSource}-${Date.now()}-${Math.random()}`);
      const { initMotionEnhancements } = await import(moduleUrl.href);
      initMotionEnhancements();
      window.scrollY = 120;
      window.dispatchEvent(new window.Event('scroll'));
      assert.equal(window.document.querySelector('.topbar').classList.contains('is-hidden'), false,
        `${preferenceSource} reduced motion keeps the topbar visible`);
    } finally {
      window.close();
      restoreGlobals();
    }
  }
});
