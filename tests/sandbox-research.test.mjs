import assert from 'node:assert/strict';
import test from 'node:test';

import { postJournalEntry } from '../src/sandbox/server/ledger-service.js';
import { listCaseNotes, saveCaseNote } from '../src/sandbox/server/research-service.js';
import { createNodeSqliteDb } from './sandbox-test-db.mjs';

const T0 = '2026-12-19T00:00:00.000Z';

async function createResearchDb(t) {
  const db = createNodeSqliteDb({
    migrations: ['0001_sandbox_core.sql', '0003_sandbox_ventures.sql', '0004_sandbox_research_stewardship.sql']
  });
  db.sqlite.exec(`
    INSERT INTO seasons (id, name, status, created_at) VALUES
      ('season-1', 'Season One', 'active', '${T0}'),
      ('season-2', 'Season Two', 'active', '${T0}');
    INSERT INTO members (id, alias, created_at) VALUES
      ('ada', 'Ada', '${T0}'), ('grace', 'Grace', '${T0}'), ('mallory', 'Mallory', '${T0}');
    INSERT INTO memberships (id, member_id, season_id, role) VALUES
      ('m-ada', 'ada', 'season-1', 'member'),
      ('m-grace', 'grace', 'season-1', 'member');
    INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group) VALUES
      ('acc-orb', 'season-1', 'city', 'city-treasury', 'orb-control', 'Orb Control', 'equity', 'other'),
      ('acc-ada-cash', 'season-1', 'member', 'ada', 'member-cash', 'Member Cash', 'asset', 'cash'),
      ('acc-ada-equity', 'season-1', 'member', 'ada', 'contributed-capital', 'Contributed Capital', 'equity', 'contribution'),
      ('acc-grace-cash', 'season-1', 'member', 'grace', 'member-cash', 'Member Cash', 'asset', 'cash');
    INSERT INTO ventures (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at) VALUES
      ('v1', 'season-1', 'Bagels', 'food', 'queens', 'Bagels', 50, 20, 0, 'active', '${T0}'),
      ('vX', 'season-2', 'Other Season Venture', 'food', 'bronx', 'X', 10, 5, 0, 'active', '${T0}');
    INSERT INTO venture_owners (venture_id, member_id, share) VALUES ('v1', 'ada', 100);
  `);
  t.after(() => db.sqlite.close());
  await postJournalEntry(db, {
    id: 'e1',
    seasonId: 'season-1',
    idempotencyKey: 'fund-ada',
    memo: 'Fund Ada',
    occurredAt: T0,
    lines: [
      { accountId: 'acc-ada-cash', debit: 500, credit: 0 },
      { accountId: 'acc-ada-equity', debit: 0, credit: 500 }
    ]
  });
  return db;
}

function noteInput(overrides = {}) {
  return {
    authorId: 'ada',
    seasonId: 'season-1',
    template: 'company-analysis',
    period: null,
    references: [
      { type: 'venture', id: 'v1' },
      { type: 'transaction', id: 'e1' },
      { type: 'statement', id: 'statement-current' },
      { type: 'indicator', id: 'pulse' }
    ],
    body: 'Is this venture sustainable? Cash flow looks healthy.',
    ...overrides
  };
}

test('case note retains its referenced snapshot after later postings', async (t) => {
  const db = await createResearchDb(t);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1' };
  const saved = await saveCaseNote({ db, env, ...noteInput() });
  assert.ok(saved.noteId);

  const snapshotsBefore = db.all(
    'SELECT id, snapshot_json FROM note_references WHERE note_id = ? ORDER BY id',
    [saved.noteId]
  );
  assert.equal(snapshotsBefore.length, 4);

  // Later postings change the economy; the saved snapshots must not change.
  await postJournalEntry(db, {
    id: 'e2',
    seasonId: 'season-1',
    idempotencyKey: 'fund-grace-later',
    memo: 'Later funding',
    occurredAt: '2026-12-20T00:00:00.000Z',
    lines: [
      { accountId: 'acc-grace-cash', debit: 300, credit: 0 },
      { accountId: 'acc-orb', debit: 0, credit: 300 }
    ]
  });

  const snapshotsAfter = db.all(
    'SELECT id, snapshot_json FROM note_references WHERE note_id = ? ORDER BY id',
    [saved.noteId]
  );
  assert.deepEqual(
    snapshotsAfter.map((row) => row.snapshot_json),
    snapshotsBefore.map((row) => row.snapshot_json),
    'snapshots remain historically accurate after later postings'
  );
  const notes = await listCaseNotes(db, 'season-1');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].body, noteInput().body);
  const ventureSnapshot = notes[0].references.find((reference) => reference.type === 'venture');
  assert.equal(ventureSnapshot.snapshot.venture.name, 'Bagels');
});

test('case-note references are limited to the author and club scope', async (t) => {
  const db = await createResearchDb(t);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1' };

  // A non-member cannot author notes in the club.
  await assert.rejects(() => saveCaseNote({ db, env, ...noteInput({ authorId: 'mallory' }) }), /forbidden/);

  // References must resolve inside the author's season.
  await assert.rejects(
    () => saveCaseNote({ db, env, ...noteInput({ references: [{ type: 'venture', id: 'vX' }] }) }),
    /Unknown venture/
  );
  await assert.rejects(
    () => saveCaseNote({ db, env, ...noteInput({ references: [{ type: 'transaction', id: 'nope' }] }) }),
    /Unknown transaction/
  );
  await assert.rejects(
    () => saveCaseNote({ db, env, ...noteInput({ template: 'not-a-template' }) }),
    /Unknown note template/
  );
  await assert.rejects(
    () => saveCaseNote({ db, env, ...noteInput({ references: [] }) }),
    TypeError
  );

  assert.equal(db.all('SELECT COUNT(*) AS n FROM case_notes')[0].n, 0, 'rejected notes are not saved');
});

test('hostile note text is stored and returned as plain text', async (t) => {
  const db = await createResearchDb(t);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1' };
  const hostile = '<script>alert("xss")</script><img src=x onerror=alert(1)>';

  const saved = await saveCaseNote({ db, env, ...noteInput({ body: hostile }) });
  const stored = db.all('SELECT body FROM case_notes WHERE id = ?', [saved.noteId])[0];
  assert.equal(stored.body, hostile, 'body is stored verbatim as text, never mutated');

  const notes = await listCaseNotes(db, 'season-1');
  assert.equal(notes[0].body, hostile);
  // Svelte renders note bodies with escaped interpolation ({note.body}), so
  // the markup above is displayed as inert text, never executed.
  assert.equal(typeof notes[0].body, 'string');

  const oversized = 'x'.repeat(10001);
  await assert.rejects(() => saveCaseNote({ db, env, ...noteInput({ body: oversized }) }), TypeError);
});

test('saved notes and their snapshots are immutable', async (t) => {
  const db = await createResearchDb(t);
  const env = { DB: db, SANDBOX_SEASON_ID: 'season-1' };
  const saved = await saveCaseNote({ db, env, ...noteInput() });

  assert.throws(() => db.sqlite.exec("UPDATE case_notes SET body = 'edited'"), /immutable/);
  assert.throws(() => db.sqlite.exec('DELETE FROM case_notes'), /immutable/);
  assert.throws(() => db.sqlite.exec("UPDATE note_references SET snapshot_json = '{}'"), /immutable/);
  assert.throws(() => db.sqlite.exec('DELETE FROM note_references'), /immutable/);

  const notes = await listCaseNotes(db, 'season-1');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].references.length, 4);
});
