import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { accessibleName, contrastRatio } from './browser/qa-checks.mjs';
import { DEFAULT_PREFERENCES, PREFERENCES_SCHEMA_VERSION, PREFERENCES_STORAGE_KEY } from '../src/features/look-studio/store.js';
import { applyPreferences } from '../src/features/look-studio/apply.js';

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

test('MH Orbs home link uses the canonical visual touch target at desktop widths', () => {
  const css = readProjectFile('src/styles/shell.css');
  assert.match(css, /\.brand\s*\{[^}]*min-height:\s*var\(--touch-min\)\s*;/s);
});

test('mobile MH Orbs home link preserves the canonical visual touch target', () => {
  const css = readProjectFile('src/styles/responsive.css');
  // Mobile navigation targets prefer the 48px floor (DESIGN.md), above the
  // general --touch-min (44px) guarantee the desktop top bar provides.
  assert.match(css, /\.brand\s*\{[^}]*min-height:\s*48px\s*;/s);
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

function declarationsForSelectorList(css, selector) {
  const index = css.indexOf(selector);
  if (index < 0) return new Map();
  const open = css.indexOf('{', index);
  const close = css.indexOf('}', open);
  if (open < 0 || close < 0) return new Map();
  return new Map([...css.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

test('semantic tokens expose approved deep-navy defaults and a layered light palette', () => {
  const css = readProjectFile('src/styles/tokens.css');
  const dark = declarationsFor(css, ':root');
  const light = declarationsForSelectorList(css, ':root[data-look-light="day"]');

  assert.equal(dark.get('--color-canvas'), '#080d18', 'dark canvas should use deep navy rather than pure black');
  assert.equal(dark.get('--color-surface-solid'), '#111a2c', 'dark panels should use the approved solid surface');
  assert.equal(dark.get('--look-style-panel-fill'), 'var(--color-surface-solid)', 'the default Look Studio panel material should be solid-first');
  assert.equal(dark.get('--glass-fallback-surface'), 'var(--color-surface-solid)', 'optional glass should retain its opaque fallback');
  assert.equal(dark.get('--surface'), 'var(--color-surface-solid)', 'the legacy surface alias should resolve to the solid surface');

  assert.equal(light.get('--color-canvas'), '#eef3f8', 'light canvas should use the approved neutral palette');
  assert.equal(light.get('--color-surface-solid'), '#ffffff', 'light solid surface should remain white');
  assert.equal(light.get('--color-surface-raised'), '#f5f8fc', 'light raised surfaces should be visibly layered');

  const legacyAliases = [
    '--canvas', '--surface', '--surface-quiet', '--surface-muted', '--control-bg', '--topbar-bg',
    '--ink', '--muted', '--faint', '--line', '--line-strong', '--gold', '--gold-bright',
    '--accent-fill', '--accent-ink', '--accent-soft', '--accent-line', '--ring', '--blue',
    '--green', '--red', '--shadow', '--rail', '--rail-hover', '--rail-text', '--rail-muted',
    '--warning-soft', '--danger-soft', '--success-soft', '--art-one', '--art-two'
  ];
  for (const alias of legacyAliases) {
    assert.ok(dark.get(alias)?.includes('var('), `${alias} should remain a semantic compatibility alias`);
  }
});

test('Look Studio defaults to solid-first Minimalism while retaining the v1 preference and override contract', () => {
  const window = new Window();
  const root = window.document.documentElement;
  const minimalism = declarationsFor(readProjectFile('src/styles/look-studio.css'), ':root[data-look-style="minimalism"]');
  const defaults = applyPreferences(root, DEFAULT_PREFERENCES, 'overview');

  assert.equal(PREFERENCES_STORAGE_KEY, 'mh-orbs-product-look-studio:v1');
  assert.equal(PREFERENCES_SCHEMA_VERSION, 1);
  assert.equal(DEFAULT_PREFERENCES.schemaVersion, 1);
  assert.equal(defaults.style, 'minimalism');
  assert.equal(defaults.colors.primary, '#ffad72');
  assert.equal(defaults.colors.secondary, '#aeb9c9');
  assert.equal(defaults.colors.accent, '#ffd2a9');
  assert.equal(root.style.getPropertyValue('--look-glass-blur'), '0px');
  assert.equal(minimalism.get('--look-style-panel-fill'), 'var(--color-surface-solid)');
  assert.equal(minimalism.get('--look-style-blur-cap'), '0px');
  assert.equal(root.style.getPropertyValue('--look-radius'), '22px');

  const savedPreferences = {
    ...DEFAULT_PREFERENCES,
    global: { ...DEFAULT_PREFERENCES.global, radius: 18, colors: { ...DEFAULT_PREFERENCES.global.colors, primary: '#2255aa' } },
    pageOverrides: { savings: { radius: 24 } }
  };
  applyPreferences(root, savedPreferences, 'savings');
  assert.equal(root.style.getPropertyValue('--look-radius'), '24px', 'a saved page override should still win over the default radius');
  assert.equal(root.style.getPropertyValue('--look-color-primary'), '#2255aa', 'custom Look Studio colors should remain effective');
  window.happyDOM.abort();
});

test('every route shares one flat canvas while the Look Studio art control still reaches the root', () => {
  const window = new Window();
  const css = ['src/styles/tokens.css', 'src/styles/base.css'].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);
  const root = window.document.documentElement;
  applyPreferences(root, DEFAULT_PREFERENCES, 'overview');
  const overviewBackground = window.getComputedStyle(window.document.body).backgroundImage;
  applyPreferences(root, DEFAULT_PREFERENCES, 'savings');

  // The corrected token system declares exactly one canvas: --color-canvas plus
  // the shared --art-one/--art-two ambient pair. The retired per-page
  // --screen-atmosphere environments must stay gone.
  assert.doesNotMatch(css, /--screen-atmosphere/, 'per-page atmosphere environments stay retired');
  const bodyRule = css.match(/body\s*\{[^}]*\}/)?.[0] ?? '';
  assert.match(bodyRule, /background-image:\s*var\(--art-one\),\s*var\(--art-two\)/, 'the body paints the shared canvas art tokens');
  assert.match(overviewBackground, /radial-gradient|none/, 'the computed canvas resolves the shared art');

  const artlessPreferences = { ...DEFAULT_PREFERENCES, global: { ...DEFAULT_PREFERENCES.global, art: 'none' } };
  applyPreferences(root, artlessPreferences, 'overview');
  assert.equal(root.dataset.lookArt, 'none', 'the existing art preference must still reach the application root');
  assert.equal(window.getComputedStyle(root).getPropertyValue('--art-one').trim(), 'none', 'art none resolves to no decorative gradient');
  window.happyDOM.abort();
});

test('reduced-transparency users receive solid surfaces instead of refraction or blur', () => {
  const css = ['src/styles/components.css', 'src/styles/accessibility.css'].map(readProjectFile).join('\n');

  assert.match(css, /@media\s*\(prefers-reduced-transparency:\s*reduce\)/, 'the system should honor the reduced-transparency preference');
  assert.match(css, /prefers-reduced-transparency:\s*reduce[\s\S]*?backdrop-filter:\s*none\s*!important/i, 'reduced transparency must remove backdrop blur');
  assert.match(css, /prefers-reduced-transparency:\s*reduce[\s\S]*?background(?:-color)?:\s*(?:var\(--color-surface-solid\)|#222735)/i, 'reduced transparency must use a readable, nearly opaque surface');
  assert.match(css, /@media\s*\(prefers-reduced-transparency:\s*reduce\)[\s\S]*?body\s*\{[^}]*background-image:\s*none\s*!important/s, 'reduced transparency must remove the page atmosphere and art layers');
});

test('PWA browser chrome and install surface use the dark canvas color', () => {
  const html = readProjectFile('index.html');
  const manifest = JSON.parse(readProjectFile('public/manifest.webmanifest'));

  assert.match(html, /<meta\s+name="theme-color"\s+content="#080d18"\s+media="\(prefers-color-scheme: dark\)">/i);
  assert.match(html, /<meta\s+name="theme-color"\s+content="#f2f2f7"\s+media="\(prefers-color-scheme: light\)">/i);
  assert.equal(manifest.theme_color, '#080d18');
  assert.equal(manifest.background_color, '#080d18');
});

test('first-run onboarding keeps essential copy on a readable low-blur surface', () => {
  const source = readProjectFile('src/components/OnboardingWelcome.svelte');

  assert.match(source, /\.onboarding-form,\s*\.onboarding-complete\s*\{[^}]*background-color:\s*var\(--color-surface-raised\);/s);
  assert.match(source, /backdrop-filter:\s*blur\(min\(var\(--look-glass-blur,\s*var\(--glass-blur\)\),\s*4px\)\)\s+saturate\(170%\)/);
  assert.match(source, /\.onboarding-stage-copy h2\[tabindex="-1"\]:focus,[\s\S]*?outline:\s*2px solid var\(--color-focus-ring\)/);
  assert.match(source, /@media\s*\(min-width:\s*361px\)\s*and\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.onboarding-choice-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
});

test('default app typography separates Manrope headings and financial figures from DM Sans body text', () => {
  const window = new Window();
  const css = [
    'src/styles/tokens.css',
    'src/styles/base.css',
    'src/styles/components.css',
    'src/styles/pages.css'
  ].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);
  window.document.body.innerHTML = `
    <h1>Monthly outlook</h1>
    <div class="balance-amount">$1,500.00</div>
    <strong class="admin-metric-value">$12,500</strong>
  `;
  applyPreferences(window.document.documentElement, DEFAULT_PREFERENCES, 'overview');

  const bodyFont = window.getComputedStyle(window.document.body).fontFamily;
  const title = window.getComputedStyle(window.document.querySelector('h1'));
  const balance = window.getComputedStyle(window.document.querySelector('.balance-amount'));
  const metric = window.getComputedStyle(window.document.querySelector('.admin-metric-value'));

  assert.match(bodyFont, /DM Sans/, 'general UI text should remain DM Sans');
  assert.match(title.fontFamily, /Manrope/, 'page headings should use Manrope');
  assert.match(balance.fontFamily, /Manrope/, 'balances should use Manrope');
  assert.match(metric.fontFamily, /Manrope/, 'Admin financial values should use Manrope');
  assert.match(balance.fontVariantNumeric, /tabular-nums/, 'balances should keep aligned financial numerals');
  window.happyDOM.abort();
});

test('financial headline scale and standard easing match the approved token system', () => {
  const tokens = readProjectFile('src/styles/tokens.css');
  const components = readProjectFile('src/styles/components.css');

  // The featured balance is the one expressive display size (DESIGN.md), driven
  // by the --font-size-hero token, and motion uses the shared easing tokens.
  assert.match(tokens, /--ease-standard:\s*cubic-bezier\(0\.2,\s*0\.75,\s*0\.25,\s*1\)/);
  assert.match(tokens, /--font-size-hero:\s*clamp\(/);
  assert.match(components, /\.balance-amount\s*\{[^}]*font-size:\s*var\(--font-size-hero\)/s);
  assert.match(components, /\.balance-amount\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
});

test('Profile progress and Savings goal panels keep their content inset on solid surfaces', () => {
  const css = ['src/styles/components.css', 'src/styles/pages.css'].map(readProjectFile).join('\n');

  // Glass outlines are retired; insets come from the spacing scale on solid
  // panels: the Profile progress panel keeps its 24px top rhythm, and savings
  // goal cards use the shared lesson-card geometry.
  assert.match(css, /#personal-progress-panel\s*\{[^}]*margin-top:\s*24px/s);
  assert.match(css, /#personal-progress-panel\s*\{[^}]*padding:\s*var\(--space-5\)/s);
  assert.match(css, /#savings-page \.mh-lesson\s*\{[^}]*padding:\s*var\(--space-4\)/s);
});


test('shared route page titles preserve the specified responsive 36–48px range', () => {
  const tokens = declarationsFor(readProjectFile('src/styles/tokens.css'), ':root');
  const titleScale = tokens.get('--font-size-page-title');

  assert.equal(titleScale, 'clamp(2.25rem, 4vw, 3rem)', 'page titles should clamp between 36px and 48px at the 16px root size');
});

test('primary buttons keep the specified vertical and horizontal padding', () => {
  const window = new Window();
  const css = ['src/styles/tokens.css', 'src/styles/components.css'].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);

  const button = window.document.createElement('button');
  button.className = 'btn btn-primary';
  button.textContent = 'Save';
  window.document.body.append(button);
  const computed = window.getComputedStyle(button);

  assert.equal(computed.paddingTop, '12px', 'primary actions should have at least the specified 12px vertical padding');
  assert.equal(computed.paddingRight, '16px', 'primary actions should retain the specified 16px horizontal padding');
  assert.equal(computed.borderRadius, '14px', 'primary action corners should use the canonical button radius');
  window.happyDOM.abort();
});


test('admin roster primary actions retain the shared primary-button padding', () => {
  const window = new Window();
  const css = ['src/styles/tokens.css', 'src/styles/components.css', 'src/styles/pages.css'].map(readProjectFile).join('\n');
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.append(style);
  window.document.body.innerHTML = '<div class="admin-member-controls"><button class="btn btn-primary">Add alias to roster</button></div>';
  const button = window.getComputedStyle(window.document.querySelector('.admin-member-controls .btn-primary'));

  assert.equal(button.paddingTop, '12px', 'admin roster actions should keep the specified vertical padding');
  assert.equal(button.paddingLeft, '16px', 'admin roster actions should keep the specified horizontal padding');
  window.happyDOM.abort();
});

test('shared styles carry no pre-redesign palette remnants', () => {
  // tokens.css is the semantic source: it legitimately declares the accent and
  // ambient rgba values. Scan the consuming stylesheets for retired literals.
  const css = [
    'src/styles/base.css',
    'src/styles/components.css',
    'src/styles/pages.css',
    'src/styles/shell.css',
    'src/styles/responsive.css',
    'src/styles/look-studio.css',
    'src/styles/motion.css',
    'src/styles/accessibility.css'
  ].map(readProjectFile).join('\n');

  assert.doesNotMatch(css, /rgba\(\s*223\s*,\s*189\s*,\s*118/, 'the retired gold accent must not linger in shared styles');
  assert.doesNotMatch(css, /rgba\(\s*127\s*,\s*127\s*,\s*127/, 'neutral grays must come from tokens, not scattered literals');
  assert.doesNotMatch(css, /#54d6a0|#ff8585|#f59e0b|#38bdf8/i, 'retired status and fallback colors must not linger in shared styles');
});

test('submit buttons expose the specified async state treatments', () => {
  const css = ['src/styles/components.css', 'src/styles/motion.css'].map(readProjectFile).join('\n');

  assert.match(css, /\.btn\[aria-busy="true"\]::after/, 'loading buttons must render an inline spinner');
  assert.match(css, /btn-spin 700ms linear infinite/, 'the spinner rotates at the specified 700ms cadence');
  assert.match(css, /\.btn\[data-state="success"\][^}]*--color-positive/, 'success uses the specified green edge');
  assert.match(css, /\.btn\[data-state="error"\][^}]*--color-negative/, 'error uses the specified red edge');
  assert.match(css, /btn-nudge 280ms var\(--ease-standard\)/, 'error nudges once with the standard easing');
  assert.match(css, /\.btn:disabled,[\s\S]{0,120}border-style:\s*dashed/, 'disabled buttons keep the dashed edge');
  assert.match(css, /\.btn-primary:hover:not\(:disabled\):not\(\[aria-busy="true"\]\)\s*\{\s*transform:\s*translateY\(-1px\)/, 'primary hover lifts by the specified 1px');
  assert.match(css, /\.btn-primary:hover[^{]*::before[^{]*\{[^}]*opacity:\s*1/, 'primary hover sweeps the sheen highlight');
  assert.match(css, /@media \(hover: hover\)[\s\S]*\.btn-primary::before/, 'the sheen only applies on hover-capable pointers');
});

test('toasts mirror action feedback at the top center without covering navigation', () => {
  const css = ['src/styles/components.css', 'src/styles/tokens.css', 'src/styles/accessibility.css'].map(readProjectFile).join('\n');

  assert.match(css, /\.toast-stack\s*\{[^}]*position:\s*fixed/, 'the toast stack is a fixed overlay');
  assert.match(css, /\.toast-stack\s*\{[^}]*top:\s*calc\(80px/, 'toasts sit below the 72px top bar, clear of navigation');
  assert.match(css, /\.toast-stack\s*\{[^}]*left:\s*50%/, 'toasts are centered');
  assert.match(css, /\.toast-stack\s*\{[^}]*z-index:\s*var\(--layer-toast\)/, 'toasts layer through a token');
  assert.match(css, /--layer-toast:\s*110/, 'the toast layer is declared in the shared stacking order');
  assert.match(css, /\.toast\s*\{[^}]*max-width|\.toast-stack\s*\{[^}]*width:\s*min\(360px/, 'toasts keep a bounded reading width');
  assert.match(css, /\.toast--success[^}]*--color-positive/, 'success toasts use the specified green');
  assert.match(css, /\.toast--error[^}]*--color-negative/, 'error toasts use the specified red');
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)\s*\{[\s\S]*?\.toast\s*\{[\s\S]*?background:\s*var\(--color-surface-solid\)/, 'reduced transparency gets solid toast surfaces');
});

test('onboarding choices and sidebar navigation expose full interactive states', () => {
  const css = ['src/styles/shell.css'].map(readProjectFile).join('\n');
  const onboarding = readProjectFile('src/components/OnboardingWelcome.svelte');

  assert.match(onboarding, /\.onboarding-option:hover\s*\{/, 'onboarding choices need a hover treatment');
  assert.match(onboarding, /\.onboarding-option:has\(input:checked\)\s*\{[^}]*--color-accent/, 'selected choices highlight with the accent');
  assert.match(onboarding, /\.onboarding-option:has\(input:focus-visible\)\s*\{[^}]*--color-focus-ring/, 'keyboard focus on choices is visible');
  assert.match(css, /\.nav-tab\[aria-current="page"\]::before\s*\{[^}]*background:\s*var\(--color-accent\)/, 'the sidebar active tab keeps a copper indicator');
});

test('accessibility media variants preserve focus, opaque fallbacks, and selected state', () => {
  const motion = readProjectFile('src/styles/motion.css');
  const accessibility = readProjectFile('src/styles/accessibility.css');
  const lookStudio = readProjectFile('src/styles/look-studio.css');

  assert.match(motion, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?html\s*\{[^}]*scroll-behavior:\s*auto/s, 'system reduced motion should disable smooth scrolling');
  assert.match(accessibility, /:root\[data-look-motion="reduced"\][\s\S]*?animation(?:-name)?\s*:\s*none\s*!important/i, 'Look Studio reduced motion should remove nonessential animation');
  assert.match(lookStudio, /@media\s*\(prefers-reduced-motion:\s*no-preference\)[\s\S]*?\.look-tab:active/, 'Look Studio press motion should be opt-in to motion preference');

  assert.match(accessibility, /@media\s*\(prefers-reduced-transparency:\s*reduce\)[\s\S]*?background-image:\s*none\s*!important/s, 'reduced transparency should remove atmospheric images');
  assert.match(lookStudio, /prefers-reduced-transparency:\s*reduce[\s\S]*?\.look-preview-art[\s\S]*?background-image:\s*none\s*!important/s, 'reduced transparency should remove Look Studio preview art');
  assert.match(lookStudio, /prefers-reduced-transparency:\s*reduce[\s\S]*?\.look-preview-art::before[\s\S]*?display:\s*none\s*!important/s, 'reduced transparency should remove decorative preview art');
  assert.match(accessibility, /prefers-reduced-transparency:\s*reduce[\s\S]*?backdrop-filter:\s*none\s*!important/s, 'reduced transparency should remove blur');

  assert.match(accessibility, /@media\s*\(prefers-contrast:\s*more\)[\s\S]*?--color-border-strong:\s*rgba\([^;]+0\.58\)/s, 'increased contrast should strengthen dark-theme borders');
  assert.match(accessibility, /prefers-contrast:\s*more[\s\S]*?--color-text-muted:\s*#d2d9e5/s, 'increased contrast should strengthen dark-theme muted text');
  assert.match(accessibility, /prefers-contrast:\s*more[\s\S]*?--color-border-strong:\s*rgba\([^;]+0\.56\)/s, 'increased contrast should strengthen light-theme borders');

  assert.match(accessibility, /@media\s*\(forced-colors:\s*active\)[\s\S]*?focus-visible[\s\S]*?outline:\s*3px\s+solid\s+Highlight/s, 'forced colors should retain a visible keyboard focus ring');
  assert.match(accessibility, /forced-colors:\s*active[\s\S]*?\[aria-current="page"\][\s\S]*?border[^;]*Highlight/s, 'forced colors should preserve current navigation state');
  assert.match(accessibility, /forced-colors:\s*active[\s\S]*?\[aria-selected="true"\][\s\S]*?border[^;]*Highlight/s, 'forced colors should preserve selected control state');
});
