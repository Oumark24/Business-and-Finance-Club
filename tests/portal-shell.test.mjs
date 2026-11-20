import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { build, createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const controllerPath = fileURLToPath(new URL('../app.js', import.meta.url));
const portalPages = ['overview', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio'];
let vite;
let cacheDir;
let html;
let controller;
let render;

before(async () => {
  controller = await readFile(controllerPath, 'utf8');
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-portal-shell-vite-'));
  vite = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  ({ render } = await vite.ssrLoadModule('svelte/server'));
  const { default: AuthenticatedApp } = await vite.ssrLoadModule('/src/AuthenticatedApp.svelte');
  html = render(AuthenticatedApp).body;
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

test('server-rendered shell retains every literal controller ID target', () => {
  const ids = [...new Set([...controller.matchAll(/\$\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]))];
  assert.ok(ids.length > 0, 'the existing controller must provide a non-empty selector contract');
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, [], `the shell is missing controller targets: ${missing.join(', ')}`);
});

test('shell retains every existing portal page and navigation target', () => {
  for (const page of portalPages) {
    assert.ok(html.includes(`data-portal-page="${page}"`), `missing page ${page}`);
    assert.ok(html.includes(`data-portal-target="${page}"`), `missing navigation target ${page}`);
  }
  for (const selector of ['data-member-only', 'data-member-nav-group', 'data-admin-panel', 'data-admin-target']) {
    assert.ok(html.includes(selector), `missing controller contract ${selector}`);
  }
});

test('Look Studio renders the exact 14 style controls and accessible editor regions', () => {
  const expectedStyleIds = [
    'minimalism',
    'flat-design',
    'material-design',
    'fluent-design',
    'glassmorphism',
    'liquid-glass',
    'neumorphism',
    'claymorphism',
    'neo-brutalism',
    'cyberpunk',
    'y2k-retro-futurism',
    'bento-grid',
    'aurora-ui',
    'isometric-soft-3d'
  ];
  const actualStyleIds = [...html.matchAll(/<button\b(?=[^>]*\bdata-look-setting="style")([^>]*)>/g)]
    .map(([, attributes]) => attributes.match(/\bdata-look-value="([^"]+)"/)?.[1]);
  assert.deepEqual(actualStyleIds, expectedStyleIds);
  assert.match(html, /data-look-scope/);
  assert.match(html, /id="look-message"[^>]*role="status"[^>]*aria-live="polite"/);
  const gallery = html.match(/<([a-z][a-z0-9-]*)\b[^>]*id="look-gallery-list"[^>]*>/);
  assert.equal(gallery?.[1], 'ul', 'saved looks should be exposed as a semantic list');
  assert.match(gallery?.[0] ?? '', /aria-label="Saved looks"/);
});

test('saved-look action buttons preserve the 44px touch-target floor', async () => {
  const lookStudioSource = await readFile(new URL('../src/pages/LookStudioPage.svelte', import.meta.url), 'utf8');
  assert.match(lookStudioSource, /\.look-gallery-card\s+:global\(\.look-gallery-actions \.btn\)\s*\{[^}]*\bmin-height:\s*44px;/s);
});

test('shell contains the existing authentication form markup', () => {
  assert.ok(html.includes('id="auth-view"'));
  assert.ok(html.includes('id="login-form"'));
  assert.ok(html.includes('id="login-email"'));
  assert.ok(html.includes('id="login-password"'));
});

test('mobile navigation offers four primary routes and an accessible More control', () => {
  const bottomNav = html.match(/<nav\b[^>]*id="mobile-bottom-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0];
  assert.ok(bottomNav, 'mobile primary navigation must be present');
  assert.match(bottomNav, /aria-label="Primary navigation"/);
  for (const page of ['overview', 'savings', 'investing', 'activity']) {
    assert.ok(bottomNav.includes(`data-portal-target="${page}"`), `missing mobile route ${page}`);
  }
  const buttons = [...bottomNav.matchAll(/<button\b/g)];
  assert.equal(buttons.length, 5, 'four quick routes plus More must fit the bottom navigation');
  assert.match(bottomNav, /id="nav-toggle"[^>]*aria-controls="portal-nav"/);
  assert.match(bottomNav, /aria-expanded="false"/);
});

test('admin tabpanels use valid element semantics and reciprocal tab labels', () => {
  const panels = [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)\brole="tabpanel"([^>]*)>/g)];
  assert.equal(panels.length, 4, 'all four administration tabs must expose a panel');
  for (const [, tag, beforeRole, afterRole] of panels) {
    const attributes = `${beforeRole}${afterRole}`;
    const panelId = attributes.match(/\bid="([^"]+)"/)?.[1];
    const tabId = attributes.match(/\baria-labelledby="([^"]+)"/)?.[1];
    assert.equal(tag, 'div', 'tab panels must use an element accepted for the interactive tabpanel role');
    assert.ok(panelId && html.includes(`aria-controls="${panelId}"`), `the tab must control panel ${panelId}`);
    assert.ok(tabId && html.includes(`id="${tabId}"`), `panel ${panelId} must name its tab`);
  }
});

test('Admin and icon components compile without known accessibility or deprecation warnings', async () => {
  const componentPaths = ['src/pages/AdminPage.svelte', 'src/pages/LookStudioPage.svelte', 'src/components/Icon.svelte'];
  const warningCodes = [];
  for (const relativePath of componentPaths) {
    const filename = join(projectRoot, relativePath);
    const source = await readFile(filename, 'utf8');
    const result = compile(source, { filename, generate: 'client' });
    warningCodes.push(...result.warnings.map(({ code }) => code).filter((code) => (
      code === 'a11y_no_noninteractive_element_to_interactive_role' || code === 'svelte_component_deprecated'
    )));
  }
  assert.deepEqual(warningCodes, [], `Svelte emitted preventable diagnostics: ${warningCodes.join(', ')}`);
});

test('explicit auth-enabled build bundles the existing controller without a remote Supabase import', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'mh-orbs-shell-build-'));
  try {
    await build({
      configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
      root: projectRoot,
      logLevel: 'silent',
      define: { 'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify('true') },
      build: {
        outDir,
        emptyOutDir: true,
        rollupOptions: { input: join(projectRoot, 'src/main.js') }
      }
    });
    const assetDir = join(outDir, 'assets');
    const scripts = (await readdir(assetDir)).filter((file) => file.endsWith('.js'));
    const bundled = (await Promise.all(scripts.map((file) => readFile(join(assetDir, file), 'utf8')))).join('\n');
    assert.match(bundled, /rpc_admin_change_member_role/, 'the current controller must be part of the product bundle');
    assert.doesNotMatch(bundled, /https:\/\/esm\.sh\/@supabase\/supabase-js/, 'Supabase must be bundled, not loaded from a remote module URL');
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('actual product copy does not describe MH Orbs as a demo or sample', () => {
  const visibleCopy = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  assert.doesNotMatch(visibleCopy, /\b(?:demo|sample)\b/);
});
