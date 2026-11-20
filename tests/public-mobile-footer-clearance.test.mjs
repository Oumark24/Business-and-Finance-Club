import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';

import { collectResponsiveChecks } from './browser/qa-checks.mjs';

function setRect(element, { x = 0, y, width, height }) {
  element.getBoundingClientRect = () => ({
    x,
    y,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    width,
    height,
    toJSON: () => ({ x, y, width, height })
  });
}

function mobilePage(secondFooterLineY) {
  const browser = new Window();
  Object.defineProperty(browser, 'innerWidth', { value: 390, configurable: true });
  browser.document.body.innerHTML = `
    <div class="public-access-shell">
      <footer class="footer">
        <div class="footer-inner">
          <span style="display:block;visibility:visible;opacity:1">MH Orbs · Business &amp; Finance Club</span>
          <span style="display:block;visibility:visible;opacity:1">Member and financial information are not loaded in this public view.</span>
        </div>
      </footer>
      <nav id="public-mobile-primary-nav" aria-label="Primary navigation" style="display:grid;visibility:visible;opacity:1">
        <button type="button" style="display:block;visibility:visible;opacity:1">Home</button>
      </nav>
    </div>`;

  Object.defineProperty(browser.document.documentElement, 'scrollWidth', { value: 390, configurable: true });
  Object.defineProperty(browser.document.body, 'scrollWidth', { value: 390, configurable: true });
  setRect(browser.document.querySelector('#public-mobile-primary-nav'), { y: 781, width: 390, height: 63 });
  const [brand, publicCopy] = browser.document.querySelectorAll('.footer-inner > span');
  setRect(brand, { x: 12, y: 759, width: 194, height: 19 });
  setRect(publicCopy, { x: 12, y: secondFooterLineY, width: 366, height: 37 });
  setRect(browser.document.querySelector('button'), { x: 5, y: 789, width: 74, height: 48 });
  return browser;
}

test('mobile responsive checks flag footer copy hidden under fixed primary navigation', () => {
  const browser = mobilePage(795);
  try {
    const result = collectResponsiveChecks(browser.document, browser);
    assert.deepEqual(result.obscuredFooterContent, [
      'Member and financial information are not loaded in this public view.'
    ]);
    assert.equal(result.passed, false);
  } finally {
    browser.happyDOM.abort();
  }
});

test('mobile responsive checks allow footer text when it clears the fixed primary navigation', () => {
  const browser = mobilePage(735);
  try {
    const result = collectResponsiveChecks(browser.document, browser);
    assert.deepEqual(result.obscuredFooterContent, []);
    assert.equal(result.passed, true);
  } finally {
    browser.happyDOM.abort();
  }
});
