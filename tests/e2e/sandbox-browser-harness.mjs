// Isolated browser-test harness for the real MHS ORBS application.
//
// This file is test-only. It builds the production Svelte bundle, runs the real
// Worker module graph in Miniflare with a fresh local D1 database, and serves
// the bundle through a same-origin proxy so HttpOnly session cookies behave
// exactly as they do in a browser. The wrapper adds a token-guarded outbox and
// a mocked Turnstile verification endpoint; neither exists in production.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Miniflare } from 'miniflare';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

import { importSchoolCalendar } from '../../src/sandbox/server/calendar-service.js';
import { createD1Db } from '../../src/sandbox/server/d1.js';
import { initializeEconomy } from '../../src/sandbox/server/initialization.js';

export const E2E_SEASON_ID = 'season-browser-e2e';
export const E2E_SCHOOL_CODE = '123456';
export const E2E_TURNSTILE_TOKEN = 'valid-e2e-token';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sourceRoot = path.join(projectRoot, 'src');
const sandboxRoot = path.join(sourceRoot, 'sandbox');

// Load the actual Worker dependency graph rather than maintaining a second
// copy of its handler in the test. The wrapper is the only additional module.
function loadWorkerModules() {
  const modules = {};
  function add(file) {
    const name = path.relative(sourceRoot, file).split(path.sep).join('/');
    if (modules[name]) return;
    const contents = readFileSync(file, 'utf8');
    modules[name] = { type: 'esm', contents };
    for (const match of contents.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      let target = path.resolve(path.dirname(file), match[1]);
      if (!path.extname(target)) target += '.js';
      if (target.startsWith(`${sourceRoot}${path.sep}`) && existsSync(target)) add(target);
    }
  }
  add(path.join(sandboxRoot, 'worker.js'));
  modules['e2e-worker.js'] = {
    type: 'esm',
    contents: `
      import worker from './sandbox/worker.js';
      const outbox = [];
      function testEnv(env) {
        return { ...env, EMAIL_OUTBOX: outbox };
      }
      export default {
        async fetch(request, env, ctx) {
          const url = new URL(request.url);
          if (url.pathname === '/__e2e/outbox' || url.pathname === '/__e2e/context') {
            if (request.headers.get('x-e2e-token') !== env.E2E_TOKEN) {
              return new Response('Not found', { status: 404 });
            }
            if (url.pathname === '/__e2e/context') {
              return Response.json({ now: new Date().toISOString() });
            }
            return Response.json({ messages: outbox });
          }
          return worker.fetch(request, testEnv(env), ctx);
        },
        async scheduled(event, env, ctx) {
          return worker.scheduled(event, testEnv(env), ctx);
        }
      };
    `
  };
  return modules;
}

// D1's exec method accepts one statement, while migration files contain many
// statements and trigger bodies. Split only at real statement terminators.
export function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (char === quote && next === quote) index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '-' && next === '-') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char !== ';') continue;
    const candidate = sql.slice(start, index + 1);
    const beforeSemicolon = candidate.slice(0, -1).trim();
    const isTrigger = /\bCREATE\s+TRIGGER\b/i.test(beforeSemicolon);
    const endsTrigger = /\bEND\s*$/i.test(beforeSemicolon);
    if (!isTrigger || endsTrigger) {
      const withoutComments = candidate
        .replace(/--[^\n]*/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .trim();
      if (withoutComments) statements.push(candidate);
      start = index + 1;
    }
  }
  const tail = sql.slice(start)
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (tail) statements.push(sql.slice(start));
  return statements;
}

async function applyMigrations(d1) {
  const directory = path.join(projectRoot, 'migrations');
  const files = readdirSync(directory).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = readFileSync(path.join(directory, file), 'utf8');
    for (const statement of splitSqlStatements(sql)) {
      await d1.prepare(statement).run();
    }
  }
}

async function buildBrowserApp(outDir) {
  // Production mode is intentional: import.meta.env.DEV is false, so the
  // development synthetic identity selector cannot appear in this journey.
  await build({
    configFile: false,
    root: projectRoot,
    base: '/',
    publicDir: false,
    logLevel: 'error',
    plugins: [svelte()],
    define: {
      'import.meta.env.VITE_TURNSTILE_SITE_KEY': JSON.stringify('e2e-site-key')
    },
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: { input: path.join(projectRoot, 'sandbox/index.html') }
    }
  });
}

