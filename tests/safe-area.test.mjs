import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compile } from 'svelte/compiler';
import { Window } from 'happy-dom';

const readProjectFile = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function blocksFor(css, selector) {
  const pattern = selector.split(/\s+/).map(escapeRegex).join('\\s+');
  const expression = new RegExp(`${pattern}\\s*\\{([^}]*)\\}`, 'g');
  return [...css.matchAll(expression)].map((match) => match[1]);
}

function firstBlock(css, selector) {
  return blocksFor(css, selector)[0] ?? '';
}

function declarations(block) {
  return new Map([...block.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const EXPECTED_VISIBLE_TOPBAR_CLEARANCE = 'calc(56px + max(4px, 24px) + 8px)';
const EXPECTED_HIDDEN_TOPBAR_CLEARANCE = 'max(4px, 24px)';

function applyAppStyles(window) {
  const mainJs = readProjectFile('src/main.js');
  const stylesheetNames = [...mainJs.matchAll(/import\s+['"]\.\/styles\/([^'"]+\.css)['"]/g)].map(([, name]) => name);
  const style = window.document.createElement('style');
  style.textContent = stylesheetNames.map((name) => readProjectFile(`src/styles/${name}`)).join('\n');
  window.document.head.append(style);
  window.document.documentElement.style.setProperty('--safe-area-top', '24px');
  window.document.body.innerHTML = '<div class="look-studio-page"><div class="look-preview-column"></div></div>';
}

function applyLookStudioComponentStyles(window) {
  const source = readProjectFile('src/pages/LookStudioPage.svelte');
  const { css } = compile(source, { filename: 'src/pages/LookStudioPage.svelte' });
  const style = window.document.createElement('style');
  style.textContent = css.code;
  window.document.head.append(style);
}

test('computed document scroll padding uses the shared compact-header clearance at every width', async () => {
  for (const width of [390, 760, 761, 820, 1024]) {
    const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
    try {
      await window.happyDOM.setViewport({ width, height: 844 });
      applyAppStyles(window);
      const style = window.getComputedStyle(window.document.documentElement);
      assert.equal(style.scrollPaddingBlockStart, EXPECTED_VISIBLE_TOPBAR_CLEARANCE, `anchor and focus scrolling at ${width}px should use the shared safe-area-aware header clearance`);
      assert.ok(
        style.scrollPaddingTop === '' || style.scrollPaddingTop === EXPECTED_VISIBLE_TOPBAR_CLEARANCE,
        `physical top padding at ${width}px must not conflict with the logical block-start value; got ${style.scrollPaddingTop}`,
      );
    } finally {
      await window.happyDOM.abort();
    }
  }
});

test('computed Overview sticky section navigation uses the shared dynamic scroll clearance at mobile, tablet, and desktop widths', async () => {
  for (const width of [390, 820, 1024]) {
    const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
    try {
      await window.happyDOM.setViewport({ width, height: 844 });
      applyAppStyles(window);
      applyLookStudioComponentStyles(window);
      window.document.body.innerHTML = '<header class="topbar"><div class="topbar-inner"></div></header><section id="overview-page"><nav class="overview-section-nav"></nav></section>';
      const nav = window.document.querySelector('.overview-section-nav');
      const style = window.getComputedStyle(nav);
      assert.equal(style.position, 'sticky', 'Overview navigation should remain sticky');
      assert.equal(style.top, EXPECTED_VISIBLE_TOPBAR_CLEARANCE, `Overview navigation at ${width}px should follow the visible topbar clearance; got ${style.top}`);
      window.document.documentElement.classList.add('topbar-hidden');
      const hiddenClearance = window.getComputedStyle(window.document.documentElement).getPropertyValue('--topbar-scroll-clearance').trim();
      assert.equal(hiddenClearance, EXPECTED_HIDDEN_TOPBAR_CLEARANCE, `Overview navigation at ${width}px should use the reduced shared clearance when the topbar hides`);
    } finally {
      await window.happyDOM.abort();
    }
  }
});

test('all Home anchor targets keep clearance for the compact topbar and sticky section navigation', () => {
  const overview = readProjectFile('src/pages/OverviewPage.svelte');
  assert.match(
    overview,
    /#shared-scenario-title\s*,\s*#budget-stress-title\s*,\s*#wallet-actions-title\s*\{[^}]*scroll-margin-top:\s*var\(--overview-anchor-clearance\)/s,
    'all three in-page destinations share a nonzero clearance token'
  );
  assert.match(overview, /--overview-anchor-clearance:\s*\d+px\s*;/, 'the page defines an explicit anchor clearance');
  assert.doesNotMatch(overview, /#budget-stress-title\s*\{\s*scroll-margin-top:\s*0px\s*;/s,
    'narrow screens must not remove the target offset');
});

test('computed Look Studio sticky preview uses the shared dynamic scroll clearance at mobile, tablet, and desktop widths', async () => {
  for (const width of [390, 820, 1024]) {
    const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/?page=look-studio' });
    try {
      await window.happyDOM.setViewport({ width, height: 844 });
      applyAppStyles(window);
      const preview = window.document.querySelector('.look-preview-column');
      const value = window.getComputedStyle(preview).top;
      assert.equal(value, EXPECTED_VISIBLE_TOPBAR_CLEARANCE, `sticky preview at ${width}px should follow the visible topbar clearance; got ${value}`);
      window.document.documentElement.classList.add('topbar-hidden');
      const hiddenClearance = window.getComputedStyle(window.document.documentElement).getPropertyValue('--topbar-scroll-clearance').trim();
      assert.equal(hiddenClearance, EXPECTED_HIDDEN_TOPBAR_CLEARANCE, `sticky preview at ${width}px should use the reduced shared clearance when the topbar hides`);
    } finally {
      await window.happyDOM.abort();
    }
  }
});

test('production entry opts into viewport-fit=cover', () => {
  const path = 'index.html';
  const html = readProjectFile(path);
  assert.match(html, /<meta\s+name="viewport"\s+content="[^"]*viewport-fit=cover[^"]*">/i, `${path} must expose the device safe area`);
});

test('safe-area design tokens define all four edges with a zero fallback', () => {
  const root = declarations(firstBlock(readProjectFile('src/styles/tokens.css'), ':root'));
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.equal(root.get(`--safe-area-${edge}`), `env(safe-area-inset-${edge}, 0px)`, `the ${edge} inset should fall back to zero when unsupported`);
  }
});

test('root document disables overscroll chaining', async () => {
  const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
  try {
    applyAppStyles(window);
    const rootStyle = window.getComputedStyle(window.document.documentElement);
    assert.equal(
      rootStyle.getPropertyValue('overscroll-behavior'),
      'none',
      'the root document should prevent overscroll chaining'
    );
  } finally {
    await window.happyDOM.abort();
  }
});

test('root document delegates tap highlight to the transparent design token', () => {
  const html = declarations(firstBlock(readProjectFile('src/styles/base.css'), 'html'));
  const tokens = declarations(firstBlock(readProjectFile('src/styles/tokens.css'), ':root'));

  assert.equal(html.get('-webkit-tap-highlight-color'), 'var(--tap-highlight)');
  assert.equal(tokens.get('--tap-highlight'), 'transparent');
});

test('sticky header and document scrolling account for the top and side insets', () => {
  const base = readProjectFile('src/styles/base.css');
  const shell = readProjectFile('src/styles/shell.css');
  const pages = readProjectFile('src/styles/pages.css');
  const responsive = readProjectFile('src/styles/responsive.css');
  const html = declarations(firstBlock(base, 'html'));
  const topbar = declarations(firstBlock(shell, '.topbar'));
  const wrap = declarations(firstBlock(shell, '.wrap'));
  const portalRail = declarations(firstBlock(shell, '#portal-view > .portal-nav'));
  const portalRailHeight = declarations(blocksFor(shell, '.portal-nav').find((block) => declarations(block).has('max-height')) ?? '');
  const publicRail = declarations(firstBlock(pages, '.public-desktop-nav'));
  const mobileHtml = blocksFor(responsive, 'html');

  assert.equal(html.get('scroll-padding-block-start'), 'var(--topbar-scroll-clearance)');
  assert.equal(html.get('scroll-padding-inline'), 'var(--safe-area-left) var(--safe-area-right)');
  assert.equal(topbar.get('padding-block-start'), 'max(var(--space-1), var(--safe-area-top))');
  assert.equal(wrap.get('padding-inline'), 'max(var(--page-gutter), var(--safe-area-left)) max(var(--page-gutter), var(--safe-area-right))');
  assert.equal(portalRail.get('top'), 'calc(92px + var(--safe-area-top))');
  assert.equal(portalRailHeight.get('max-height'), 'calc(100vh - 112px - var(--safe-area-top) - var(--safe-area-bottom))');
  assert.equal(publicRail.get('top'), 'calc(92px + var(--safe-area-top))');
  assert.equal(publicRail.get('max-height'), 'calc(100vh - 112px - var(--safe-area-top) - var(--safe-area-bottom))');
  assert.ok(mobileHtml.every((block) => !declarations(block).has('scroll-padding-block-start')), 'mobile scroll padding should use the same shared header token rather than a stale override');
  assert.match(responsive, /main\.wrap\s*\{[^}]*padding-block:\s*22px\s+calc\(48px\s*\+\s*var\(--layout-mobile-bottom-space\)\s*\+\s*var\(--space-4\)\)/s, 'main content should reserve the tabbar and its safe-area inset');
});

test('shared page frame applies independent safe-area maxima without an extra viewport gutter', () => {
  const shell = readProjectFile('src/styles/shell.css');
  const wrap = declarations(firstBlock(shell, '.wrap'));

  assert.equal(wrap.get('width'), 'min(100%, 1280px)', 'the frame should not add a second fixed viewport gutter');
  assert.equal(wrap.get('margin-inline'), 'auto', 'the max-width frame should remain centered');
  assert.equal(
    wrap.get('padding-inline'),
    'max(var(--page-gutter), var(--safe-area-left)) max(var(--page-gutter), var(--safe-area-right))',
    'each side should use its larger page-gutter or device-safe-area value'
  );
});

test('mobile page frame does not subtract a second fixed gutter before its padding', () => {
  const responsive = readProjectFile('src/styles/responsive.css');
  const mobileWrap = declarations(firstBlock(responsive, '.wrap'));

  assert.equal(
    mobileWrap.get('width'),
    'min(100%, 560px)',
    'the mobile width should let the canonical 16px gutter come from frame padding only'
  );
});

test('page-gutter token is 16px below 760px and 24px from 760px upward', async () => {
  for (const { width, expected } of [
    { width: 390, expected: '16px' },
    { width: 759, expected: '16px' },
    { width: 760, expected: '24px' },
    { width: 761, expected: '24px' },
    { width: 1024, expected: '24px' },
  ]) {
    const window = new Window({ url: 'https://club.test/Business-and-Finance-Club/' });
    try {
      await window.happyDOM.setViewport({ width, height: 844 });
      applyAppStyles(window);
      const gutter = window.getComputedStyle(window.document.documentElement).getPropertyValue('--page-gutter').trim();
      assert.equal(gutter, expected, `page gutter at ${width}px should follow the canonical breakpoint; got ${gutter}`);
    } finally {
      await window.happyDOM.abort();
    }
  }
});

test('mobile drawer and bottom navigation keep controls inside all relevant safe edges', () => {
  const responsive = readProjectFile('src/styles/responsive.css');
  const drawer = firstBlock(responsive, '#portal-view > .portal-nav');
  const navBlocks = blocksFor(responsive, '.mobile-bottom-nav');
  const bottomNav = declarations(navBlocks.find((block) => block.includes('position: fixed')) ?? '');
  const compactNav = declarations(navBlocks.find((block) => block.includes('padding-inline:')) ?? '');

  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.ok(drawer.includes(`var(--safe-area-${edge})`), `drawer content should respect the ${edge} inset`);
  }
  for (const edge of ['left', 'right', 'bottom']) {
    assert.ok([...bottomNav.values()].some((value) => value.includes(`var(--safe-area-${edge})`)), `bottom navigation should respect the ${edge} inset`);
  }
  assert.ok([...compactNav.values()].some((value) => value.includes('var(--safe-area-left)')));
  assert.ok([...compactNav.values()].some((value) => value.includes('var(--safe-area-right)')));
});

test('public floating controls and the Look Studio toast stay within safe areas', () => {
  const pages = readProjectFile('src/styles/pages.css');
  const lookStudio = readProjectFile('src/pages/LookStudioPage.svelte');
  const skipLink = declarations(firstBlock(pages, '.public-skip-link'));
  const secondaryNav = declarations(firstBlock(pages, '.public-secondary-nav:not([hidden])'));
  const toast = declarations(firstBlock(lookStudio, '.look-undo-toast'));

  assert.match(skipLink.get('top') ?? '', /var\(--safe-area-top\)/);
  assert.match(skipLink.get('left') ?? '', /var\(--safe-area-left\)/);
  assert.match(secondaryNav.get('inset') ?? '', /var\(--safe-area-right\).*var\(--safe-area-bottom\)/);
  assert.match(toast.get('inset-inline') ?? '', /var\(--safe-area-left\).*var\(--safe-area-right\)/);
  assert.match(toast.get('bottom') ?? '', /var\(--safe-area-bottom\)/);
  assert.equal(toast.get('max-width'), 'min(calc(92vw - var(--safe-area-left) - var(--safe-area-right)), 480px)');
});
