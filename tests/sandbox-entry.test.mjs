import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

test('root Pages entry still mounts the MH Orbs app from src/main.js', () => {
  const html = read('index.html');
  assert.match(html, /<div id="app">/);
  assert.match(html, /<script type="module" src="\/src\/main\.js"><\/script>/);
});

test('sandbox entry HTML mounts only the sandbox app', () => {
  assert.ok(existsSync(path.join(root, 'sandbox/index.html')), 'sandbox/index.html is missing');
  const html = read('sandbox/index.html');
  assert.match(html, /<div id="sandbox-app">/);
  assert.match(html, /<script type="module" src="\/src\/sandbox\/main\.js"><\/script>/);
  assert.doesNotMatch(html, /src="\/src\/main\.js"/, 'sandbox entry must not load the root app entry');
  assert.match(html, /noindex/, 'sandbox entry must keep noindex metadata');
});

test('Pages vite config keeps the GitHub Pages base and dist output', () => {
  const config = read('vite.config.js');
  assert.match(config, /base:\s*['"]\/Business-and-Finance-Club\//);
  assert.match(config, /outDir:\s*['"]dist['"]/);
});

test('Cloudflare vite config is isolated from the Pages build', () => {
  assert.ok(existsSync(path.join(root, 'vite.cloudflare.config.js')), 'vite.cloudflare.config.js is missing');
  const config = read('vite.cloudflare.config.js');
  assert.match(config, /base:\s*['"]\//, 'Cloudflare build must use the / deployment base');
  const outDir = config.match(/outDir:\s*['"]([^'"]+)['"]/);
  assert.ok(outDir, 'Cloudflare config must set an explicit outDir');
  assert.notEqual(outDir[1], 'dist', 'Cloudflare output must be separate from the Pages dist/');
  assert.match(config, /sandbox\/index\.html/, 'Cloudflare build must include the sandbox entry');
  assert.match(config, /@cloudflare\/vite-plugin/, 'Cloudflare config must use the official Vite plugin');
});

test('package scripts keep existing contracts and add sandbox build/check scripts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.build, 'node scripts/generate-icons.mjs && vite build');
  assert.equal(pkg.scripts.test, 'node --max-old-space-size=4096 --test --test-concurrency=1 tests/*.test.mjs');
  assert.equal(pkg.scripts['check:artifact'], 'node scripts/check-build-artifact.mjs');
  assert.equal(pkg.scripts['verify:build'], 'npm run build && npm run check:artifact');
  assert.equal(pkg.scripts.preview, 'vite preview');
  assert.ok(pkg.scripts['build:cloudflare'], 'missing build:cloudflare script');
  assert.ok(pkg.scripts['check:sandbox-artifact'], 'missing check:sandbox-artifact script');
  assert.ok(
    pkg.devDependencies['@cloudflare/vite-plugin'],
    'missing @cloudflare/vite-plugin devDependency'
  );
});

test('Cloudflare build emits sandbox/_headers with required security directives', () => {
  const headers = read('sandbox/_headers');
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /X-Frame-Options:\s*DENY/);
  assert.match(headers, /Referrer-Policy:\s*no-referrer/);

  const viteConfig = read('vite.cloudflare.config.js');
  assert.match(viteConfig, /sandbox\/_headers/);
  assert.match(viteConfig, /fileName:\s*'_headers'/);

  const checker = read('scripts/check-build-artifact.mjs');
  assert.match(checker, /Cloudflare static asset _headers file/);
});
