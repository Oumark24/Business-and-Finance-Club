import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const rootEntry = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const previewEntry = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const previewApp = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const demoRole = readFileSync(new URL('../demo-role.js', import.meta.url), 'utf8');
const lookStudio = readFileSync(new URL('../look-studio.js', import.meta.url), 'utf8');
const previewScripts = [previewApp, demoRole, lookStudio].join('\n');

function openingTagFor(id) {
  const match = previewEntry.match(new RegExp(`<section\\b[^>]*\\bid=["']${id}["'][^>]*>`));
  assert.ok(match, `expected #${id} section in the public preview`);
  return match[0];
}

test('the root entry bootstraps the MH Orbs app instead of redirecting to the separate preview', () => {
  assert.match(rootEntry, /<div\b[^>]*\bid=["']app["']/i, 'the actual product shell mounts at the root');
  assert.match(rootEntry, /<script\s+type=["']module["']\s+src=["']\/src\/main\.js["']/i, 'the Vite entrypoint loads the product app');
  assert.doesNotMatch(rootEntry, /http-equiv=["']refresh["']/i, 'do not redirect the root to the fictional preview');
  assert.match(rootEntry, /name=["']robots["'][^>]*content=["']noindex/i, 'noindex is only a discovery discouragement');
  assert.doesNotMatch(rootEntry, /\b(?:demo|sample)\b/i, 'the actual product entry must not be labeled demo or sample');
});

test('the preview loads its own assets without escaping the GitHub Pages project path', () => {
  assert.match(previewEntry, /href=["']\.\/["'][^>]*aria-label=["']MH Orbs home["']/i);
  assert.match(previewEntry, /<script\s+type=["']module["']\s+src=["']\.\/app\.js["']/i);
  assert.doesNotMatch(previewEntry, /(?:href|src)=["']\//i, 'preview resources and links must remain relative to this folder');
  const localAssets = [...previewEntry.matchAll(/(?:href|src)=["']\.\/([^"'#?]+)["']/g)].map((match) => match[1]);
  for (const asset of localAssets) {
    assert.ok(existsSync(new URL(`../${asset}`, import.meta.url)), `missing local preview asset: ${asset}`);
  }
});

test('the public preview starts on the portal and keeps the authentication view hidden', () => {
  assert.match(openingTagFor('auth-view'), /\bhidden\b/);
  assert.doesNotMatch(openingTagFor('portal-view'), /\bhidden\b/);
});

test('the existing portal navigation still points to available views', () => {
  const targets = [...previewEntry.matchAll(/data-portal-target=["']([^"']+)["']/g)].map((match) => match[1]);
  const pages = new Set([...previewEntry.matchAll(/data-portal-page=["']([^"']+)["']/g)].map((match) => match[1]));
  assert.ok(targets.length > 0, 'expected the existing portal navigation');
  for (const target of targets) assert.ok(pages.has(target), `missing portal view for navigation target: ${target}`);
});

test('the public preview has no backend bootstrap, credentials, or network APIs', () => {
  assert.match(demoRole, /^export const PREVIEW_ONLY = true;$/m);
  assert.match(previewApp, /startDemo\('student'\);\s*$/m, 'start with the fictional student preview');
  assert.doesNotMatch(previewScripts, /\b(?:createClient|initializeApp)\s*\(/i);
  assert.doesNotMatch(previewScripts, /\b(?:SUPABASE_URL|SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|FIREBASE_API_KEY)\b/i);
  assert.doesNotMatch(previewScripts, /https?:\/\/[^'"\s]*(?:supabase\.co|firebaseio\.com|firebaseapp\.com)/i);
  assert.doesNotMatch(previewScripts, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/i);
});
