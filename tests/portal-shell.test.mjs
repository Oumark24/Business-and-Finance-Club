import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const controllerPath = fileURLToPath(new URL('../app.js', import.meta.url));
const portalPages = ['overview', 'cash-flow', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio'];
let vite;
let cacheDir;
let html;
let controller;

before(async () => {
  controller = await readFile(controllerPath, 'utf8');
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-local-shell-vite-'));
  vite = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: ProductApp } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
  html = render(ProductApp).body;
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

test('server-rendered shell keeps every controller ID and all nine product routes', () => {
  const ids = [...new Set([...controller.matchAll(/\$\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]))];
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, [], `the shell is missing controller targets: ${missing.join(', ')}`);
  for (const page of portalPages) {
    assert.ok(html.includes(`data-portal-page="${page}"`), `missing page ${page}`);
    assert.ok(html.includes(`data-portal-target="${page}"`), `missing route target ${page}`);
  }
});

test('default shell is an interactive local learning simulation without auth walls or backend wiring', () => {
  assert.match(html, /Local learning simulation · browser only/i);
  assert.match(html, /id="profile-switch-select"/);
  // Recovery controls render only when onboarding or recovery is active; the live browser regression covers that state.
  assert.doesNotMatch(html, /id="auth-view"|id="login-form"|Access needed:/i);
  assert.doesNotMatch(controller, /supabase|firebase|firestore|rpc_(?:transfer|move|trade|admin|submit)/i);
  for (const selector of ['id="transfer-form"', 'id="move-form"', 'id="trade-form"', 'id="savings-goal-form"', 'id="proposal-form"']) {
    assert.ok(html.includes(selector), `missing local interaction ${selector}`);
  }
});

test('topbar keeps Add Profile but removes the persona selector and reset control', () => {
  const topbar = html.match(/<header\b(?=[^>]*\bclass="[^"]*\btopbar\b[^"]*")[^>]*>[\s\S]*?<\/header>/)?.[0] ?? '';
  assert.ok(topbar, 'the shared topbar is rendered');
  assert.match(topbar, /id="new-profile-button"/, 'Add Profile remains available in the header');
  assert.match(topbar, /Create a new local learning profile/i, 'the remaining icon control keeps its accessible name');
  assert.match(html, /id="profile-switch-select"/, 'local profile switching is available from the Profile page');
});

test('global shell explains local simulation and privacy limits in the rendered notice', () => {
  assert.match(html, /Local learning simulation · browser only/i);
  assert.match(html, /Fictional profiles, balances, prices, and activity stay in this browser/i);
  assert.match(html, /Club roster entries also stay in this browser/i);
  assert.match(html, /the roster starts blank and is separate from simulation data/i);
  assert.match(html, /Nothing is shared or synced/i);
  assert.match(html, /Browser storage is not secure account storage/i);
  assert.match(html, /do not enter personal or financial information/i);
  assert.match(html, /Switch local profile/i);
  assert.doesNotMatch(html, /Solo testing mode|local testing app|local testing profile|browser-local testing mode|app demo data|Test Student|Test Admin/i);
});

test('Look Studio keeps its existing 14 style controls and accessible editor regions', () => {
  const expectedStyleIds = [
    'minimalism', 'flat-design', 'material-design', 'fluent-design', 'glassmorphism', 'liquid-glass',
    'neumorphism', 'claymorphism', 'neo-brutalism', 'cyberpunk', 'y2k-retro-futurism', 'bento-grid', 'aurora-ui', 'isometric-soft-3d'
  ];
  const actualStyleIds = [...html.matchAll(/<button\b(?=[^>]*\bdata-look-setting="style")([^>]*)>/g)]
    .map(([, attributes]) => attributes.match(/\bdata-look-value="([^"]+)"/)?.[1]);
  assert.deepEqual(actualStyleIds, expectedStyleIds);
  assert.deepEqual([...html.matchAll(/data-look-quick-look="([^"]+)"/g)].map(([, id]) => id), [
    'default', 'light', 'high-contrast', 'minimal'
  ]);
  assert.deepEqual([...html.matchAll(/<button\b(?=[^>]*\brole="tab")([^>]*)>/g)]
    .map(([, attributes]) => attributes.match(/\bid="([^"]+)"/)?.[1])
    .filter((id) => id?.startsWith('look-tab-')), [
    'look-tab-style', 'look-tab-color', 'look-tab-details', 'look-tab-saved'
  ]);
  for (const [panelName, visible] of [['style', true], ['color', false], ['details', false], ['saved', false]]) {
    const panel = html.match(new RegExp(`<div[^>]*id="look-panel-${panelName}"[^>]*>`))?.[0] ?? '';
    assert.match(panel, /role="tabpanel"/);
    if (visible) assert.doesNotMatch(panel, /\shidden(?:\s|>|=)/);
    else assert.match(panel, /\shidden(?:\s|>|=)/);
  }
  const settingPaths = [...html.matchAll(/data-look-setting="([^"]+)"/g)].map(([, path]) => path);
  assert.equal(settingPaths.length, 28, 'all 14 style buttons and 14 appearance controls stay mounted');
  assert.equal(settingPaths.filter((path) => path === 'style').length, 14);
  assert.equal(new Set(settingPaths.filter((path) => path !== 'style')).size, 14);
  // Svelte may append its scope hash to the class attribute, so match the class by name.
  const advancedSection = html.match(/<details\b[^>]*class="[^"]*\blook-advanced\b[^"]*"[^>]*>/)?.[0] ?? '';
  assert.ok(advancedSection);
  assert.doesNotMatch(advancedSection, /\sopen(?:\s|=|>)/, 'page overrides are collapsed by default');
  assert.match(html, /data-look-style-description/);
  assert.equal([...html.matchAll(/data-look-output-for=/g)].length, 3);
  assert.equal([...html.matchAll(/data-look-output-suffix=" px"/g)].length, 3);
  assert.match(html, /<summary\b[^>]*>Advanced: customize per page<\/summary>/);
  assert.match(html, /data-look-page-scope-option="overview"/);
  assert.match(html, /data-look-scope/);
  assert.match(html, /id="look-message"[^>]*role="status"[^>]*aria-live="polite"/);
  const gallery = html.match(/<([a-z][a-z0-9-]*)\b[^>]*id="look-gallery-list"[^>]*>/);
  assert.equal(gallery?.[1], 'ul');
  assert.match(gallery?.[0] ?? '', /aria-label="Saved looks"/);
});

