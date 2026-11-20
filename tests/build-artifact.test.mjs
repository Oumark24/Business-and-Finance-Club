import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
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

const validRootEntry = `<!doctype html>
<script>
  (() => {
    const basePath = window.location.pathname.replace(/\\/?$/, '/');
    const demoUrl = new URL('business-finance-public/', \`\${window.location.origin}\${basePath}\`);
    window.location.replace(demoUrl.href);
  })();
</script>
<a href="/Business-and-Finance-Club/business-finance-public/">open the demo</a>
`;
const validPreviewEntry = `<!doctype html>
<link rel="stylesheet" href="./look-studio.css">
<svg><use href="./icons.svg#menu"></use></svg>
<script type="module" src="./app.js"></script>
`;

async function createValidArtifact(t) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'mh-orbs-build-artifact-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const distDir = path.join(tempRoot, 'dist');
  const previewDir = path.join(distDir, 'business-finance-public');
  await mkdir(previewDir, { recursive: true });
  await writeFile(path.join(distDir, 'index.html'), validRootEntry);
  await writeFile(path.join(previewDir, 'index.html'), validPreviewEntry);
  await writeFile(path.join(previewDir, 'app.js'), "import './demo-role.js';\nimport './look-studio.js';\n");
  for (const filename of previewRuntimeFiles) {
    if (filename !== 'index.html' && filename !== 'app.js') {
      await writeFile(path.join(previewDir, filename), `preview runtime: ${filename}`);
    }
  }
  return { distDir, previewDir };
}

function testWhenCheckerExists(name, run) {
  test(name, async (t) => {
    if (typeof validateBuildArtifact !== 'function') {
      t.skip(`build artifact validator is not implemented yet${checkerLoadError ? `: ${checkerLoadError.message}` : ''}`);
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

testWhenCheckerExists('validates a relative Pages redirect and the six-file isolated preview', async (t) => {
  const { distDir } = await createValidArtifact(t);
  const result = validateBuildArtifact({ distDir });

  assert.equal(result.basePath, basePath);
  assert.deepEqual(result.previewFiles, [...previewRuntimeFiles].sort((left, right) => left.localeCompare(right)));
});

testWhenCheckerExists('rejects a no-script fallback outside the Pages project base', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(
    path.join(distDir, 'index.html'),
    validRootEntry.replace('/Business-and-Finance-Club/business-finance-public/', './business-finance-public/')
  );

  assert.throws(() => validateBuildArtifact({ distDir }), /no-script fallback under/);
});

testWhenCheckerExists('rejects an invalid project base path setting', async (t) => {
  const { distDir } = await createValidArtifact(t);

  assert.throws(() => validateBuildArtifact({ distDir, basePath: 'wrong-project' }), /Invalid project base path/);
});

testWhenCheckerExists('rejects repository-only directories from the Pages artifact', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await mkdir(path.join(distDir, 'supabase'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected dist root entry.*supabase/);
});

testWhenCheckerExists('rejects app bundles from the Pages root artifact', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await mkdir(path.join(distDir, 'assets'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected dist root entry.*assets/);
});

testWhenCheckerExists('rejects unapproved files inside the isolated public preview', async (t) => {
  const { distDir, previewDir } = await createValidArtifact(t);
  await writeFile(path.join(previewDir, 'README.md'), 'not a runtime asset');

  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected preview runtime file.*README.md/);
});

testWhenCheckerExists('rejects a missing preview runtime file', async (t) => {
  const { distDir, previewDir } = await createValidArtifact(t);
  await rm(path.join(previewDir, 'demo-role.js'));

  assert.throws(() => validateBuildArtifact({ distDir }), /Missing preview runtime file.*demo-role.js/);
});

testWhenCheckerExists('rejects an authenticated app bundle from the root entry', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(
    path.join(distDir, 'index.html'),
    validRootEntry.replace('</script>', '</script>\n<script type="module" src="/src/main.js"></script>')
  );

  assert.throws(() => validateBuildArtifact({ distDir }), /must not load an application bundle or stylesheet/);
});

testWhenCheckerExists('rejects an absolute demo target that would escape a Pages project base', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(
    path.join(distDir, 'index.html'),
    validRootEntry.replace("'business-finance-public/'", "'/Business-and-Finance-Club/business-finance-public/'")
  );

  assert.throws(() => validateBuildArtifact({ distDir }), /relative demo destination/);
});

testWhenCheckerExists('rejects absolute local asset paths in the preview entry', async (t) => {
  const { distDir, previewDir } = await createValidArtifact(t);
  await writeFile(
    path.join(previewDir, 'index.html'),
    validPreviewEntry.replace('./look-studio.css', '/look-studio.css')
  );

  assert.throws(() => validateBuildArtifact({ distDir }), /relative asset reference/);
});
