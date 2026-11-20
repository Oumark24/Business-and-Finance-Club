import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));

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
    return {
      entry: await readFile(join(outDir, 'index.html'), 'utf8'),
      outputEntries: await readdir(outDir)
    };
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

test('Pages builds always direct visitors to the isolated demo, even with the auth flag enabled', async () => {
  const variants = [
    ['default build', undefined],
    ['auth-enabled controlled build flag', {
      'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify('true')
    }]
  ];

  for (const [name, define] of variants) {
    const { entry, outputEntries } = await buildAndReadEntry(define);
    assert.match(entry, /window\.location\.pathname\.replace\(/, `${name} must preserve path-aware routing`);
    assert.match(entry, /business-finance-public\//, `${name} must direct to the mock preview`);
    assert.doesNotMatch(entry, /src\/main\.js|createClient\(|login-form/i, `${name} must not mount auth or Supabase`);
    assert.deepEqual(outputEntries, ['index.html'], `${name} must not emit app bundles at the Pages root`);
  }
});

test('authenticated application and Supabase migrations remain in source for later work', async () => {
  const authenticatedShell = await readFile(new URL('../src/AuthenticatedApp.svelte', import.meta.url), 'utf8');
  const mainSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const appSource = await readFile(new URL('../src/App.svelte', import.meta.url), 'utf8');
  const migrations = await readdir(new URL('../supabase/migrations/', import.meta.url));

  assert.ok(authenticatedShell.length > 0, 'authenticated app source remains present');
  assert.ok(mainSource.includes("App from './App.svelte'"), 'the original app entry remains present');
  assert.ok(appSource.includes("import('./AuthenticatedApp.svelte')"), 'the authenticated app remains available as source');
  assert.ok(migrations.some((name) => name.endsWith('_core_wallet_foundation.sql')), 'Supabase migrations remain present');
});
