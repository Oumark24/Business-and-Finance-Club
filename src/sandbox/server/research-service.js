// Research service: case notes with immutable data snapshots.
// A note stores the exact data it cites at save time, so later ledger
// postings never alter its historical meaning. References are limited to
// the author's club scope (active membership in the season); note bodies
// are plain text and are rendered escaped by Svelte.

import { buildStatements } from '../domain/statements.js';
import { validateCaseNote, validateComment } from '../domain/research.js';
import { noteSnapshotToOrbs, stewardDetailToOrbs } from '../domain/evidence-money.js';
import { getEconomyPulse } from './pulse.js';
import { getMoneyScale } from './money-scale.js';
import { loadPrivacyContext, opaqueReferenceHandle, pseudonymizeLedgerLines, sanitizeClubValue } from './privacy.js';

function nowIso() {
  return new Date().toISOString();
}

function parseDetail(value) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return { invalidJson: true };
  }
}

async function requireMember(db, seasonId, memberId) {
  const membership = await db.get(
    "SELECT * FROM memberships WHERE member_id = ? AND season_id = ? AND status = 'active'",
    [memberId, seasonId]
  );
  if (!membership) throw new Error('forbidden: author is not an active club member');
}

async function captureReference(db, { seasonId, authorId, reference, period, occurredAt, env, privacyContext, moneyScale }) {
  const base = { type: reference.type, id: reference.id, capturedAt: occurredAt };
  if (reference.type === 'venture') {
    const venture = await db.get('SELECT * FROM ventures WHERE id = ? AND season_id = ?', [
      reference.id,
      seasonId
    ]);
    if (!venture) throw new Error(`Unknown venture reference: ${reference.id}`);
    const owners = await db.all(
      `SELECT vo.member_id, vo.share, m.alias
         FROM venture_owners vo
         LEFT JOIN members m ON m.id = vo.member_id
        WHERE vo.venture_id = ? ORDER BY vo.member_id`,
      [reference.id]
    );
    return {
      ...base,
      snapshot: noteSnapshotToOrbs({
        venture: {
          id: venture.id,
          name: venture.name,
          sector: venture.sector,
          borough: venture.borough,
          offer: venture.offer,
          price: venture.price,
          unitCost: venture.unit_cost,
          status: venture.status
        },
        owners: owners.map((owner) => ({
          memberId: null,
          alias: owner.alias ?? 'member',
          share: owner.share
        }))
      }, 'venture', moneyScale)
    };
  }
  if (reference.type === 'transaction') {
    const entry = await db.get('SELECT * FROM journal_entries WHERE id = ? AND season_id = ?', [
      reference.id,
      seasonId
    ]);
    if (!entry) throw new Error(`Unknown transaction reference: ${reference.id}`);
    const lines = await db.all(
      `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt,
              jl.account_id AS accountId, jl.description, jl.debit, jl.credit,
              a.owner_type AS ownerType, a.owner_id AS ownerId, m.alias AS ownerAlias
         FROM journal_entries je
         JOIN journal_lines jl ON jl.entry_id = je.id
         JOIN accounts a ON a.id = jl.account_id
         LEFT JOIN members m ON m.id = a.owner_id AND a.owner_type = 'member'
        WHERE je.id = ? AND je.season_id = ? ORDER BY jl.id`,
      [reference.id, seasonId]
    );
    const authorParticipated = lines.some(
      (line) => line.ownerType === 'member' && line.ownerId === authorId
    );
    if (!authorParticipated) {
      // Do not reveal whether another member's entry exists. Unknown and
      // out-of-scope references intentionally have the same public response.
      throw new Error('Unknown transaction reference');
    }
    return {
      ...base,
      snapshot: noteSnapshotToOrbs({
        entry: sanitizeClubValue(entry, privacyContext),
        // Club-wide snapshots never retain raw member or member-account IDs,
        // including the author's own rows.
        lines: pseudonymizeLedgerLines(lines, null, privacyContext)
      }, 'transaction', moneyScale)
    };
  }
  if (reference.type === 'statement') {
    // Capture the author's statement projection at save time. We need ALL
    // lines of each entry that touches the author's accounts (not just the
    // author's own lines) so cash-flow classification can see counterparties.
    const accounts = await db.all(
      "SELECT id FROM accounts WHERE season_id = ? AND owner_type = 'member' AND owner_id = ?",
      [seasonId, authorId]
    );
    const ownerAccountIds = accounts.map((account) => account.id);
    const lines = await db.all(
      `SELECT je.id AS entryId, je.memo, jl.account_id AS accountId, jl.description, jl.debit, jl.credit,
              je.occurred_at AS occurredAt, a.category, a.statement_group AS statementGroup
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id
        WHERE je.season_id = ?
          AND je.id IN (
            SELECT DISTINCT jl2.entry_id
              FROM journal_lines jl2
              JOIN accounts a2 ON a2.id = jl2.account_id
             WHERE a2.season_id = ? AND a2.owner_type = 'member' AND a2.owner_id = ?
          )
        ORDER BY je.occurred_at, je.id, jl.id`,
      [seasonId, seasonId, authorId]
    );
    let statements = null;
    let statementError = null;
    try {
      statements = buildStatements({ journalLines: lines, ownerAccountIds, period });
    } catch (error) {
      if (error?.code !== 'ambiguous_cash_flow_entry') throw error;
      statementError = { code: error.code, entryId: error.entryId ?? null };
    }
    return { ...base, snapshot: noteSnapshotToOrbs({ period, statements, statementError }, 'statement', moneyScale) };
  }
  // indicator: capture the aggregate Economy Pulse at save time, scoped to
  // the note's period when one is set.
  const pulse = await getEconomyPulse(env, {
    from: period?.from ?? null,
    to: period?.to ?? null,
    seasonId
  });
  return { ...base, snapshot: noteSnapshotToOrbs({ pulse }, 'indicator', moneyScale) };
}

