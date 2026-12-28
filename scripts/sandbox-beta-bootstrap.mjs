// Bootstrap only the public-beta D1 database (mhs-orbs-beta): initialize the
// single beta economy through the existing initialization service and create
// the owner's admin account. No balances are written directly; the opening
// supply is posted by initializeEconomy. Credentials are written to a local
// 0600 file and never printed.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeEconomy } from '../src/sandbox/server/initialization.js';
import { hashPassword } from '../src/sandbox/server/passwords.js';

const ACCOUNT_ID = 'f25150f3dcbb3d8d5507672e8f0694e1';
const DATABASE_ID = '96e13d1b-c405-49cf-9a17-dbf54571a2ca';
const DATABASE_NAME = 'mhs-orbs-beta';
const SEASON_ID = 'season-beta-1';
const SCHOOL_CODE = process.env.SANDBOX_BETA_SCHOOL_CODE ?? '2468135';
const ADMIN_USERNAME = 'oumar';
const ADMIN_EMAIL = 'thecodeglobe2@gmail.com';
const ADMIN_ALIAS = 'Oumar';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (process.env.CLOUDFLARE_ACCOUNT_ID !== ACCOUNT_ID) {
  throw new Error(`Set CLOUDFLARE_ACCOUNT_ID to the beta account ${ACCOUNT_ID}`);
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
      throw new Error('The beta remote D1 query failed');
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
      if (result.length !== normalized.length) throw new Error('Unexpected beta remote D1 batch response');
    }
  };
}

const db = remoteDb();
if (!await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seasons'")) {
  throw new Error('Apply the sandbox migrations before bootstrap (remote beta D1)');
}

const initialized = await initializeEconomy({
  db,
  seasonId: SEASON_ID,
  name: 'MHS ORBS Beta',
  openingSupply: 10000,
  accessCode: SCHOOL_CODE,
  nowUtc: new Date().toISOString()
});

const now = new Date().toISOString();
let adminPassword = null;
let existingAdmin = await db.get('SELECT id, username, email, email_verified_at FROM members WHERE lower(email) = ?', [ADMIN_EMAIL]);
if (!existingAdmin) {
  adminPassword = `Orbs-${randomBytes(12).toString('base64url')}-9`;
  const passwordHash = await hashPassword(adminPassword);
  const memberId = 'member:beta-admin-oumar';
  await db.batch([
    {
      sql: `INSERT INTO members (id, alias, created_at, username, email, password_hash, email_verified_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO NOTHING`,
      params: [memberId, ADMIN_ALIAS, now, ADMIN_USERNAME, ADMIN_EMAIL, passwordHash, now]
    }
  ]);
  existingAdmin = await db.get('SELECT id, username, email, email_verified_at FROM members WHERE lower(email) = ?', [ADMIN_EMAIL]);
}
const season = await db.get('SELECT id, school_id FROM seasons WHERE id = ?', [SEASON_ID]);
const existingMembership = await db.get('SELECT id, role FROM memberships WHERE member_id = ? AND season_id = ?', [existingAdmin.id, SEASON_ID]);
if (!existingMembership) {
  await db.batch([
    {
      sql: `INSERT INTO memberships (id, member_id, season_id, school_id, role, status)
            VALUES (?, ?, ?, ?, 'admin', 'active')
            ON CONFLICT(member_id, season_id) DO NOTHING`,
      params: [`membership:${existingAdmin.id}:${SEASON_ID}`, existingAdmin.id, SEASON_ID, season?.school_id ?? `school:${SEASON_ID}`]
    }
  ]);
}
if (adminPassword) {
  const credentialsPath = path.join(projectRoot, '..', 'beta-admin-credentials.txt');
  writeFileSync(credentialsPath, [
    'MHS ORBS public beta — owner admin account',
    'URL: https://mhs-orbs-beta.thecodeglobe2.workers.dev/sandbox/',
    `Username: ${ADMIN_USERNAME}`,
    `Email: ${ADMIN_EMAIL}`,
    `Password: ${adminPassword}`,
    `School access code: ${SCHOOL_CODE}`,
    ''
  ].join('\n'), { mode: 0o600 });
}

const summary = {
  seasonId: SEASON_ID,
  schoolId: season?.school_id ?? null,
  initialization: initialized,
  admin: { id: existingAdmin.id, username: existingAdmin.username, verified: Boolean(existingAdmin.email_verified_at), membership: existingMembership?.role ?? 'admin' },
  schoolCodeConfigured: Boolean(SCHOOL_CODE)
};
console.log(JSON.stringify(summary, null, 2));
