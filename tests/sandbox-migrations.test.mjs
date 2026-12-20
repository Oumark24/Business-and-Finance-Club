import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

import { createNodeSqliteDb } from './sandbox-test-db.mjs';

test('all sandbox migrations apply in order on a fresh SQLite database', (t) => {
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const db = createNodeSqliteDb({ migrations });
  t.after(() => db.sqlite.close());
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
  for (const table of ['journal_entries', 'journal_lines', 'ventures', 'onboarding_progress', 'steward_actions', 'admin_audit_events']) {
    assert.ok(tables.has(table), `missing table ${table}`);
  }
  const triggers = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'trigger'").map((row) => row.name));
  assert.ok(triggers.has('journal_entries_immutable_update'));
  assert.ok(triggers.has('onboarding_progress_review_immutable_update'));
  assert.ok(triggers.has('steward_actions_immutable_update'));
});
