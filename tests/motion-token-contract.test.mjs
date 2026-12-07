import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const readStyle = (name) => readFile(join(projectRoot, 'src/styles', name), 'utf8');

test('tokens.css defines the adopted shell motion vocabulary as canonical aliases', async () => {
  const tokens = await readStyle('tokens.css');

  // The shell stylesheets were authored against these names before the token
  // correction; each alias must resolve to the canonical semantic token so the
  // drawer, press, and hover transitions are valid at computed-value time.
  assert.match(tokens, /--ease-out:\s*var\(--ease-enter\)/, '--ease-out must resolve to the canonical enter/ease-out curve');
  assert.match(tokens, /--spring-press:\s*var\(--ease-emphasized\)/, '--spring-press must resolve to the canonical emphasized curve');
  assert.match(tokens, /--duration-instant:\s*80ms/, '--duration-instant keeps the adopted shell press duration');
  assert.match(tokens, /--ease-enter:\s*cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)/, 'the canonical enter curve stays defined');
  assert.match(tokens, /--ease-emphasized:\s*cubic-bezier\(0\.2,\s*0\.8,\s*0\.25,\s*1\)/, 'the canonical emphasized curve stays defined');
});

test('no shell stylesheet references an undefined motion token from the adopted vocabulary', async () => {
  const files = ['tokens.css', 'base.css', 'shell.css', 'components.css', 'pages.css', 'look-studio.css', 'responsive.css', 'motion.css', 'accessibility.css'];
  const sources = await Promise.all(files.map((name) => readStyle(name)));
  const all = sources.join('\n');
  const defined = new Set();
  for (const m of all.matchAll(/(^|[;{\s(])--([a-z0-9-]+)\s*:/gim)) defined.add(m[2]);

  for (const token of ['ease-out', 'spring-press', 'duration-instant', 'hit-slop']) {
    assert.ok(defined.has(token), `--${token} must be defined in the shared token file`);
  }
});

test('the Android brand hit-slop alias keeps the 48px preferred navigation target', async () => {
  const tokens = await readStyle('tokens.css');
  assert.match(tokens, /--hit-slop:\s*2px/, '--hit-slop extends the 44px brand target by 2px per edge');
  const shell = await readStyle('shell.css');
  assert.match(shell, /data-platform="android"\] \.brand::after\s*\{[^}]*inset:\s*calc\(var\(--hit-slop\) \* -1\)/s,
    'the Android-only brand hit-area expansion consumes the token');
});
