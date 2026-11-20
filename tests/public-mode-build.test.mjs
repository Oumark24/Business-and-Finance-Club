import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const basePath = '/Business-and-Finance-Club/';

async function buildAndReadEntry(define) {
  const outDir = await mkdtemp(join(tmpdir(), 'mh-orbs-public-mode-build-'));
  try {
    await build({
      configFile: viteConfigPath,
      root: projectRoot,
      logLevel: 'silent',
      ...(define ? { define } : {}),
      build: { outDir, emptyOutDir: true }
    });
    const outputEntries = await readdir(outDir);
    const assetNames = await readdir(join(outDir, 'assets'));
    const bundles = await Promise.all(assetNames
      .filter((name) => name.endsWith('.js'))
      .map((name) => readFile(join(outDir, 'assets', name), 'utf8')));
    return {
      entry: await readFile(join(outDir, 'index.html'), 'utf8'),
      outputEntries,
      assetNames,
      javascript: bundles.join('\n')
    };
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

test('Pages root builds and mounts the public product shell under the repository base path', async () => {
  const { entry, outputEntries, assetNames, javascript } = await buildAndReadEntry();
  assert.match(entry, /<div id="app">/, 'the Svelte mount target must be present');
  assert.match(entry, /name="robots" content="noindex, nofollow"/, 'the public site should discourage indexing');
  assert.match(entry, new RegExp(`${basePath.replaceAll('/', '\\/')}assets\/[^"']+\.js`));
  assert.match(entry, new RegExp(`${basePath.replaceAll('/', '\\/')}assets\/[^"']+\.css`));
  assert.doesNotMatch(entry, /business-finance-public|window\.location\.replace/i);
  assert.deepEqual(outputEntries.sort(), ['assets', 'index.html']);
  assert.ok(assetNames.some((name) => name.endsWith('.js')), 'the application bundle must be emitted');
  assert.ok(assetNames.some((name) => name.endsWith('.css')), 'the application stylesheet must be emitted');
  assert.match(javascript, /Public view|Public navigation|Access needed/);
  assert.doesNotMatch(javascript, /Student\s*\/\s*Admin selector|demo-role\.js/i);
  assert.doesNotMatch(javascript, /createClient\(|signInWithPassword|login-form/i, 'the default public build must not initialize auth');
});

test('authenticated app and Supabase migrations remain preserved for controlled builds', async () => {
  const { javascript } = await buildAndReadEntry({
    'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify('true')
  });
  const authenticatedShell = await readFile(new URL('../src/AuthenticatedApp.svelte', import.meta.url), 'utf8');
  const mainSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const appSource = await readFile(new URL('../src/App.svelte', import.meta.url), 'utf8');
  const migrations = await readdir(new URL('../supabase/migrations/', import.meta.url));

  assert.ok(authenticatedShell.length > 0, 'authenticated app source remains present');
  assert.ok(mainSource.includes("App from './App.svelte'"), 'the canonical product entry remains present');
  assert.ok(appSource.includes("import('./AuthenticatedApp.svelte')"), 'auth remains controlled by the existing build gate');
  assert.ok(migrations.some((name) => name.endsWith('_core_wallet_foundation.sql')), 'Supabase migrations remain present');
  assert.match(javascript, /createClient\(|signInWithPassword|login-form/i, 'the controlled build should include the existing auth experience');
});
