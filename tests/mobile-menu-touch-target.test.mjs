import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Window } from 'happy-dom';

const styles = ['tokens.css', 'shell.css', 'responsive.css']
  .map((name) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8'))
  .join('\n');

test('mobile drawer opener resolves to a 44px by 44px touch target at phone width', () => {
  const window = new Window({ width: 390, height: 844 });
  try {
    const style = window.document.createElement('style');
    style.textContent = styles;
    window.document.head.append(style);

    const opener = window.document.createElement('button');
    opener.className = 'nav-toggle';
    window.document.body.append(opener);

    const computed = window.getComputedStyle(opener);
    assert.ok(Number.parseFloat(computed.width) >= 44, `menu width should be at least 44px; got ${computed.width}`);
    assert.ok(Number.parseFloat(computed.height) >= 44, `menu height should be at least 44px; got ${computed.height}`);
  } finally {
    window.happyDOM.abort();
  }
});
