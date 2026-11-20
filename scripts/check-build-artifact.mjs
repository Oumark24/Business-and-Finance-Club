import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expectedDistEntries = ['assets', 'business-finance-public', 'index.html'];
const expectedPreviewFiles = [
  'app.js',
  'demo-role.js',
  'icons.svg',
  'index.html',
  'look-studio.css',
  'look-studio.js'
];
const defaultBasePath = '/Business-and-Finance-Club/';
const bundleNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:js|css|woff2?|svg|png|webp|avif|ico)$/;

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
  if (!metadata.isDirectory()) fail(`${label} is not a directory: ${dirPath}`);
}

function expectRegularFile(filePath, label) {
  const metadata = statPath(filePath, label);
  if (!metadata.isFile()) fail(`${label} is not a regular file: ${filePath}`);
}

function safeAssetName(reference, basePath, extensions, label) {
  const prefix = `${basePath}assets/`;
  if (!reference.startsWith(prefix)) {
    fail(`${label} does not use project base path ${basePath}: ${reference}`);
  }
  const name = reference.slice(prefix.length);
  if (!bundleNamePattern.test(name) || !extensions.some((extension) => name.endsWith(extension))) {
    fail(`${label} has an invalid asset reference: ${reference}`);
  }
  return name;
}

function collectJavaScriptImports(source, importerName) {
  const references = new Set();
  const pending = [parse(source, { ecmaVersion: 'latest', sourceType: 'module' })];

  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      pending.push(...node);
      continue;
    }
    if (typeof node.type !== 'string') continue;

    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') {
      if (typeof node.source?.value === 'string') references.add(node.source.value);
    } else if (node.type === 'ImportExpression') {
      if (node.source.type === 'Literal' && typeof node.source.value === 'string') {
        references.add(node.source.value);
      } else if (node.source.type === 'TemplateLiteral' && node.source.expressions.length === 0) {
        references.add(node.source.quasis[0].value.cooked ?? node.source.quasis[0].value.raw);
      } else {
        fail(`Product JavaScript asset ${importerName} contains a non-literal dynamic import that cannot be safely validated`);
      }
    }

    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(value);
      else if (value && typeof value === 'object' && typeof value.type === 'string') pending.push(value);
    }
  }
  return references;
}

function safeJavaScriptAssetName(reference, importerName) {
  if (!reference.startsWith('./')) {
    fail(`JavaScript import from ${importerName} is not a local sibling asset: ${reference}`);
  }
  const name = reference.slice(2);
  if (!bundleNamePattern.test(name) || !name.endsWith('.js')) {
    fail(`JavaScript import from ${importerName} has an invalid asset reference: ${reference}`);
  }
  return name;
}

function listNames(directoryPath) {
  return readdirSync(directoryPath).sort((left, right) => left.localeCompare(right));
}

function collectTreeEntries(directoryPath, parentPath = '') {
  const entries = [];
  for (const entry of readdirSync(directoryPath, { withFileTypes: true })) {
    const relativePath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    const absolutePath = join(directoryPath, entry.name);
    entries.push({ entry, relativePath, absolutePath });
    if (entry.isDirectory()) entries.push(...collectTreeEntries(absolutePath, relativePath));
  }
  return entries;
}

function validateProductAssets(assetsDir, expectedAssetNames) {
  const actualEntries = collectTreeEntries(assetsDir);
  const actualFiles = new Set();

  for (const { entry, relativePath, absolutePath } of actualEntries) {
    if (entry.isSymbolicLink()) fail(`Symbolic links are not allowed in product assets: ${relativePath}`);
    if (entry.isDirectory()) fail(`Unexpected product asset directory: ${relativePath}`);
    if (!entry.isFile()) fail(`Unexpected product asset entry: ${relativePath}`);
    if (!expectedAssetNames.has(relativePath)) fail(`Unexpected product asset file: ${relativePath}`);
    expectRegularFile(absolutePath, `Product asset ${relativePath}`);
    actualFiles.add(relativePath);
  }

  for (const expectedAssetName of expectedAssetNames) {
    if (!actualFiles.has(expectedAssetName)) fail(`Missing expected product asset: ${expectedAssetName}`);
  }
}

