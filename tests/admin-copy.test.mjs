import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const readProjectFile = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('the PWA manifest presents MH Orbs as a fictional browser-local learning app', () => {
  const manifest = JSON.parse(readProjectFile('public/manifest.webmanifest'));
  assert.match(manifest.description, /fictional/i);
  assert.match(manifest.description, /browser-local/i);
  assert.match(manifest.description, /learning app/i);
  assert.doesNotMatch(manifest.description, /interface demo/i);
});

test('Admin copy separates fictional local models from real connected club services', () => {
  const html = readProjectFile('src/pages/AdminPage.svelte');
  assert.doesNotMatch(html, /Not available here/, 'the stale “not available” framing is replaced');

  // The club-systems card says which real services are absent and that the
  // simulation's own models are fictional — it no longer denies they exist.
  const realSystems = html.match(/Real club systems<\/h3>.*?<\/article>/s)?.[0] ?? '';
  assert.ok(realSystems, 'a card describing real club systems exists');
  assert.match(realSystems, /No real or connected club/i);
  assert.match(realSystems, /fictional local learning models/i);
  assert.match(realSystems, /Not connected/);

  // The Orbs card stops claiming the simulation lacks tax/rent/banking
  // features; those exist as fictional practice models without real services.
  const orbs = html.match(/Fictional Orbs only<\/h3>.*?<\/article>/s)?.[0] ?? '';
  assert.ok(orbs, 'the fictional Orbs card exists');
  assert.match(orbs, /Orbs are fictional tokens with no cash value/);
  assert.match(orbs, /no real payment, live market, brokerage, or connected banking, tax, or rent service/i);
  assert.match(orbs, /fictional practice models/i);

  // Explicit local-only and security limits stay intact.
  assert.match(html, /no user accounts, passwords, sessions, or real permissions/);
  assert.match(html, /Storage is not secure/);
  assert.match(html, /does not configure or control any real club service/);
  assert.match(html, /do not enter legal names/i);
  assert.match(html, /Simulation class insights/);
  assert.match(html, /Admin-only · aggregates/);
});
