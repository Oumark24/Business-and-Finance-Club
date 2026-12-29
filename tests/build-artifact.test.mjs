import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

let validateBuildArtifact;
let validateSandboxArtifact;
let checkerLoadError;
try {
  ({ validateBuildArtifact, validateSandboxArtifact } = await import('../scripts/check-build-artifact.mjs'));
} catch (error) {
  checkerLoadError = error;
}

const basePath = '/Business-and-Finance-Club/';
const validRootEntry = `<!doctype html>
<meta name="robots" content="noindex, nofollow">
<div id="app"></div>
<link rel="stylesheet" href="${basePath}assets/app.css">
<script type="module" src="${basePath}assets/app.js"></script>
`;

async function createValidArtifact(t) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'mh-orbs-build-artifact-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const distDir = path.join(tempRoot, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  const iconsDir = path.join(distDir, 'icons');
  await mkdir(assetsDir, { recursive: true });
  await mkdir(iconsDir, { recursive: true });
  await writeFile(path.join(distDir, 'manifest.webmanifest'), '{}\n');
  await writeFile(path.join(distDir, 'sw.js'), '/* PWA fixture */\n');
  await writeFile(path.join(iconsDir, 'icon-192.png'), 'test icon\n');
  await writeFile(path.join(iconsDir, 'icon-512.png'), 'test icon\n');
  await writeFile(path.join(iconsDir, 'icon-maskable-512.png'), 'test icon\n');
  await writeFile(path.join(distDir, 'index.html'), validRootEntry);
  await writeFile(path.join(assetsDir, 'app.js'), "import './chunk.js';\n");
  await writeFile(path.join(assetsDir, 'chunk.js'), 'export const appReady = true;\n');
  await writeFile(path.join(assetsDir, 'app.css'), 'body { color: #fff; }\n');
  return { distDir, assetsDir };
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

testWhenCheckerExists('validates the canonical Pages entry and product asset bundle', async (t) => {
  const { distDir } = await createValidArtifact(t);
  const result = validateBuildArtifact({ distDir });

  assert.equal(result.basePath, basePath);
  assert.deepEqual(result.entry.scriptUrls, [`${basePath}assets/app.js`]);
  assert.deepEqual(result.entry.stylesheetUrls, [`${basePath}assets/app.css`]);
  assert.deepEqual(result.assetFiles, ['assets/app.css', 'assets/app.js', 'assets/chunk.js']);
});

testWhenCheckerExists('rejects an invalid project base path setting', async (t) => {
  const { distDir } = await createValidArtifact(t);
  assert.throws(() => validateBuildArtifact({ distDir, basePath: 'wrong-project' }), /Invalid project base path/);
});

testWhenCheckerExists('rejects root assets that escape the Pages project base', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(path.join(distDir, 'index.html'), validRootEntry.replace(`${basePath}assets/app.js`, '/assets/app.js'));
  assert.throws(() => validateBuildArtifact({ distDir }), /GitHub Pages project base/);
});

testWhenCheckerExists('rejects a public root without noindex metadata', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(path.join(distDir, 'index.html'), validRootEntry.replace('<meta name="robots" content="noindex, nofollow">\n', ''));
  assert.throws(() => validateBuildArtifact({ distDir }), /noindex metadata/);
});

testWhenCheckerExists('rejects repository-only directories and the retired preview from the Pages artifact', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await mkdir(path.join(distDir, 'business-finance-public'));
  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected dist root entry.*business-finance-public/);
});

testWhenCheckerExists('rejects repository-only files from the Pages artifact', async (t) => {
  const { distDir } = await createValidArtifact(t);
  await writeFile(path.join(distDir, 'README.md'), 'repository documentation');
  assert.throws(() => validateBuildArtifact({ distDir }), /Unexpected dist root entry.*README/);
});

testWhenCheckerExists('rejects a missing application asset', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await rm(path.join(assetsDir, 'app.js'));
  assert.throws(() => validateBuildArtifact({ distDir }), /Missing Application asset/);
});

testWhenCheckerExists('rejects symlinks in the application asset tree', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await symlink('app.js', path.join(assetsDir, 'alias.js'));
  assert.throws(() => validateBuildArtifact({ distDir }), /Symbolic links are not allowed/);
});

testWhenCheckerExists('rejects backend endpoints from the public bundle', async (t) => {
  const { distDir, assetsDir } = await createValidArtifact(t);
  await writeFile(path.join(assetsDir, 'chunk.js'), 'fetch("https://example.supabase.co");\n');
  assert.throws(() => validateBuildArtifact({ distDir }), /Backend connector reference remains/);
});

