import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const appJs = readFileSync(fileURLToPath(new URL('../app.js', import.meta.url)), 'utf8');

test('edge swipe opens the drawer; drawer swipe closes it; pages are not page-swiped', () => {
  assert.match(appJs, /touch\.clientX > openEdgePx/, 'edge tracking starts only from the left rail');
  assert.match(appJs, /translateX\(\$\{\(progress - 1\) \* width\}px\)/, 'drawer previews under the finger when opening');
  assert.match(appJs, /endSwipe\(swipeTracking && \(dx < -72/, 'drawer dismiss commits on drag or flick');
  assert.match(appJs, /endOpenDrag\(openTracking && \(dx \/ \(openWidth\(\) \* 0\.6\) > 0\.25/, 'open commits on distance or flick');
  assert.ok(appJs.includes("document.addEventListener('touchmove', (event) => {
    if ("), 'document-level gesture listener present');
  assert.match(appJs, /Math\.abs\(dx\) <= Math\.abs\(dy\)/, 'vertical drag wins, so scrolling is never hijacked');
});

test('the bottom bar has no More button; the gesture and a programmatic event open the menu', () => {
  const bottomNav = readFileSync(fileURLToPath(new URL('../src/components/MobileBottomNavigation.svelte', import.meta.url)), 'utf8');
  assert.doesNotMatch(bottomNav, /mobile-nav-more|nav-toggle|CircleEllipsis/);
  assert.equal([...bottomNav.matchAll(/<button\b/g)].length, 4);
  assert.match(appJs, /mh-orbs:open-nav/, 'programmatic open event is supported');
  assert.match(appJs, /touch\.clientX > openEdgePx/, 'edge swipe opens the drawer');
  const css = readFileSync(fileURLToPath(new URL('../src/styles/responsive.css', import.meta.url)), 'utf8');
  assert.match(css, /repeat\(4, minmax\(0, 1fr\)\)/, 'bottom bar is a four-column grid');
  assert.doesNotMatch(css, /mobile-nav-more/);
  assert.match(css, /app-shell::before/, 'edge affordance rail is present');
});
