// Bootstrap only the dedicated NYC Economy Sandbox development database.
// Financial postings are made by the existing initialization service; this
// script never updates balances or rewrites journal history.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { createD1Db } from '../src/sandbox/server/d1.js';

const ACCOUNT_ID = 'f25150f3dcbb3d8d5507672e8f0694e1';
const DATABASE_ID = 'db10f037-4ee4-4c5d-ab01-18fea657e3a5';
const DATABASE_NAME = 'nyc-economy-sandbox-dev';
const WORKER_NAME = 'nyc-economy-sandbox-dev';
const SEASON_ID = 'season-dev-1';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = path.join(projectRoot, 'src');
const sandboxRoot = path.join(sourceRoot, 'sandbox');
const local = process.argv.includes('--local');
if (process.argv.some((argument) => argument.startsWith('--') && argument !== '--local')) {
  throw new Error('Usage: node scripts/sandbox-dev-bootstrap.mjs [--local]');
}
if (process.env.CLOUDFLARE_ACCOUNT_ID !== ACCOUNT_ID) {
  throw new Error(`Set CLOUDFLARE_ACCOUNT_ID to the dedicated development account ${ACCOUNT_ID}`);
}

function remoteDb() {
  function invoke(args) {
    const output = execFileSync('cf', ['d1', 'query', DATABASE_ID, '-q', ...args], {
      cwd: projectRoot,
      env: process.env,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    const result = JSON.parse(output);
    if (!Array.isArray(result) || result.some((item) => !item.success)) {
      throw new Error('The dedicated remote development D1 query failed');
    }
    return result;
  }
  return {
    async get(sql, params = []) {
      return invoke(['--body', JSON.stringify({ sql, params })])[0].results[0] ?? null;
    },
    async all(sql, params = []) {
      return invoke(['--body', JSON.stringify({ sql, params })])[0].results ?? [];
    },
    async batch(statements) {
      const normalized = statements.map(({ sql, params = [] }) => ({ sql, params }));
      const result = invoke(['--batch', JSON.stringify(normalized)]);
      if (result.length !== normalized.length) throw new Error('Unexpected remote D1 batch response');
    }
  };
}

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
  return modules;
}

async function localDb() {
  const mf = new Miniflare({
    workers: [{
      config: {
        name: WORKER_NAME,
        compatibilityDate: '2026-12-16',
        manifest: {
          mainModule: 'sandbox/worker.js',
          modulesRoot: sourceRoot,
          modules: loadWorkerModules()
        },
        env: {
          DB: { type: 'd1', id: DATABASE_ID, name: DATABASE_NAME }
        }
      }
    }],
    // This is the exact persistence root used by @cloudflare/vite-plugin.
    resourcePersistencePath: path.join(projectRoot, '.cloudflare/state/v3')
  });
  try {
    return { db: createD1Db(await mf.getD1Database('DB')), dispose: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

const context = local ? await localDb() : { db: remoteDb(), dispose: async () => {} };
try {
  const { db } = context;
  if (!await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seasons'")) {
    throw new Error(`Apply the sandbox migrations before bootstrap (${local ? 'local' : 'remote'} development D1)`);
  }

  const initialized = await initializeEconomy({
    db,
    seasonId: SEASON_ID,
    name: 'NYC Economy Sandbox — Development',
    openingSupply: 10000,
    accessCode: process.env.SANDBOX_SCHOOL_CODE ?? null,
    nowUtc: new Date().toISOString()
  });

  const syntheticMembers = [
    { id: 'test-member-ada', alias: 'Ada Dev', role: 'member' },
    { id: 'test-member-grace', alias: 'Grace Dev', role: 'member' },
    { id: 'test-steward-line', alias: 'Line Dev', role: 'steward' }
  ];
  const now = new Date().toISOString();
  for (const member of syntheticMembers) {
    await db.batch([
      {
        sql: `INSERT INTO members (id, alias, created_at) VALUES (?, ?, ?)
              ON CONFLICT(id) DO NOTHING`,
        params: [member.id, member.alias, now]
      },
      {
        sql: `INSERT INTO memberships (id, member_id, season_id, role, status)
              VALUES (?, ?, ?, ?, 'active')
              ON CONFLICT(member_id, season_id) DO NOTHING`,
        params: [`membership-dev-${member.id}`, member.id, SEASON_ID, member.role]
      }
    ]);
  }

  console.log(JSON.stringify({
    mode: local ? 'local' : 'remote',
    databaseId: DATABASE_ID,
    seasonId: SEASON_ID,
    initialization: initialized,
    syntheticMembers: syntheticMembers.map(({ id, role }) => ({ id, role })),
    note: 'Existing rows and financial history were preserved; no balances were written directly.'
  }, null, 2));
} finally {
  await context.dispose();
}
