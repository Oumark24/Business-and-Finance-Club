import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

let validateBuildArtifact;
let checkerLoadError;
try {
  ({ validateBuildArtifact } = await import('../scripts/check-build-artifact.mjs'));
} catch (error) {
  checkerLoadError = error;
}

const previewRuntimeFiles = [
  'app.js',
  'demo-role.js',
  'icons.svg',
  'index.html',
  'look-studio.css',
  'look-studio.js'
];
const basePath = '/Business-and-Finance-Club/';

async function createValidArtifact(t) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'mh-orbs-build-artifact-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const distDir = path.join(tempRoot, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  const previewDir = path.join(distDir, 'business-finance-public');
  await mkdir(assetsDir, { recursive: true });
  await mkdir(previewDir, { recursive: true });
  await writeFile(
    path.join(distDir, 'index.html'),
    '<script type="module" src="/Business-and-Finance-Club/assets/app-abc.js"></script>\n<link rel="stylesheet" href="/Business-and-Finance-Club/assets/app-abc.css">\n'
  );
  await writeFile(path.join(assetsDir, 'app-abc.js'), 'console.log("app");');
  await writeFile(
    path.join(assetsDir, 'app-abc.css'),
    '@font-face{font-family:test;src:url(/Business-and-Finance-Club/assets/font-abc.woff2)}'
  );
  await writeFile(path.join(assetsDir, 'font-abc.woff2'), 'font');
  for (const filename of previewRuntimeFiles) {
    await writeFile(path.join(previewDir, filename), `preview runtime: ${filename}`);
  }
  return { distDir, assetsDir, previewDir };
}

function testWhenCheckerExists(name, run) {
  test(name, async (t) => {
    if (typeof validateBuildArtifact !== 'function') {
      t.skip('build artifact validator is not implemented yet');
      return;
    }
    await run(t);
  });
}

test('build artifact validator is available for the deployment gate', () => {
  assert.equal(
    typeof validateBuildArtifact,
    'function',
    `Missing artifact validation behavior${checkerLoadError ? `: ${checkerLoadError.message}` : ''}`
  );
});

testWhenCheckerExists('validates project-base assets and the six-file isolated preview', async (t) => {
  const { distDir } = await createValidArtifact(t);
  const result = validateBuildArtifact({ distDir });

  assert.deepEqual(result.entryAssets, ['app-abc.css', 'app-abc.js']);
  assert.deepEqual(result.fontAssets, ['font-abc.woff2']);
  assert.deepEqual(result.previewFiles, previewRuntimeFiles);
});

testWhenCheckerExists('includes literal dynamic imports in the product JavaScript asset closure', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await writeFile(
    path.join(assetsDir, 'app-abc.js'),
    "globalThis.warning = \"Add `import '@supabase/supabase-js/tracing'` to the application entry\";\nglobalThis.loadApp = () => import(`./chunk-def.js`);"
  );
  await writeFile(path.join(assetsDir, 'chunk-def.js'), 'console.log("split chunk");');

  const result = validateBuildArtifact({ distDir });
  assert.deepEqual(result.javascriptAssets, ['app-abc.js', 'chunk-def.js']);
});

testWhenCheckerExists('rejects an HTML entry asset outside the configured GitHub Pages base', async (t) => {
  const { distDir } = await createValidArtifact(t);

  assert.throws(
    () => validateBuildArtifact({ distDir, basePath: '/wrong-project/' }),
    /project base path/
  );
});

testWhenCheckerExists('rejects repository-only directories from the Pages artifact', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await mkdir(path.join(distDir, 'supabase'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected dist root entry.*supabase/);
});

testWhenCheckerExists('rejects unapproved files inside the isolated public preview', async (t) => {
  const { distDir, previewDir } = await createValidArtifact(t);
  await writeFile(path.join(previewDir, 'README.md'), 'not a runtime asset');

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected preview runtime entry.*README.md/);
});

testWhenCheckerExists('rejects unreferenced files from the Pages product assets', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await writeFile(path.join(assetsDir, 'unreferenced-secret.txt'), 'not an approved product asset');

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected product asset file.*unreferenced-secret\.txt/);
});

testWhenCheckerExists('rejects nested directories in the Pages product assets', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await mkdir(path.join(assetsDir, 'unapproved-nested-directory'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected product asset directory.*unapproved-nested-directory/);
});

testWhenCheckerExists('rejects symbolic links in the Pages product assets', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await symlink('app-abc.js', path.join(assetsDir, 'linked-app.js'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Symbolic links are not allowed.*linked-app\.js/);
});

testWhenCheckerExists('rejects a missing asset referenced by the product entry', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(
    path.join(distDir, 'index.html'),
    '<script type="module" src="/Business-and-Finance-Club/assets/missing.js"></script>\n<link rel="stylesheet" href="/Business-and-Finance-Club/assets/app-abc.css">\n'
  );

  assert.throws(() => validateBuildArtifact({ distDir }), /Missing .*asset.*missing.js/i);
});
