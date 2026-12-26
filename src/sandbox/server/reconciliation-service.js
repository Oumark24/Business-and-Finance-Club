// Balance-cache reconciliation and authorized repair service.
//
// Reconciliation compares the derived balance_cache with an independent
// aggregation of immutable journal_lines. Results are timestamped and
// append-only; mismatches are never silently overwritten. Repairs are
// explicit, authorized, atomic, and audited.
//
// Privacy: reconciliation results and repair audit are exposed only through
// authorized operator/service surfaces (steward/admin), never ordinary
// member API responses. No public route exposes this data.

import { reconcileBalanceCache, rebuildBalanceCache } from './ledger-service.js';
import { reconciliationMismatchesToOrbs } from '../domain/evidence-money.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { loadPrivacyContext, sanitizeClubValue } from './privacy.js';

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

function nowIso() {
  return new Date().toISOString();
}

function boundedMismatchPayload(mismatches, moneyScale = 1) {
  const presented = reconciliationMismatchesToOrbs(mismatches, moneyScale);
  const capped = [...presented];
  while (capped.length > 0 && JSON.stringify(capped).length > 16000) capped.pop();
  return {
    json: JSON.stringify(capped),
    truncated: capped.length !== mismatches.length
  };
}

// Run reconciliation for a single season and record the timestamped result.
// Returns the result object; the record is persisted when the 0012 schema is
// present (feature-detected so older migration subsets keep working).
export async function runSeasonReconciliation(db, seasonId, { nowUtc = nowIso() } = {}) {
  const result = await reconcileBalanceCache(db, { seasonId });
  const moneyScale = await getMoneyScale(db, seasonId);
  const presentedMismatches = reconciliationMismatchesToOrbs(result.mismatches, moneyScale);
  const status = result.reconciled ? 'reconciled' : 'mismatch';
  const recordId = `recon:${seasonId}:${nowUtc}:${crypto.randomUUID()}`;
  const mismatchPayload = boundedMismatchPayload(presentedMismatches, 1);

  const schemaAvailable = await hasTable(db, 'balance_reconciliation_results');
  if (schemaAvailable) {
    await db.batch([
      {
        sql: `INSERT INTO balance_reconciliation_results
                (id, season_id, ran_at, status, mismatch_count, mismatches_json, error_message, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          recordId,
          seasonId,
          nowUtc,
          status,
          result.mismatches.length,
          mismatchPayload.json,
          mismatchPayload.truncated ? 'mismatch_details_truncated' : null,
          nowUtc
        ]
      }
    ]);
  }

  return {
    seasonId,
    ranAt: nowUtc,
    recordId: schemaAvailable ? recordId : null,
    reconciled: result.reconciled,
    status,
    mismatchCount: result.mismatches.length,
    mismatches: presentedMismatches
  };
}

// Record a reconciliation error for a season (e.g. when the season itself
// fails to process). Isolates season failures so one bad season does not
// prevent reconciliation of others.
export async function recordReconciliationError(db, seasonId, error, { nowUtc = nowIso() } = {}) {
  const schemaAvailable = await hasTable(db, 'balance_reconciliation_results');
  if (!schemaAvailable) return null;
  const recordId = `recon:${seasonId}:${nowUtc}:error:${crypto.randomUUID()}`;
  await db.batch([
    {
      sql: `INSERT INTO balance_reconciliation_results
              (id, season_id, ran_at, status, mismatch_count, mismatches_json, error_message, created_at)
            VALUES (?, ?, ?, 'error', 0, '[]', ?, ?)`,
      params: [recordId, seasonId, nowUtc, (error?.message ?? 'reconciliation_failed').slice(0, 500), nowUtc]
    }
  ]);
  return { recordId, seasonId, status: 'error', error: error?.message ?? 'reconciliation_failed' };
}

// List the most recent reconciliation results for a season. Only callable
// from authorized operator/service contexts — never exposed on a public
// member route.
export async function listReconciliationResults(db, seasonId, { limit = 20, actor = null } = {}) {
  const membership = actor ? await requireActiveMembership(db, actor, seasonId) : null;
  if (!membership || !['steward', 'teacher', 'admin'].includes(membership.role)) {
    const error = new Error('forbidden: steward authorization required for reconciliation results');
    error.status = 403;
    throw error;
  }
  const schemaAvailable = await hasTable(db, 'balance_reconciliation_results');
  if (!schemaAvailable) return [];
  const rows = await db.all(
    `SELECT id, season_id AS seasonId, ran_at AS ranAt, status, mismatch_count AS mismatchCount,
            mismatches_json AS mismatchesJson, error_message AS errorMessage, created_at AS createdAt
       FROM balance_reconciliation_results
      WHERE season_id = ?
      ORDER BY ran_at DESC
      LIMIT ?`,
    [seasonId, limit]
  );
  const privacyContext = await loadPrivacyContext(db, seasonId);
  return rows.map((row) => {
    const { mismatchesJson, ...safeRow } = row;
    return sanitizeClubValue({
      ...safeRow,
      mismatches: mismatchesJson ? JSON.parse(mismatchesJson) : []
    }, privacyContext);
  });
}

// Explicit, authorized, atomic, repeatable repair of the derived balance
// cache. The actor must hold an active steward/teacher/admin membership in
// the season. The repair:
//   1. Runs a fresh reconciliation to capture current mismatches
//   2. Rebuilds the balance cache from journal lines
//   3. Verifies post-rebuild reconciliation is clean
//   4. Records an immutable audit row
// The rebuild and audit commit in one batch; a failed batch leaves the old
// cache untouched. Post-commit verification is also checked and any failure
// remains visible to the operator rather than being concealed.
export async function repairBalanceCache({ db, actor, seasonId, occurredAt = nowIso() }) {
  // Current role/season authorization: the actor must be an active
  // steward, teacher, or admin in this season.
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !['steward', 'teacher', 'admin'].includes(membership.role)) {
    const error = new Error('forbidden: steward authorization required for balance repair');
    error.status = 403;
    throw error;
  }

  // Capture pre-repair reconciliation state.
  const before = await reconcileBalanceCache(db, { seasonId });
  const moneyScale = await getMoneyScale(db, seasonId);
  const beforePayload = boundedMismatchPayload(before.mismatches, moneyScale);

  const schemaAvailable = await hasTable(db, 'balance_repair_audit');
  const reconSchemaAvailable = await hasTable(db, 'balance_reconciliation_results');
  if (!schemaAvailable || !reconSchemaAvailable) {
    const error = new Error('reconciliation and repair audit tables are required');
    error.status = 503;
    throw error;
  }

  const repairId = `repair:${seasonId}:${occurredAt}:${crypto.randomUUID()}`;
  const reconId = reconSchemaAvailable ? `recon:${seasonId}:${occurredAt}:prerepair:${crypto.randomUUID()}` : null;

  const statements = [];

  // Record the pre-repair reconciliation result.
  if (reconSchemaAvailable) {
    statements.push({
      sql: `INSERT INTO balance_reconciliation_results
              (id, season_id, ran_at, status, mismatch_count, mismatches_json, error_message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        reconId,
        seasonId,
        occurredAt,
        before.reconciled ? 'reconciled' : 'mismatch',
        before.mismatches.length,
        beforePayload.json,
        beforePayload.truncated ? 'mismatch_details_truncated' : null,
        occurredAt
      ]
    });
  }

  // Rebuild the balance cache from immutable journal lines.
  const scoped = true;
  statements.push({
    sql: 'DELETE FROM balance_cache WHERE account_id IN (SELECT id FROM accounts WHERE season_id = ?)',
    params: [seasonId]
  });
  statements.push({
    sql: `INSERT INTO balance_cache (account_id, debit_total, credit_total)
          SELECT a.id,
                 COALESCE(SUM(jl.debit), 0),
                 COALESCE(SUM(jl.credit), 0)
            FROM accounts a
            LEFT JOIN journal_lines jl ON jl.account_id = a.id
           WHERE a.season_id = ?
           GROUP BY a.id`,
    params: [seasonId]
  });

  // Mandatory atomic audit record.
  if (schemaAvailable) {
    statements.push({
      sql: `INSERT INTO balance_repair_audit
              (id, season_id, actor_id, action, reconciliation_result_id, details_json, created_at)
            VALUES (?, ?, ?, 'repair', ?, ?, ?)`,
      params: [
        repairId,
        seasonId,
        actor.id,
        reconId,
        JSON.stringify({ mismatchesBefore: before.mismatches.length }),
        occurredAt
      ]
    });
  }

  await db.batch(statements);

  // Post-rebuild verification: the cache must now reconcile exactly.
  const after = await reconcileBalanceCache(db, { seasonId });
  if (!after.reconciled) {
    const error = new Error('post_repair_reconciliation_failed');
    error.code = 'post_repair_reconciliation_failed';
    error.mismatches = after.mismatches;
    throw error;
  }

  return {
    status: 'repaired',
    repairId: schemaAvailable ? repairId : null,
    seasonId,
    mismatchesBefore: before.mismatches.length,
    reconciledAfter: after.reconciled
  };
}
