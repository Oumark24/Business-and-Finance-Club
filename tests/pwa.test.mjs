import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const readProjectFile = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('PWA manifest is valid JSON with required installability fields', () => {
  const manifest = JSON.parse(readProjectFile('public/manifest.webmanifest'));
  assert.equal(manifest.name, 'MH Orbs');
  assert.equal(manifest.short_name, 'MH Orbs');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const srcs = manifest.icons.map((icon) => icon.src);
  assert.ok(srcs.includes('icons/icon-192.png'));
  assert.ok(srcs.includes('icons/icon-512.png'));
  assert.ok(manifest.icons.filter((icon) => icon.purpose === 'maskable').length >= 2);
  assert.equal(new Set(srcs).size, srcs.length, 'manifest icon srcs must be unique');
});

test('service worker precaches every manifest icon and the entry shell', () => {
  const manifest = JSON.parse(readProjectFile('public/manifest.webmanifest'));
  const sw = readProjectFile('public/sw.js');
  for (const icon of manifest.icons) assert.ok(sw.includes(`./${icon.src}`), `precache missing: ${icon.src}`);
  assert.ok(sw.includes("'./'") && sw.includes("'./index.html'"));
  assert.match(sw, /CACHE = 'mh-orbs-v\d+'/);
});

test('first service-worker control does not masquerade as an available update', () => {
  const entry = readProjectFile('src/main.js');
  assert.match(entry, /const hadControllerOnLoad = Boolean\(navigator\.serviceWorker\.controller\)/);
  assert.match(entry, /if \(hadControllerOnLoad\) \{\s*window\.dispatchEvent\(new CustomEvent\('mh-orbs:sw-controller-changed'\)\);\s*\}/);
});

test('entry HTML links manifest, favicon, and iOS home screen icon', () => {
  const html = readProjectFile('index.html');
  assert.match(html, /<link rel="manifest" href="\/Business-and-Finance-Club\/manifest.webmanifest">/);
  assert.match(html, /<link rel="icon"[^>]+icons\/favicon-32\.png">/);
  assert.match(html, /<link rel="apple-touch-icon"[^>]+icons\/apple-touch-icon\.png">/);
  assert.match(html, /apple-mobile-web-app-capable/);
});

test('entry HTML uses the design viewport and scheme-specific browser chrome colors', () => {
  const html = readProjectFile('index.html');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">/);
  assert.match(html, /<meta name="theme-color" content="#000000" media="\(prefers-color-scheme: dark\)">/);
  assert.match(html, /<meta name="theme-color" content="#f2f2f7" media="\(prefers-color-scheme: light\)">/);
});

test('icon generator emits every icon referenced by manifest, SW, and entry HTML', () => {
  const generator = readProjectFile('scripts/generate-icons.mjs');
  const referenced = new Set([
    'favicon-32.png',
    'apple-touch-icon.png',
    ...JSON.parse(readProjectFile('public/manifest.webmanifest')).icons.map((icon) => icon.src.replace('icons/', ''))
  ]);
  for (const name of referenced) {
    assert.ok(generator.includes(`['${name}',`), `generator is missing variant: ${name}`);
  }
  assert.ok(readProjectFile('.gitignore').includes('public/icons/'));
});
