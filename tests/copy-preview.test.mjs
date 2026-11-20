import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as previewCopy from '../scripts/copy-preview.mjs';

const runtimeFiles = ['app.js', 'demo-role.js', 'icons.svg', 'index.html', 'look-studio.css', 'look-studio.js'];

test('copyPreviewAssets copies only the isolated preview runtime files', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'mh-orbs-preview-copy-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));

  const sourceDir = join(workspace, 'source');
  const destinationDir = join(workspace, 'dist', 'business-finance-public');
  mkdirSync(sourceDir, { recursive: true });
  mkdirSync(destinationDir, { recursive: true });

  for (const file of runtimeFiles) writeFileSync(join(sourceDir, file), `runtime:${file}`);
  writeFileSync(join(sourceDir, 'README.md'), 'repository-only documentation');
  writeFileSync(join(sourceDir, 'THIRD_PARTY_NOTICES.md'), 'repository-only notices');
  writeFileSync(join(sourceDir, 'package.json'), '{"scripts":{"test":"do not publish"}}');
  mkdirSync(join(sourceDir, 'tests'));
  writeFileSync(join(sourceDir, 'tests', 'preview.test.mjs'), 'repository-only tests');

  await previewCopy.copyPreviewAssets?.({ sourceDir, destinationDir });

  assert.deepEqual(readdirSync(destinationDir).sort(), runtimeFiles, 'the build output contains only the six runtime assets');
  assert.equal(readFileSync(join(destinationDir, 'index.html'), 'utf8'), 'runtime:index.html');
});
