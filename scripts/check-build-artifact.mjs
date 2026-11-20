import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expectedDistEntries = ['business-finance-public', 'index.html'];
const expectedPreviewFiles = [
  'app.js',
  'demo-role.js',
  'icons.svg',
  'index.html',
  'look-studio.css',
  'look-studio.js'
];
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
  if (!metadata.isDirectory()) fail(`${label} is not a directory: ${dirPath}`);
}

function expectRegularFile(filePath, label) {
  const metadata = statPath(filePath, label);
  if (!metadata.isFile()) fail(`${label} is not a regular file: ${filePath}`);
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

function validateRootEntry(entryHtml, basePath) {
  const requiredPatterns = [
    [/window\.location\.pathname\.replace\(/, 'path-aware redirect'],
    [/new URL\(\s*['"]business-finance-public\/['"]\s*,/, 'relative demo destination'],
    [/window\.location\.replace\(\s*demoUrl\.href\s*\)/, 'automatic preview navigation']
  ];

  for (const [pattern, description] of requiredPatterns) {
    if (!pattern.test(entryHtml)) fail(`Pages root is missing its ${description}`);
  }
  const expectedFallback = `${basePath}business-finance-public/`;
  if (!entryHtml.includes(`href="${expectedFallback}"`) && !entryHtml.includes(`href='${expectedFallback}'`)) {
    fail(`Pages root is missing its no-script fallback under ${basePath}`);
  }
  if (/<script\b[^>]*\bsrc\s*=|<link\b[^>]*rel=["']stylesheet/i.test(entryHtml)) {
    fail('Pages root must not load an application bundle or stylesheet');
  }
  if (/src\/main\.js|supabase|login-form|signup-form/i.test(entryHtml)) {
    fail('Pages root must not mount the authenticated or Supabase-backed app');
  }
}

function validatePreviewEntry(previewDir) {
  const html = readFileSync(join(previewDir, 'index.html'), 'utf8');
  for (const reference of ['./look-studio.css', './icons.svg', './app.js']) {
    if (!html.includes(reference)) fail(`Preview entry is missing relative asset reference ${reference}`);
  }
  if (/(?:src|href)=["']\/(?!\/)/i.test(html)) {
    fail('Preview entry contains an absolute local asset path that would break under the GitHub Pages project base');
  }

  const appSource = readFileSync(join(previewDir, 'app.js'), 'utf8');
  for (const reference of ["'./demo-role.js'", "'./look-studio.js'"]) {
    if (!appSource.includes(reference)) fail(`Preview app is missing local module dependency ${reference}`);
  }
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
  validateRootEntry(readFileSync(entryHtmlPath, 'utf8'), basePath);

  const previewDir = join(outputDir, 'business-finance-public');
  expectDirectory(previewDir, 'Isolated public preview directory');
  const previewEntries = readdirSync(previewDir, { withFileTypes: true });
  for (const entry of previewEntries) {
    if (entry.isSymbolicLink()) fail(`Symbolic links are not allowed in the preview: ${entry.name}`);
    if (!entry.isFile()) fail(`Preview runtime entry is not a regular file: ${entry.name}`);
  }
  expectExactNames(previewEntries.map((entry) => entry.name), expectedPreviewFiles, 'preview runtime file');
  for (const filename of expectedPreviewFiles) {
    expectRegularFile(join(previewDir, filename), `Preview runtime file ${filename}`);
  }
  validatePreviewEntry(previewDir);

  return { basePath, previewFiles: [...expectedPreviewFiles].sort((left, right) => left.localeCompare(right)) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const requestedDist = process.argv[2] ? resolve(process.argv[2]) : resolve(projectRoot, 'dist');
  try {
    const result = validateBuildArtifact({ distDir: requestedDist });
    console.log(
      `Validated ${basename(requestedDist)}: path-aware root redirect to the isolated preview; ` +
      `${result.previewFiles.length} approved runtime files; repository-only content excluded.`
    );
  } catch (error) {
    console.error(`Build artifact check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
