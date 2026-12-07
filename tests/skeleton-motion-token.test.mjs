import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function readStylesheet(name) {
  return readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8');
}

function declarationsFor(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) return new Map();
  return new Map([...match[1].matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, property, value]) => [property, value.trim()]));
}

test('loading-skeleton shimmer honors the canonical motion contract', () => {
  const tokens = declarationsFor(readStylesheet('tokens.css'), ':root');
  const shimmer = declarationsFor(readStylesheet('motion.css'), '.empty.is-loading::before');
  const accessibility = readStylesheet('accessibility.css');
  const systemReduced = accessibility.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?animation-iteration-count:\s*(\d+)\s*!important;/);
  const lookReduced = accessibility.match(/:root\[data-look-motion="reduced"\][\s\S]*?animation-iteration-count:\s*(\d+)\s*!important;/);

  assert.equal(tokens.get('--duration-skeleton-shimmer'), '1.4s', 'skeleton shimmer keeps its existing 1.4-second cadence in a focused token');
  assert.equal(shimmer.get('animation'), 'shimmer var(--duration-skeleton-shimmer) linear infinite', 'the loading skeleton consumes the focused duration token');
  assert.equal(systemReduced?.[1], '1', 'system reduced-motion keeps pseudo-element animations to one iteration');
  assert.equal(lookReduced?.[1], '1', 'Look Studio reduced motion keeps pseudo-element animations to one iteration');
});
