import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('GitHub Pages root mounts the canonical Svelte application', () => {
  assert.match(rootHtml, /<div id="app">/, 'root entry must provide the Svelte mount target');
  assert.match(rootHtml, /<script type="module" src="\/src\/main\.js"><\/script>/, 'root entry must load the Vite application entry');
  assert.doesNotMatch(rootHtml, /business-finance-public|window\.location\.replace|fictional Student\/Admin/i);
});

test('root entry discourages indexing without claiming to provide access control', () => {
  assert.match(rootHtml, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(rootHtml, /<noscript>/, 'visitors without JavaScript receive a clear fallback');
  assert.doesNotMatch(rootHtml, /VITE_MH_ORBS_AUTH_ENABLED|supabase|service.role/i);
});
