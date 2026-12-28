import assert from 'node:assert/strict';
import test from 'node:test';

import worker from '../src/sandbox/worker.js';
import { createD1Db } from '../src/sandbox/server/d1.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const ADA = 'test-member-ada';

function seedDb(db) {
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, opening_supply, created_at)
      VALUES ('season-1', 'Worker Season', 'active', 1000, '2026-12-19T00:00:00.000Z');
    INSERT INTO members (id, alias, created_at)
      VALUES ('${ADA}', 'Ada (worker test)', '2026-12-19T00:00:00.000Z');
    INSERT INTO memberships (id, member_id, season_id, role)
      VALUES ('mship-ada', '${ADA}', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category)
      VALUES ('acc-ada-cash', 'season-1', 'member', '${ADA}', 'member-cash', 'Member Cash', 'asset');
  `);
}

// A raw D1-shaped binding backed by the local SQLite port. It deliberately
// exposes prepare/batch (like D1), not get/all, so the Worker must adapt it.
function rawD1Binding(db, calls) {
  return {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            sql,
            params,
            async first() {
              calls.push({ method: 'first', sql });
              return db.get(sql, params) ?? null;
            },
            async all() {
              calls.push({ method: 'all', sql });
              return { results: db.all(sql, params) };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ method: 'batch', count: statements.length });
      await db.batch(statements.map(({ sql, params }) => ({ sql, params })));
    }
  };
}

function request(path = `/api/sandbox/finances?owner=${ADA}`) {
  return new Request(`https://sandbox.local${path}`, {
    headers: { 'x-sandbox-test-user': ADA }
  });
}

test('Worker fetch adapts a raw D1 binding before every API service runs', async (t) => {
  const db = createNodeSqliteDb({ migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql'] });
  t.after(() => db.sqlite.close());
  seedDb(db);
  const calls = [];
  const env = {
    SANDBOX_RUNTIME: 'test',
    SANDBOX_SEASON_ID: 'season-1',
    DB: rawD1Binding(db, calls)
  };

  const response = await worker.fetch(request(), env, {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ownerId, ADA);
  assert.ok(calls.some((call) => call.method === 'all'), 'the API query must go through D1 prepare().all()');
  assert.ok(!calls.some((call) => call.method === 'batch'), 'this read-only request must not write');
});

test('Worker fetch preserves an already adapted db port and createD1Db is idempotent', async (t) => {
  const db = createNodeSqliteDb({ migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql'] });
  t.after(() => db.sqlite.close());
  seedDb(db);
  assert.equal(createD1Db(db), db, 'an existing db port must not be wrapped again');

  const response = await worker.fetch(request(), {
    SANDBOX_RUNTIME: 'test',
    SANDBOX_SEASON_ID: 'season-1',
    DB: db
  }, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ownerId, ADA);
});

test('Worker fetch fails closed when the D1 binding is missing', async () => {
  const response = await worker.fetch(request(), { SANDBOX_RUNTIME: 'test' }, {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'database_unavailable' });
});

test('Worker scheduled path continues to adapt the D1 binding', async (t) => {
  const db = createNodeSqliteDb({ migrations: ['0001_sandbox_core.sql'] });
  t.after(() => db.sqlite.close());
  const calls = [];
  await worker.scheduled({}, { DB: rawD1Binding(db, calls) }, {});
  assert.ok(calls.some((call) => call.method === 'first'), 'scheduled tick must query through the D1 adapter');
});

function assertWorkerSecurityHeaders(response) {
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
}

test('Worker applies security headers to health, error, API, and 404 responses without altering content', async (t) => {
  const db = createNodeSqliteDb({ migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0005_sandbox_identity.sql'] });
  t.after(() => db.sqlite.close());
  seedDb(db);
  const env = { DB: rawD1Binding(db, []), SANDBOX_SEASON_ID: 'season-1', SANDBOX_RUNTIME: 'test' };

  const healthOk = await worker.fetch(new Request('https://sandbox.local/api/sandbox/health'), env, {});
  assert.equal(healthOk.status, 200);
  assert.equal(healthOk.headers.get('cache-control'), 'no-store');
  assert.equal(healthOk.headers.get('content-type'), 'application/json');
  assertWorkerSecurityHeaders(healthOk);
  assert.equal((await healthOk.json()).status, 'ok');

  const healthNoDb = await worker.fetch(new Request('https://sandbox.local/api/sandbox/health'), {}, {});
  assert.equal(healthNoDb.status, 503);
  assert.equal(healthNoDb.headers.get('cache-control'), 'no-store');
  assertWorkerSecurityHeaders(healthNoDb);

  const apiNoDb = await worker.fetch(request(), {}, {});
  assert.equal(apiNoDb.status, 503);
  assert.equal(apiNoDb.headers.get('cache-control'), 'no-store');
  assertWorkerSecurityHeaders(apiNoDb);

  const apiOk = await worker.fetch(request(), env, {});
  assert.equal(apiOk.status, 200);
  assert.match(apiOk.headers.get('content-type') ?? '', /application\/json/);
  assertWorkerSecurityHeaders(apiOk);

  const notFound = await worker.fetch(new Request('https://sandbox.local/not-a-route'), env, {});
  assert.equal(notFound.status, 404);
  assertWorkerSecurityHeaders(notFound);
  assert.equal(await notFound.text(), 'Not found');
});