export function validateBuildArtifact({ distDir = resolve(projectRoot, 'dist'), basePath = defaultBasePath } = {}) {
  const outputDir = resolve(distDir);
  if (typeof basePath !== 'string' || !basePath.startsWith('/') || !basePath.endsWith('/')) {
    fail(`Invalid project base path: ${String(basePath)}`);
  }
  expectDirectory(outputDir, 'Build output directory');

  const rootEntries = readdirSync(outputDir, { withFileTypes: true });
  for (const entry of rootEntries) {
    if (!expectedDistEntries.includes(entry.name)) {
      fail(`Unexpected dist root entry: ${entry.name}`);
    }
    if (entry.name === 'index.html') {
      if (!entry.isFile()) fail(`Product entry is not a regular file: ${entry.name}`);
    } else if (!entry.isDirectory()) {
      fail(`Expected a directory in dist: ${entry.name}`);
    }
  }
  for (const expectedEntry of expectedDistEntries) {
    if (!rootEntries.some((entry) => entry.name === expectedEntry)) {
      fail(`Missing expected dist entry: ${expectedEntry}`);
    }
  }

  const assetsDir = join(outputDir, 'assets');
  const previewDir = join(outputDir, 'business-finance-public');
  expectDirectory(assetsDir, 'Product assets directory');
  expectDirectory(previewDir, 'Isolated public preview directory');

  const entryHtmlPath = join(outputDir, 'index.html');
  expectRegularFile(entryHtmlPath, 'Product entry HTML');
  const entryHtml = readFileSync(entryHtmlPath, 'utf8');
  const entryReferences = [...entryHtml.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => match[1])
    .filter((reference) => /\.(?:js|css)$/.test(reference));
  const entryAssets = new Set();
  for (const reference of entryReferences) {
    const name = safeAssetName(reference, basePath, ['.js', '.css'], 'Product entry asset');
    expectRegularFile(join(assetsDir, name), `Bundled asset ${name}`);
    entryAssets.add(name);
  }
  const sortedEntryAssets = [...entryAssets].sort((left, right) => left.localeCompare(right));
  if (!sortedEntryAssets.some((name) => name.endsWith('.js'))) {
    fail('Product entry does not reference a bundled JavaScript asset');
  }
  if (!sortedEntryAssets.some((name) => name.endsWith('.css'))) {
    fail('Product entry does not reference a bundled CSS asset');
  }

  const javascriptAssets = new Set(sortedEntryAssets.filter((name) => name.endsWith('.js')));
  const pendingJavaScriptAssets = [...javascriptAssets];
  for (let index = 0; index < pendingJavaScriptAssets.length; index += 1) {
    const importerName = pendingJavaScriptAssets[index];
    const source = readFileSync(join(assetsDir, importerName), 'utf8');
    for (const reference of collectJavaScriptImports(source, importerName)) {
      const name = safeJavaScriptAssetName(reference, importerName);
      expectRegularFile(join(assetsDir, name), `Imported JavaScript asset ${name}`);
      if (!javascriptAssets.has(name)) {
        javascriptAssets.add(name);
        pendingJavaScriptAssets.push(name);
      }
    }
  }
  const sortedJavaScriptAssets = [...javascriptAssets].sort((left, right) => left.localeCompare(right));

  const fontAssets = new Set();
  for (const cssFile of sortedEntryAssets.filter((name) => name.endsWith('.css'))) {
    const css = readFileSync(join(assetsDir, cssFile), 'utf8');
    for (const match of css.matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/g)) {
      const reference = match[1];
      if (/^(?:data:|https?:|#)/i.test(reference)) continue;
      const name = safeAssetName(reference, basePath, ['.woff', '.woff2', '.svg', '.png', '.webp', '.avif', '.ico'], 'CSS asset');
      expectRegularFile(join(assetsDir, name), `CSS bundled asset ${name}`);
      fontAssets.add(name);
    }
  }

  validateProductAssets(assetsDir, new Set([...entryAssets, ...fontAssets, ...javascriptAssets]));

  const previewEntries = readdirSync(previewDir, { withFileTypes: true });
  for (const entry of previewEntries) {
    if (!expectedPreviewFiles.includes(entry.name)) {
      fail(`Unexpected preview runtime entry: ${entry.name}`);
    }
    if (!entry.isFile()) fail(`Preview runtime entry is not a regular file: ${entry.name}`);
  }
  for (const expectedFile of expectedPreviewFiles) {
    if (!previewEntries.some((entry) => entry.name === expectedFile)) {
      fail(`Missing approved preview runtime file: ${expectedFile}`);
    }
  }

  return {
    basePath,
    entryAssets: sortedEntryAssets,
    javascriptAssets: sortedJavaScriptAssets,
    fontAssets: [...fontAssets].sort((left, right) => left.localeCompare(right)),
    previewFiles: listNames(previewDir)
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const requestedDist = process.argv[2] ? resolve(process.argv[2]) : resolve(projectRoot, 'dist');
  try {
    const result = validateBuildArtifact({ distDir: requestedDist });
    console.log(
      `Validated ${basename(requestedDist)}: ${result.entryAssets.length} product assets use ${result.basePath}; ` +
      `${result.fontAssets.length} local CSS assets; ${result.previewFiles.length} approved preview runtime files; repository-only content excluded.`
    );
  } catch (error) {
    console.error(`Build artifact check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
