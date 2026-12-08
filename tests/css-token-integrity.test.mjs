import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

const STYLESHEETS = [
  'tokens.css',
  'base.css',
  'shell.css',
  'components.css',
  'pages.css',
  'look-studio.css',
  'responsive.css',
  'motion.css',
  'accessibility.css'
];

// Runtime files that set custom properties from JavaScript; names they set
// count as defined even when no stylesheet declares a static value.
const RUNTIME_SOURCES = [
  'app.js',
  'src/features/look-studio/apply.js',
  'src/features/look-studio/system-mode.js'
];

const TOKEN_PATTERN = /--([a-z0-9]+(?:-[a-z0-9]+)*)/gi;

async function readProjectFile(relativePath) {
  return readFile(join(projectRoot, relativePath), 'utf8');
}

function collectDefinedNames(css) {
  const defined = new Set();
  // Declarations of the form --name: value, anywhere in the file (root blocks,
  // component blocks, per-element definitions, and inside var() fallbacks).
  for (const match of css.matchAll(/--([a-z0-9]+(?:-[a-z0-9]+)*)\s*:/gi)) {
    defined.add(match[1]);
  }
  return defined;
}

test('shared stylesheets and runtime code define every consumed custom property', async () => {
  const sources = await Promise.all([
    ...STYLESHEETS.map((name) => readProjectFile(join('src/styles', name))),
    ...RUNTIME_SOURCES.map((name) => readProjectFile(name))
  ]);

  const defined = new Set();
  for (const source of sources) {
    for (const name of collectDefinedNames(source)) defined.add(name);
  }

  const problems = [];
  for (const name of STYLESHEETS) {
    const css = await readProjectFile(join('src/styles', name));
    // var(--name) without a fallback makes the declaration invalid at
    // computed-value time when the token is undefined, silently dropping the
    // style (the failure mode that broke the globe branch's stylesheets).
    // Fallbacks are intentional and allowed.
    for (const match of css.matchAll(/var\(\s*(--([a-z0-9]+(?:-[a-z0-9]+)*))\s*[\),]/gi)) {
      const name_ = match[2];
      const hasFallback = match[0].endsWith(',');
      if (!hasFallback && !defined.has(name_)) {
        problems.push(`${name}: var(--${name_}) has no definition and no fallback`);
      }
    }
  }

  assert.equal(problems.length, 0, `Undefined custom-property consumers found:\n${problems.join('\n')}`);
});

test('motion and hit-area vocabulary stays tokenized', async () => {
  const tokens = await readProjectFile(join('src/styles', 'tokens.css'));
  const shell = await readProjectFile(join('src/styles', 'shell.css'));
  const motion = await readProjectFile(join('src/styles', 'motion.css'));

  assert.match(tokens, /--duration-skeleton-shimmer:\s*1\.4s/, 'the skeleton shimmer cadence stays a named token');
  assert.match(motion, /animation:\s*shimmer\s+var\(--duration-skeleton-shimmer\)/, 'the loading skeleton consumes the shimmer token');
  assert.match(tokens, /--hit-slop:\s*4px/, 'the Android brand hit-area extension stays a named token');
  assert.match(shell, /inset:\s*calc\(-1\s*\*\s*var\(--hit-slop\)\)/, 'the Android brand hit-area consumes the token');
});
