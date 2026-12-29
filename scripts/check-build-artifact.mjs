import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expectedDistEntries = ['assets', 'index.html', 'manifest.webmanifest', 'sw.js', 'icons'];
const defaultBasePath = '/Business-and-Finance-Club/';

function fail(message) {
  throw new Error(message);
}

function statPath(filePath, label) {
  try {
    return lstatSync(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') fail(`Missing ${label}: ${filePath}`);
    throw error;
  }
}

function expectDirectory(dirPath, label) {
  const metadata = statPath(dirPath, label);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) fail(`${label} is not a regular directory: ${dirPath}`);
}

function expectRegularFile(filePath, label) {
  const metadata = statPath(filePath, label);
  if (!metadata.isFile() || metadata.isSymbolicLink()) fail(`${label} is not a regular file: ${filePath}`);
}

function expectExactNames(actualNames, expectedNames, label) {
  const actual = [...actualNames].sort((left, right) => left.localeCompare(right));
  const expected = [...expectedNames].sort((left, right) => left.localeCompare(right));
  for (const name of actual) {
    if (!expected.includes(name)) fail(`Unexpected ${label}: ${name}`);
  }
  for (const name of expected) {
    if (!actual.includes(name)) fail(`Missing ${label}: ${name}`);
  }
}

function listAssetFiles(directory, prefix = '') {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const relativePath = prefix ? join(prefix, entry.name) : entry.name;
    const absolutePath = join(directory, entry.name);
    if (entry.isSymbolicLink()) fail(`Symbolic links are not allowed in build assets: ${relativePath}`);
    if (entry.isDirectory()) {
      files.push(...listAssetFiles(absolutePath, relativePath));
    } else if (entry.isFile()) {
      files.push(relativePath);
    } else {
      fail(`Unexpected build asset entry: ${relativePath}`);
    }
  }
  return files;
}

function localAssetPath(url, basePath, outputDir, label) {
  if (!url.startsWith(basePath + 'assets/')) {
    fail(`${label} must use the GitHub Pages project base and assets directory: ${url}`);
  }
  const relativePath = decodeURIComponent(url.slice(basePath.length));
  const filePath = resolve(outputDir, relativePath);
  if (!filePath.startsWith(resolve(outputDir) + '/')) fail(`${label} escapes the build output: ${url}`);
  expectRegularFile(filePath, `${label} ${url}`);
  return relative(outputDir, filePath).replaceAll('\\', '/');
}