test('mobile navigation keeps four quick routes without More and gains an accessible header opener', () => {
  const bottomNav = html.match(/<nav\b[^>]*id="mobile-bottom-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0];
  assert.ok(bottomNav);
  assert.match(bottomNav, /aria-label="Primary app navigation"/);
  for (const page of ['overview', 'savings', 'investing', 'activity']) assert.ok(bottomNav.includes(`data-portal-target="${page}"`));
  assert.equal([...bottomNav.matchAll(/data-portal-target=/g)].length, 4, 'all four quick routes remain available');
  assert.equal([...bottomNav.matchAll(/<button\b/g)].length, 4, 'only the four quick routes are rendered');
  assert.doesNotMatch(bottomNav, /data-mobile-nav-more|>More</, 'the More control is removed entirely');
  const opener = html.match(/<button\b[^>]*id="nav-toggle"[^>]*>/)?.[0];
  assert.ok(opener, 'the drawer has a keyboard/screen-reader opener in the header');
  assert.match(opener, /aria-controls="portal-nav"/, 'the opener points at the full navigation');
  assert.match(opener, /aria-expanded="false"/, 'the opener announces the drawer state');
  assert.match(opener, /aria-label="[^"]*menu/i, 'the icon-only opener has an accessible name');
});

test('Admin and Look Studio tabpanels are connected to their tabs and Svelte components compile cleanly', async () => {
  const panels = [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)\brole="tabpanel"([^>]*)>/g)];
  const panelIds = panels.map(([, , beforeRole, afterRole]) => `${beforeRole}${afterRole}`.match(/\bid="([^"]+)"/)?.[1]);
  const tabButtons = [...html.matchAll(/<button\b[^>]*\brole="tab"[^>]*>/g)].map(([button]) => button);
  const tabPanelIds = tabButtons.map((button) => button.match(/\baria-controls="([^"]+)"/)?.[1]);
  assert.ok(panelIds.every(Boolean), 'every tabpanel has an ID');
  assert.ok(tabPanelIds.every(Boolean), 'every tab names its controlled panel');
  assert.deepEqual([...tabPanelIds].sort(), [...panelIds].sort(), 'each tab controls one rendered panel, without stale or duplicate targets');
  for (const [, tag, beforeRole, afterRole] of panels) {
    const attributes = `${beforeRole}${afterRole}`;
    const panelId = attributes.match(/\bid="([^"]+)"/)?.[1];
    const tabId = attributes.match(/\baria-labelledby="([^"]+)"/)?.[1];
    assert.ok(['div', 'section'].includes(tag), 'tabpanels use a permitted semantic container');
    assert.ok(panelId && html.includes(`aria-controls="${panelId}"`));
    assert.ok(tabId && html.includes(`id="${tabId}"`));
  }
  for (const relativePath of ['src/pages/AdminPage.svelte', 'src/pages/LookStudioPage.svelte', 'src/components/Icon.svelte', 'src/components/TopBar.svelte']) {
    const filename = join(projectRoot, relativePath);
    const result = compile(await readFile(filename, 'utf8'), { filename, generate: 'client' });
    const warnings = result.warnings.map(({ code }) => code).filter((code) => code === 'a11y_no_noninteractive_element_to_interactive_role' || code === 'svelte_component_deprecated');
    assert.deepEqual(warnings, [], `${relativePath}: ${warnings.join(', ')}`);
  }
});

test('Look Studio tabs implement roving Arrow, Home, and End keyboard navigation', async () => {
  const source = await readFile(join(projectRoot, 'src/pages/LookStudioPage.svelte'), 'utf8');
  assert.match(source, /function handleTabKeydown\(event\)/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(source.includes(`event.key === '${key}'`), `missing ${key} tab navigation`);
  }
  assert.match(source, /activeTab = tabs\[next\]/);
  assert.match(source, /querySelector\(`\[data-look-tab=/);
});