function testWhenSandboxCheckerExists(name, run) {
  test(name, async (t) => {
    if (typeof validateSandboxArtifact !== 'function') {
      t.skip(`sandbox artifact validator is not implemented yet${checkerLoadError ? `: ${checkerLoadError.message}` : ''}`);
      return;
    }
    await run(t);
  });
}

async function createValidSandboxArtifact(t) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'mh-orbs-sandbox-artifact-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const distDir = path.join(tempRoot, 'dist-cloudflare');
  const assetsDir = path.join(distDir, 'assets');
  const sandboxDir = path.join(distDir, 'sandbox');
  await mkdir(assetsDir, { recursive: true });
  await mkdir(sandboxDir, { recursive: true });
  await writeFile(
    path.join(sandboxDir, 'index.html'),
    `<!doctype html>
<meta name="robots" content="noindex, nofollow">
<div id="sandbox-app"></div>
<link rel="stylesheet" href="/assets/sandbox.css">
<script type="module" src="/assets/sandbox.js"></script>
`
  );
  await writeFile(path.join(assetsDir, 'sandbox.js'), 'export const sandboxReady = true;\n');
  await writeFile(path.join(assetsDir, 'sandbox.css'), 'body { color: #fff; }\n');
  await writeFile(
    path.join(distDir, '_headers'),
    `/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Cross-Origin-Opener-Policy: same-origin\n  Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src 'self' data:; font-src 'self' data:; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; object-src 'none'\n`
  );
  return { distDir, assetsDir };
}

test('sandbox artifact validator is available for the deployment gate', () => {
  assert.equal(
    typeof validateSandboxArtifact,
    'function',
    `Missing sandbox artifact validation behavior${checkerLoadError ? `: ${checkerLoadError.message}` : ''}`
  );
});

testWhenSandboxCheckerExists('validates the separate Cloudflare sandbox artifact', async (t) => {
  const { distDir } = await createValidSandboxArtifact(t);
  const result = validateSandboxArtifact({ distDir });
  assert.ok(result.assetFiles.some((filename) => filename.endsWith('.js')));
  assert.ok(result.assetFiles.some((filename) => filename.endsWith('.css')));
});

testWhenSandboxCheckerExists('rejects a sandbox artifact missing its entry HTML', async (t) => {
  const { distDir } = await createValidSandboxArtifact(t);
  await rm(path.join(distDir, 'sandbox', 'index.html'));
  assert.throws(() => validateSandboxArtifact({ distDir }), /Sandbox entry HTML/);
});

testWhenSandboxCheckerExists('rejects a sandbox artifact missing required _headers', async (t) => {
  const { distDir } = await createValidSandboxArtifact(t);
  await rm(path.join(distDir, '_headers'));
  assert.throws(() => validateSandboxArtifact({ distDir }), /Cloudflare static asset _headers file/);
});

testWhenSandboxCheckerExists('rejects a sandbox artifact missing an individual security directive', async (t) => {
  const { distDir } = await createValidSandboxArtifact(t);
  await writeFile(
    path.join(distDir, '_headers'),
    `/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Cross-Origin-Opener-Policy: same-origin\n  Content-Security-Policy: default-src 'self'\n`
  );
  assert.throws(
    () => validateSandboxArtifact({ distDir }),
    /missing required directive: Permissions-Policy/
  );
});

testWhenSandboxCheckerExists('rejects sandbox assets outside the root deployment base', async (t) => {
  const { distDir } = await createValidSandboxArtifact(t);
  await writeFile(
    path.join(distDir, 'sandbox', 'index.html'),
    `<!doctype html>
<meta name="robots" content="noindex, nofollow">
<div id="sandbox-app"></div>
<link rel="stylesheet" href="/Business-and-Finance-Club/assets/sandbox.css">
<script type="module" src="/assets/sandbox.js"></script>
`
  );
  assert.throws(() => validateSandboxArtifact({ distDir }), /deployment base/);
});

testWhenSandboxCheckerExists('rejects backend endpoints from the sandbox bundle', async (t) => {
  const { distDir, assetsDir } = await createValidSandboxArtifact(t);
  await writeFile(path.join(assetsDir, 'sandbox.js'), 'fetch("https://example.firebaseio.com");\n');
  assert.throws(() => validateSandboxArtifact({ distDir }), /Backend connector reference remains/);
});
