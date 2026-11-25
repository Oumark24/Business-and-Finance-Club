import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appBootstrap = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('GitHub Pages root mounts the canonical Svelte application', () => {
  assert.match(rootHtml, /<div id="app">/, 'root entry must provide the Svelte mount target');
  assert.match(rootHtml, /<script type="module" src="\/src\/main\.js"><\/script>/, 'root entry must load the Vite application entry');
  assert.doesNotMatch(rootHtml, /business-finance-public|window\.location\.replace|fictional Student\/Admin/i);
});

test('successful Svelte startup removes its static loading fallback', () => {
  assert.match(rootHtml, /<p>Opening MH Orbs…<\/p>/, 'root entry should retain a fallback until JavaScript starts');
  const mountIndex = appBootstrap.indexOf('mount(App, { target });');
  const cleanupIndex = appBootstrap.indexOf('target.querySelector(\':scope > main[role="status"]\')?.remove();');
  assert.ok(mountIndex >= 0, 'the canonical app must mount');
  assert.ok(cleanupIndex > mountIndex, 'remove the fallback only after a successful mount');
});

test('root metadata describes the public club learning product rather than a demo', () => {
  const description = rootHtml.match(/<meta name="description" content="([^"]+)">/)?.[1] ?? '';

  assert.match(description, /Business &amp; Finance Club/i);
  assert.match(description, /NYC-focused financial learning simulation/i);
  assert.doesNotMatch(description, /\b(?:demo|preview|prototype|test app)\b/i);
});

test('root entry discourages indexing without claiming to provide access control', () => {
  assert.match(rootHtml, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(rootHtml, /<noscript>/, 'visitors without JavaScript receive a clear fallback');
  assert.doesNotMatch(rootHtml, /VITE_MH_ORBS_AUTH_ENABLED|supabase|service.role/i);
});