function dateAfter(date, days) {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86400000)
    .toISOString().slice(0, 10);
}

function testCalendar(now) {
  const today = now.slice(0, 10);
  const start = dateAfter(today, -30);
  const end = dateAfter(today, 220);
  const startYear = Number(start.slice(0, 4));
  const academicYear = `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  const days = [];
  for (let date = start; date <= end; date = dateAfter(date, 1)) {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const session = weekday >= 1 && weekday <= 5;
    days.push({
      date,
      isSession: session,
      isExam: false,
      label: session ? 'E2E school session' : 'E2E non-session day'
    });
  }
  return {
    input: {
      source: 'isolated-browser-test-calendar',
      academicYear,
      timeZone: 'America/New_York',
      sourceUrl: 'https://example.test/mhs-orbs-e2e-calendar',
      retrievedOn: today,
      allowHistorical: true,
      days
    },
    start,
    end,
    academicYear
  };
}

async function seedEconomy(db, now) {
  await initializeEconomy({
    db,
    seasonId: E2E_SEASON_ID,
    name: 'MHS ORBS isolated browser economy',
    openingSupply: 100000,
    accessCode: E2E_SCHOOL_CODE,
    baselineDemandEnabled: true,
    nowUtc: now
  });
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [E2E_SEASON_ID]);
  const leaderId = 'e2e-calendar-leader';
  await db.batch([
    {
      sql: `INSERT INTO members
              (id, alias, username, email, password_hash, email_verified_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [leaderId, 'E2E Calendar Leader', 'e2e-calendar-leader', 'e2e-leader@example.test', 'not-a-login', now, now]
    },
    {
      sql: `INSERT INTO memberships (id, member_id, season_id, school_id, role, status)
            VALUES (?, ?, ?, ?, 'steward', 'active')`,
      params: [`membership:${leaderId}`, leaderId, E2E_SEASON_ID, season.school_id]
    }
  ]);
  const calendar = testCalendar(now);
  const imported = await importSchoolCalendar({
    db,
    actor: { id: leaderId },
    seasonId: E2E_SEASON_ID,
    input: calendar.input,
    idempotencyKey: 'isolated-browser-calendar-v1',
    occurredAt: now
  });
  return { season, calendar, imported };
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

async function startBrowserServer(distDir) {
  let mf = null;
  let baseUrl = '';
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, baseUrl || 'http://127.0.0.1');
      if (url.pathname === '/') {
        response.writeHead(302, { location: '/sandbox/' });
        response.end();
        return;
      }
      if (url.pathname.startsWith('/api/') || url.pathname === '/__e2e/outbox') {
        if (!mf) {
          response.writeHead(503, { 'content-type': 'text/plain' });
          response.end('Worker is starting');
          return;
        }
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        const headers = { ...request.headers, host: new URL(baseUrl).host };
        if (body.length === 0) delete headers['content-length'];
        else headers['content-length'] = String(body.length);
        const workerResponse = await mf.dispatchFetch(new URL(request.url, baseUrl).toString(), {
          method: request.method,
          headers,
          body: ['GET', 'HEAD'].includes(request.method) ? undefined : body
        });
        const responseHeaders = {};
        workerResponse.headers.forEach((value, key) => {
          if (key.toLowerCase() !== 'set-cookie') responseHeaders[key] = value;
        });
        const cookies = typeof workerResponse.headers.getSetCookie === 'function'
          ? workerResponse.headers.getSetCookie()
          : (workerResponse.headers.get('set-cookie') ? [workerResponse.headers.get('set-cookie')] : []);
        if (cookies.length > 0) responseHeaders['set-cookie'] = cookies;
        response.writeHead(workerResponse.status, responseHeaders);
        response.end(Buffer.from(await workerResponse.arrayBuffer()));
        return;
      }

      let relative;
      if (url.pathname.startsWith('/sandbox/')) {
        const rest = url.pathname.slice('/sandbox/'.length);
        // Verification and recovery links are real deep links. Serve the SPA
        // entry for extensionless sandbox routes, just as the deployed asset
        // router does.
        relative = !rest || !path.extname(rest) ? 'sandbox/index.html' : path.join('sandbox', rest);
      } else {
        relative = url.pathname.slice(1);
      }
      const root = path.resolve(distDir);
      const file = path.resolve(root, relative);
      if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
        response.writeHead(403);
        response.end('Forbidden');
        return;
      }
      if (!existsSync(file) || !readdirSync(path.dirname(file)).includes(path.basename(file))) {
        response.writeHead(404);
        response.end('Not found');
        return;
      }
      response.writeHead(200, { 'content-type': mimeTypes[path.extname(file)] ?? 'application/octet-stream' });
      response.end(readFileSync(file));
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end(String(error?.stack ?? error));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    setMiniflare(value) { mf = value; },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