function validateRootEntry(entryHtml, basePath, outputDir) {
  if (!/<div\s+id=["']app["']\s*>/i.test(entryHtml)) fail('Pages root is missing the Svelte mount target');
  if (!/<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']/i.test(entryHtml)) {
    fail('Pages root is missing noindex metadata');
  }
  if (/business-finance-public|demo-role\.js/i.test(entryHtml)) fail('Pages root must not link to the retired fictional preview');

  const tags = [...entryHtml.matchAll(/<(script|link)\b[^>]*>/gi)].map(([tag]) => tag);
  const moduleScripts = tags.filter((tag) => /<script\b/i.test(tag) && /\btype=["']module["']/i.test(tag));
  const stylesheets = tags.filter((tag) => /<link\b/i.test(tag) && /\brel=["']stylesheet["']/i.test(tag));
  const scriptUrls = moduleScripts.map((tag) => tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]).filter(Boolean);
  const stylesheetUrls = stylesheets.map((tag) => tag.match(/\bhref=["']([^"']+)["']/i)?.[1]).filter(Boolean);
  if (scriptUrls.length === 0) fail('Pages root is missing its built Svelte module');
  if (stylesheetUrls.length === 0) fail('Pages root is missing its built application stylesheet');

  const referencedFiles = new Set();
  for (const url of [...scriptUrls, ...stylesheetUrls]) {
    referencedFiles.add(localAssetPath(url, basePath, outputDir, 'Application asset'));
  }
  for (const filename of referencedFiles) {
    if (!filename.startsWith('assets/')) fail(`Application asset is outside the assets directory: ${filename}`);
  }
  return { scriptUrls, stylesheetUrls };
}

export function validateBuildArtifact({ distDir = resolve(projectRoot, 'dist'), basePath = defaultBasePath } = {}) {
  const outputDir = resolve(distDir);
  if (typeof basePath !== 'string' || !basePath.startsWith('/') || !basePath.endsWith('/')) {
    fail(`Invalid project base path: ${String(basePath)}`);
  }
  expectDirectory(outputDir, 'Build output directory');
  expectExactNames(readdirSync(outputDir), expectedDistEntries, 'dist root entry');

  const entryHtmlPath = join(outputDir, 'index.html');
  expectRegularFile(entryHtmlPath, 'Pages root entry HTML');
  const entry = validateRootEntry(readFileSync(entryHtmlPath, 'utf8'), basePath, outputDir);

  const assetsDir = join(outputDir, 'assets');
  expectDirectory(assetsDir, 'Application assets directory');
  const assetFiles = listAssetFiles(assetsDir).map((filename) => `assets/${filename}`).sort((a, b) => a.localeCompare(b));
  if (assetFiles.length === 0) fail('Application assets directory is empty');
  if (!assetFiles.some((filename) => filename.endsWith('.js'))) fail('Application bundle is missing');
  if (!assetFiles.some((filename) => filename.endsWith('.css'))) fail('Application stylesheet is missing');

  const backendReference = /supabase|firebase|firestore|rpc_(?:transfer|move|trade|admin|submit)/i;
  const sourceAssets = assetFiles.filter((filename) => /\.(?:js|css)$/i.test(filename));
  for (const filename of sourceAssets) {
    const content = readFileSync(join(outputDir, filename), 'utf8');
    if (backendReference.test(content)) fail(`Backend connector reference remains in the Pages bundle: ${filename}`);
  }

  return { basePath, assetFiles, entry };
}

export function validateSandboxArtifact({
  distDir = resolve(projectRoot, '.cloudflare/output/v1/workers/default/assets')
} = {}) {
  const outputDir = resolve(distDir);
  expectDirectory(outputDir, 'Cloudflare build output directory');

  const entryHtmlPath = join(outputDir, 'sandbox', 'index.html');
  expectRegularFile(entryHtmlPath, 'Sandbox entry HTML');
  const entryHtml = readFileSync(entryHtmlPath, 'utf8');
  if (!/<div\s+id=["']sandbox-app["']\s*>/i.test(entryHtml)) fail('Sandbox entry is missing the Svelte mount target');
  if (!/<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']/i.test(entryHtml)) {
    fail('Sandbox entry is missing noindex metadata');
  }

  const tags = [...entryHtml.matchAll(/<(script|link)\b[^>]*>/gi)].map(([tag]) => tag);
  const moduleScripts = tags.filter((tag) => /<script\b/i.test(tag) && /\btype=["']module["']/i.test(tag));
  const stylesheets = tags.filter((tag) => /<link\b/i.test(tag) && /\brel=["']stylesheet["']/i.test(tag));
  const scriptUrls = moduleScripts.map((tag) => tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]).filter(Boolean);
  const stylesheetUrls = stylesheets.map((tag) => tag.match(/\bhref=["']([^"']+)["']/i)?.[1]).filter(Boolean);
  if (scriptUrls.length === 0) fail('Sandbox entry is missing its built Svelte module');
  if (stylesheetUrls.length === 0) fail('Sandbox entry is missing its built application stylesheet');

  for (const url of [...scriptUrls, ...stylesheetUrls]) {
    if (!url.startsWith('/assets/')) {
      fail(`Sandbox asset must use the '/' deployment base and assets directory: ${url}`);
    }
    const relativePath = decodeURIComponent(url.slice(1));
    const filePath = resolve(outputDir, relativePath);
    if (!filePath.startsWith(resolve(outputDir) + '/')) fail(`Sandbox asset escapes the build output: ${url}`);
    expectRegularFile(filePath, `Sandbox asset ${url}`);
  }

  const assetsDir = join(outputDir, 'assets');
  expectDirectory(assetsDir, 'Sandbox assets directory');
  const assetFiles = listAssetFiles(assetsDir).map((filename) => `assets/${filename}`).sort((a, b) => a.localeCompare(b));
  if (assetFiles.length === 0) fail('Sandbox assets directory is empty');
  if (!assetFiles.some((filename) => filename.endsWith('.js'))) fail('Sandbox bundle is missing');
  if (!assetFiles.some((filename) => filename.endsWith('.css'))) fail('Sandbox stylesheet is missing');

  const headersPath = join(outputDir, '_headers');
  expectRegularFile(headersPath, 'Cloudflare static asset _headers file');
  const headersContent = readFileSync(headersPath, 'utf8');
  for (const directive of [
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Referrer-Policy: no-referrer',
    'Permissions-Policy: camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy: same-origin',
    'Content-Security-Policy: default-src \'self\'; script-src \'self\' https://challenges.cloudflare.com; style-src \'self\' \'unsafe-inline\'; connect-src \'self\' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src \'self\' data:; font-src \'self\' data:; base-uri \'self\'; frame-ancestors \'none\'; form-action \'self\'; object-src \'none\''
  ]) {
    if (!headersContent.includes(directive)) {
      fail(`Cloudflare _headers file is missing required directive: ${directive}`);
    }
  }

  const backendReference = /supabase|firebase|firestore|rpc_(?:transfer|move|trade|admin|submit)/i;
  const sourceAssets = assetFiles.filter((filename) => /\.(js|css)$/i.test(filename));
  for (const filename of sourceAssets) {
    const content = readFileSync(join(outputDir, filename), 'utf8');
    if (backendReference.test(content)) fail(`Backend connector reference remains in the sandbox bundle: ${filename}`);
  }

  return { assetFiles, entry: { scriptUrls, stylesheetUrls } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sandboxMode = args.includes('--sandbox');
  const requestedDir = args.find((arg) => arg !== '--sandbox');
  try {
    if (sandboxMode) {
      const result = validateSandboxArtifact({ distDir: requestedDir ? resolve(requestedDir) : undefined });
      console.log(
        `Validated Cloudflare sandbox artifact: ${result.assetFiles.length} application assets, ` +
        `deployment base /, separate from the Pages dist/ build, and no backend connectors in the sandbox bundle.`
      );
    } else {
      const requestedDist = requestedDir ? resolve(requestedDir) : resolve(projectRoot, 'dist');
      const result = validateBuildArtifact({ distDir: requestedDist });
      console.log(
        `Validated ${basename(requestedDist)}: canonical Svelte entry, ${result.assetFiles.length} application assets, ` +
        `Pages base ${result.basePath}, and no backend connectors in the public bundle.`
      );
    }
  } catch (error) {
    console.error(`Build artifact check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
