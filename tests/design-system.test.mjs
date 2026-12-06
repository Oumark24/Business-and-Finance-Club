import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { accessibleName, contrastRatio } from './browser/qa-checks.mjs';

function readProjectFile(relativePath) {
  try {
    return readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

function declarationsFor(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) return new Map();
  return new Map([...match[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

function parseHex(value) {
  if (!/^#[\da-f]{6}$/i.test(value)) return null;
  return [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255);
}

function luminance(hex) {
  const channels = parseHex(hex);
  if (!channels) return null;
  const linear = (value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const [red, green, blue] = channels.map(linear);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function tokenContrastRatio(first, second) {
  const values = [luminance(first), luminance(second)];
  if (values.some((value) => value === null)) return null;
  values.sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('browser contrast helper distinguishes passing and failing WCAG AA text colors', () => {
  assert.ok(contrastRatio('#767676', '#ffffff') >= 4.5);
  assert.ok(contrastRatio('#777777', '#ffffff') < 4.5);
});

test('browser accessible-name helper uses labels and ARIA text, not placeholders', () => {
  const window = new Window();
  window.document.body.innerHTML = `
    <label for="report-name">Report name</label>
    <input id="report-name" placeholder="Type a name">
    <input id="search-only" placeholder="Search">
    <span id="save-label">Save look</span>
    <button id="save" aria-labelledby="save-label"><svg aria-hidden="true"></svg></button>
  `;

  assert.equal(accessibleName(window.document.getElementById('report-name')), 'Report name');
  assert.equal(accessibleName(window.document.getElementById('search-only')), '');
  assert.equal(accessibleName(window.document.getElementById('save')), 'Save look');
  window.happyDOM.abort();
});

test('semantic dark and light themes keep normal and muted text at WCAG AA contrast', () => {
  const css = readProjectFile('src/styles/tokens.css');
  const dark = declarationsFor(css, ':root');
  const light = declarationsFor(css, ':root[data-look-light="day"]');
  const themeRequired = [
    '--color-canvas',
    '--color-surface-solid',
    '--color-text',
    '--color-text-muted',
    '--color-accent',
    '--color-on-accent',
    '--color-focus-ring'
  ];
  const sharedRequired = ['--space-1', '--radius-panel', '--glass-blur', '--duration-standard'];

  assert.deepEqual(sharedRequired.filter((token) => !dark.has(token)), [], 'base theme is missing shared design tokens');
  for (const [name, theme] of [['dark', dark], ['light', light]]) {
    const missing = themeRequired.filter((token) => !theme.has(token));
    assert.deepEqual(missing, [], `${name} theme is missing semantic tokens: ${missing.join(', ')}`);
    for (const [foreground, background] of [
      ['--color-text', '--color-canvas'],
      ['--color-text-muted', '--color-canvas'],
      ['--color-text', '--color-surface-solid'],
      ['--color-text-muted', '--color-surface-solid']
    ]) {
      const ratio = tokenContrastRatio(theme.get(foreground), theme.get(background));
      assert.ok(ratio >= 4.5, `${name} ${foreground} on ${background} must meet 4.5:1; got ${ratio}`);
    }
    const actionContrast = tokenContrastRatio(theme.get('--color-on-accent'), theme.get('--color-accent'));
    assert.ok(actionContrast >= 4.5, `${name} action text on accent must meet 4.5:1; got ${actionContrast}`);
  }
});

test('product entry imports product-owned styles only, never the public preview stylesheet', () => {
  const source = readProjectFile('src/main.js');
  const imports = [...source.matchAll(/^import\s+['"]([^'"]+\.css)['"];?$/gm)].map(([, path]) => path);
  assert.deepEqual(imports, [
    './styles/tokens.css',
    './styles/base.css',
    './styles/shell.css',
    './styles/components.css',
    './styles/pages.css',
    './styles/look-studio.css',
    './styles/responsive.css',
    './styles/motion.css',
    './styles/accessibility.css'
  ], 'the canonical app must load only its ordered product-owned style modules');
});

test('Admin warning and explanatory copy stay readable without enlarging metric notes', () => {
  const window = new Window();
  const css = [
    'src/styles/tokens.css',
    'src/styles/components.css',
    'src/styles/pages.css'
  ].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);

  const makeStyledNode = (tagName, className) => {
    const node = window.document.createElement(tagName);
    node.className = className;
    window.document.body.append(node);
    return node;
  };
  const warning = makeStyledNode('div', 'status-box demo-admin-warning');
  const explanation = makeStyledNode('span', 'admin-module-copy');
  const metricNote = makeStyledNode('span', 'admin-metric-note');

  const warningStyle = window.getComputedStyle(warning);
  assert.equal(warningStyle.maxWidth, '68ch', 'Admin privacy warning should have a readable line measure');
  assert.equal(warningStyle.lineHeight, '1.55', 'Admin privacy warning should keep comfortable leading');

  const explanationStyle = window.getComputedStyle(explanation);
  assert.equal(explanationStyle.fontSize, '14px', 'Admin explanations should use the existing small text token');
  assert.equal(explanationStyle.lineHeight, '1.55', 'Admin explanations should keep comfortable leading');

  const metricNoteStyle = window.getComputedStyle(metricNote);
  assert.equal(metricNoteStyle.fontSize, '12px', 'compact metric notes should retain their metadata size');
  assert.equal(metricNoteStyle.lineHeight, '1.5', 'compact metric notes should retain their existing rhythm');
  window.happyDOM.abort();
});

test('card introductions stay within a readable line measure', () => {
  const window = new Window();
  const css = ['src/styles/tokens.css', 'src/styles/components.css'].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);

  const intro = window.document.createElement('p');
  intro.className = 'card-intro';
  intro.textContent = 'This roster starts blank and contains only public aliases and club roles. Changes stay in this browser until shared storage is connected.';
  window.document.body.append(intro);

  const introStyle = window.getComputedStyle(intro);
  assert.equal(introStyle.maxWidth, '68ch', 'long card introductions should not span the full desktop card width');
  window.happyDOM.abort();
});

test('sidebar navigation group labels use the readable 12px metadata size', () => {
  const window = new Window();
  const css = ['src/styles/tokens.css', 'src/styles/shell.css', 'src/styles/responsive.css']
    .map(readProjectFile)
    .join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);

  const label = window.document.createElement('span');
  label.className = 'nav-group-label';
  label.textContent = 'My economy';
  window.document.body.append(label);

  assert.equal(window.getComputedStyle(label).fontSize, '12px', 'navigation group labels should not remain below the compact text token');
  window.happyDOM.abort();
});

test('mobile bottom-navigation labels retain the 12px text floor at phone widths', () => {
  const css = ['src/styles/tokens.css', 'src/styles/base.css', 'src/styles/responsive.css']
    .map(readProjectFile)
    .join('\n');

  for (const width of [320, 480]) {
    const window = new Window({ width, height: 844 });
    const style = window.document.createElement('style');
    style.textContent = css;
    window.document.head.append(style);

    const tab = window.document.createElement('button');
    tab.className = 'mobile-nav-tab';
    const label = window.document.createElement('span');
    label.textContent = 'Activity';
    tab.append(label);
    window.document.body.append(tab);

    const fontSize = Number.parseFloat(window.getComputedStyle(tab).fontSize);
    assert.ok(fontSize >= 12, `mobile nav labels should be at least 12px at ${width}px; got ${fontSize}px`);
    window.happyDOM.abort();
  }
});

test('portal sidebar spans only its active page and status row', () => {
  const css = readProjectFile('src/styles/shell.css');
  assert.match(css, /#portal-view\s*>\s*\.portal-nav\s*\{[^}]*grid-row:\s*1\s*\/\s*span\s*2\s*;/s);
});

test('MH Orbs home link keeps a 44px minimum touch target at desktop widths', () => {
  const css = readProjectFile('src/styles/shell.css');
  assert.match(css, /\.brand\s*\{[^}]*min-height:\s*44px\s*;/s);
});

test('mobile MH Orbs home link preserves a 44px minimum touch target', () => {
  const css = readProjectFile('src/styles/responsive.css');
  assert.match(css, /\.brand\s*\{[^}]*min-height:\s*44px\s*;/s);
});

test('mobile menu button keeps a 44px minimum touch target at narrow phone widths', () => {
  const window = new Window({ width: 390, height: 844 });
  const css = ['src/styles/tokens.css', 'src/styles/shell.css', 'src/styles/responsive.css']
    .map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);

  const button = window.document.createElement('button');
  button.className = 'nav-toggle';
  window.document.body.append(button);
  const bounds = window.getComputedStyle(button);

  assert.ok(Number.parseFloat(bounds.width) >= 44, `menu width should be at least 44px; got ${bounds.width}`);
  assert.ok(Number.parseFloat(bounds.height) >= 44, `menu height should be at least 44px; got ${bounds.height}`);
  window.happyDOM.abort();
});