async function createWorker(baseUrl, outboxToken) {
  return new Miniflare({
    workers: [
      {
        config: {
          name: 'mhs-orbs-browser-e2e',
          compatibilityDate: '2026-01-01',
          manifest: {
            mainModule: 'e2e-worker.js',
            modulesRoot: sourceRoot,
            modules: loadWorkerModules()
          },
          env: {
            DB: { type: 'd1', name: 'DB' },
            SANDBOX_RUNTIME: { type: 'json', value: 'development' },
            ENVIRONMENT: { type: 'json', value: 'test' },
            SANDBOX_ALLOW_SYNTHETIC: { type: 'json', value: 'false' },
            SANDBOX_SEASON_ID: { type: 'json', value: E2E_SEASON_ID },
            EMAIL_PROVIDER: { type: 'json', value: 'test' },
            EMAIL_OUTBOX: { type: 'json', value: [] },
            APP_BASE_URL: { type: 'json', value: baseUrl },
            PASSWORD_ITERATIONS: { type: 'json', value: '10000' },
            TURNSTILE_REQUIRED: { type: 'json', value: 'true' },
            TURNSTILE_SECRET_KEY: { type: 'json', value: 'e2e-turnstile-secret' },
            E2E_TOKEN: { type: 'json', value: outboxToken }
          }
        },
        dev: {
          outboundService: {
            type: 'fetcher',
            handler: async (request) => {
              const url = new URL(request.url);
              if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/siteverify') {
                const form = await request.formData();
                const success = form.get('response') === E2E_TURNSTILE_TOKEN;
                return Response.json({ success, 'error-codes': success ? [] : ['invalid-response'] });
              }
              return new Response(`Unexpected outbound request: ${url}`, { status: 502 });
            }
          }
        }
      }
    ]
  });
}

export async function createSandboxBrowserHarness(t) {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'mhs-orbs-browser-'));
  t.after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));
  const distDir = path.join(temporaryDirectory, 'dist');
  await buildBrowserApp(distDir);
  const appServer = await startBrowserServer(distDir);
  t.after(() => appServer.close());
  const outboxToken = randomUUID();
  const mf = await createWorker(appServer.baseUrl, outboxToken);
  appServer.setMiniflare(mf);
  t.after(() => mf.dispose());
  await mf.ready;
  const d1 = await mf.getD1Database('DB');
  await applyMigrations(d1);
  const db = createD1Db(d1);
  const contextResponse = await mf.dispatchFetch(`${appServer.baseUrl}/__e2e/context`, {
    headers: { 'x-e2e-token': outboxToken }
  });
  if (!contextResponse.ok) throw new Error(`Test Worker context returned ${contextResponse.status}`);
  const workerContext = await contextResponse.json();
  const now = workerContext.now ?? new Date().toISOString();
  const seeded = await seedEconomy(db, now);
  console.log(`E2E calendar ${seeded.calendar.start} through ${seeded.calendar.end}; Worker now ${now}`);
  return {
    baseUrl: appServer.baseUrl,
    outboxToken,
    mf,
    db,
    d1,
    ...seeded
  };
}

export async function readOutbox(baseUrl, token) {
  const response = await fetch(`${baseUrl}/__e2e/outbox`, {
    headers: { 'x-e2e-token': token }
  });
  if (!response.ok) throw new Error(`Test outbox returned ${response.status}`);
  return (await response.json()).messages;
}
