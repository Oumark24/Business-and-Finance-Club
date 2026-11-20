import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const controllerPath = fileURLToPath(new URL('../app.js', import.meta.url));
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
let vite;
let cacheDir;
let controllerAst;
let shellHtml;
let controllerSource;

before(async () => {
  controllerSource = await readFile(controllerPath, 'utf8');
  controllerAst = parse(controllerSource, { ecmaVersion: 'latest', sourceType: 'module' });
  cacheDir = await mkdtemp(join(tmpdir(), 'mh-orbs-product-safety-vite-'));
  vite = await createServer({
    configFile,
    root: projectRoot,
    cacheDir,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });
  const { render } = await vite.ssrLoadModule('svelte/server');
  const { default: App } = await vite.ssrLoadModule('/src/App.svelte');
  shellHtml = render(App).body;
});

after(async () => {
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
});

function collectControllerIdentifiers(ast) {
  const identifiers = new Set();
  const strings = new Set();
  const visit = (node) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Identifier') identifiers.add(node.name);
    if (node.type === 'Literal' && typeof node.value === 'string') strings.add(node.value);
    for (const value of Object.values(node)) visit(value);
  };
  visit(ast);
  return { identifiers, strings };
}

test('root controller has no guest-demo entry point, state, helpers, or fake member IDs', () => {
  const { identifiers, strings } = collectControllerIdentifiers(controllerAst);
  for (const name of ['startDemo', 'demoMode', 'renderDemoActivity', 'refreshDemoPortal', 'applyDemoTrade']) {
    assert.equal(identifiers.has(name), false, `root controller must not retain ${name}`);
  }
  for (const id of ['DEMO-STUDENT-001', 'DEMO-CLUB', 'DEMO-MEMBER-002']) {
    assert.equal(strings.has(id), false, `root controller must not contain fake member ID ${id}`);
  }
});

test('Supabase email callbacks use the GitHub Pages project base', () => {
  const pagesCallback = new URL('/Business-and-Finance-Club/', 'https://oumark24.github.io').href;
  assert.equal(pagesCallback, 'https://oumark24.github.io/Business-and-Finance-Club/');
  assert.match(controllerSource, /const authRedirectUrl = new URL\(import\.meta\.env\.BASE_URL, window\.location\.origin\)\.href;/);
  assert.match(controllerSource, /emailRedirectTo:\s*authRedirectUrl/);
  assert.match(controllerSource, /resetPasswordForEmail\(email,\s*\{\s*redirectTo:\s*authRedirectUrl\s*\}\)/);
  assert.doesNotMatch(controllerSource, /emailRedirectTo:\s*`\$\{window\.location\.origin\}\/`|redirectTo:\s*window\.location\.origin\s*\+\s*['"]\/['"]/);
});

test('the rendered authenticated product shell has no empty demo banner', () => {
  assert.doesNotMatch(shellHtml, /\bid="demo-banner"/);
});