export async function saveCaseNote({
  db,
  env,
  authorId,
  template,
  period = null,
  references,
  body,
  seasonId,
  occurredAt = nowIso()
}) {
  const model = validateCaseNote({ template, period, references, body });
  await requireMember(db, seasonId, authorId);
  const privacyContext = await loadPrivacyContext(db, seasonId);
  const moneyScale = await getMoneyScale(db, seasonId);

  const noteId = crypto.randomUUID();
  const captured = [];
  for (const reference of model.references) {
    captured.push(
      await captureReference(db, { seasonId, authorId, reference, period: model.period, occurredAt, env, privacyContext, moneyScale })
    );
  }

  await db.batch([
    {
      sql: `INSERT INTO case_notes (id, season_id, author_id, template, period_from, period_to, body, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        noteId,
        seasonId,
        authorId,
        model.template,
        model.period?.from ?? null,
        model.period?.to ?? null,
        model.body,
        occurredAt
      ]
    },
    ...captured.map((reference, index) => ({
      sql: `INSERT INTO note_references (id, note_id, reference_type, reference_id, snapshot_json)
            VALUES (?, ?, ?, ?, ?)`,
      params: [
        `${noteId}:ref:${index + 1}`,
        noteId,
        reference.type,
        reference.id,
        JSON.stringify(reference.snapshot)
      ]
    }))
  ]);

  return { noteId, template: model.template, references: captured.length };
}

export async function listCaseNotes(db, seasonId) {
  const notes = await db.all(
    `SELECT n.id, n.author_id AS authorId, m.alias AS authorAlias, n.template, n.period_from AS periodFrom, n.period_to AS periodTo, n.body, n.created_at AS createdAt
       FROM case_notes n LEFT JOIN members m ON m.id = n.author_id
      WHERE n.season_id = ? ORDER BY n.created_at DESC, n.id`,
    [seasonId]
  );
  const privacyContext = await loadPrivacyContext(db, seasonId);
  for (const note of notes) {
    note.references = await db.all(
      'SELECT id AS referenceKey, reference_type AS type, reference_id, snapshot_json AS snapshot FROM note_references WHERE note_id = ? ORDER BY id',
      [note.id]
    );
    for (const reference of note.references) {
      reference.snapshot = JSON.parse(reference.snapshot);
      reference.key = reference.referenceKey;
      delete reference.referenceKey;
      // Replace the raw reference_id with an opaque handle. The immutable
      // database row keeps the raw ID; only the read projection is redacted.
      reference.id = opaqueReferenceHandle(reference.reference_id, privacyContext);
      delete reference.reference_id;
    }
    note.comments = await db.all(
      `SELECT c.id, c.author_id AS authorId, m.alias AS authorAlias, c.body, c.created_at AS createdAt
         FROM comments c LEFT JOIN members m ON m.id = c.author_id WHERE c.note_id = ? ORDER BY c.created_at`,
      [note.id]
    );
  }
  return sanitizeClubValue(notes, privacyContext);
}

export async function addComment({ db, noteId, authorId, body, seasonId, occurredAt = nowIso() }) {
  const text = validateComment(body);
  await requireMember(db, seasonId, authorId);
  const note = await db.get('SELECT id FROM case_notes WHERE id = ? AND season_id = ?', [noteId, seasonId]);
  if (!note) throw new Error('Unknown note');
  const commentId = crypto.randomUUID();
  await db.batch([
    {
      sql: 'INSERT INTO comments (id, note_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [commentId, noteId, authorId, text, occurredAt]
    }
  ]);
  return { commentId };
}

export async function recordStewardAction({ db, seasonId, actorId, action, detail = {}, occurredAt = nowIso() }) {
  const moneyScale = await getMoneyScale(db, seasonId);
  const presentedDetail = stewardDetailToOrbs(detail, moneyScale);
  await db.batch([
    {
      sql: 'INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [crypto.randomUUID(), seasonId, actorId, action, JSON.stringify(presentedDetail), occurredAt]
    }
  ]);
}

export async function listStewardActions(db, seasonId) {
  const rows = await db.all(
    `SELECT s.id, s.actor_id AS actorId, m.alias AS actorAlias, s.action, s.detail_json AS detail, s.created_at AS createdAt
       FROM steward_actions s LEFT JOIN members m ON m.id = s.actor_id WHERE s.season_id = ? ORDER BY s.created_at`,
    [seasonId]
  );
  for (const row of rows) row.detail = parseDetail(row.detail);
  const privacyContext = await loadPrivacyContext(db, seasonId);
  return sanitizeClubValue(rows, privacyContext);
}
