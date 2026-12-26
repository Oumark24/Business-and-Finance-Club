// Server-backed attention items projected from real economic records.
// Synchronization is idempotent; members can change only their own read_at.

import { requireActiveMembership } from './authorization.js';

function nowIso() {
  return new Date().toISOString();
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function requireNotifications(db) {
  if (!await hasTable(db, 'notifications')) {
    const error = new Error('notifications schema not available; run migration 0027');
    error.status = 503;
    error.code = 'schema_not_available';
    throw error;
  }
}

async function membershipFor(db, actor, seasonId) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) {
    const error = new Error('forbidden: active school membership required');
    error.status = 403;
    error.code = 'forbidden';
    throw error;
  }
  return membership;
}

function text(value, max) {
  const result = typeof value === 'string' && value.trim().length > 0 ? value.trim() : 'Recorded economic event';
  return result.slice(0, max);
}

function timestamp(value) {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`invalid notification timestamp: ${String(value)}`);
  return new Date(parsed).toISOString();
}

function view(row) {
  return {
    notificationId: row.id,
    type: row.notification_type,
    title: row.title,
    body: row.body,
    severity: row.severity,
    relatedEntryId: row.related_entry_id ?? null,
    createdAt: row.created_at,
    readAt: row.read_at ?? null
  };
}

export async function syncMemberNotifications({ db, actor, seasonId }) {
  if (!await hasTable(db, 'notifications')) return { synced: false };
  await membershipFor(db, actor, seasonId);
  const statements = [];
  const add = ({ key, type, title, body, severity = 'info', createdAt, entryId = null }) => {
    statements.push({
      sql: `INSERT INTO notifications
              (id, season_id, member_id, event_key, notification_type, title, body, severity, related_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(event_key) DO NOTHING`,
      params: [`notification:${crypto.randomUUID()}`, seasonId, actor.id, key, type,
        text(title, 160), text(body, 2000), severity, entryId, timestamp(createdAt)]
    });
  };

  const loanEvents = await db.all(
    `SELECT le.*
       FROM loan_events le
       JOIN loans l ON l.id = le.loan_id
      WHERE le.season_id = ?
        AND (l.borrower_id = ? OR (
          l.borrower_type = 'business' AND l.borrower_id IN (
            SELECT venture_id FROM venture_owners WHERE member_id = ?
          )
        ))
        AND le.event_type IN ('payment_overdue', 'adjustment_approved', 'adjustment_rejected', 'refinanced')
      ORDER BY le.created_at, le.id`,
    [seasonId, actor.id, actor.id]
  );
  for (const event of loanEvents) {
    const critical = event.to_status === 'defaulted';
    add({
      key: `loan-event:${event.id}:${actor.id}`,
      type: event.event_type,
      title: critical ? 'Loan default recorded' : event.event_type === 'payment_overdue' ? 'Loan payment needs attention' : 'Loan record updated',
      body: event.note || `Loan event ${event.event_type} was recorded.`,
      severity: critical ? 'critical' : event.event_type === 'payment_overdue' ? 'warning' : 'info',
      createdAt: event.created_at
    });
  }

  if (await hasTable(db, 'venture_distress')) {
    const distress = await db.all(
      `SELECT vd.*
         FROM venture_distress vd
         JOIN venture_owners vo ON vo.venture_id = vd.venture_id
        WHERE vd.season_id = ? AND vo.member_id = ?
        ORDER BY vd.created_at, vd.id`,
      [seasonId, actor.id]
    );
    for (const event of distress) {
      add({
        key: `venture-distress:${event.id}:${actor.id}`,
        type: 'business_shortfall',
        title: 'Business payment shortfall',
        body: event.memo || `Business operation ${event.operation} needs attention.`,
        severity: 'warning',
        createdAt: event.created_at
      });
    }
  }

  if (await hasTable(db, 'member_cash_requests')) {
    const requests = await db.all(
      `SELECT * FROM member_cash_requests
        WHERE season_id = ? AND member_id = ? AND status IN ('approved', 'rejected') AND reviewed_at IS NOT NULL
        ORDER BY reviewed_at, id`,
      [seasonId, actor.id]
    );
    for (const request of requests) {
      const entry = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [`member-cash-request:${request.id}`]);
      add({
        key: `cash-request:${request.id}:${actor.id}`,
        type: `cash_request_${request.status}`,
        title: request.status === 'approved' ? 'Simulated cash request approved' : 'Simulated cash request rejected',
        body: request.memo || `Your ${request.request_type} request was ${request.status}.`,
        severity: request.status === 'approved' ? 'info' : 'warning',
        createdAt: request.reviewed_at,
        entryId: entry?.id ?? null
      });
    }
  }

  if (await hasTable(db, 'resident_assignments')) {
    const assignments = await db.all(
      `SELECT ra.*, r.alias AS resident_alias
         FROM resident_assignments ra
         JOIN residents r ON r.id = ra.resident_id
        WHERE ra.season_id = ? AND ra.member_id = ? AND ra.status = 'completed' AND ra.ended_at IS NOT NULL
        ORDER BY ra.ended_at, ra.id`,
      [seasonId, actor.id]
    );
    for (const assignment of assignments) {
      add({
        key: `resident-assignment:${assignment.id}:${actor.id}`,
        type: 'resident_assignment_completed',
        title: 'Resident assignment completed',
        body: `${assignment.resident_alias} remains in the shared economy with their own financial history.`,
        severity: 'info',
        createdAt: assignment.ended_at
      });
    }
  }

  if (statements.length > 0) await db.batch(statements);
  return { synced: true, candidates: statements.length };
}

export async function syncSeasonNotifications({ db, seasonId }) {
  if (!await hasTable(db, 'notifications')) return { synced: 0, errors: [] };
  const members = await db.all(
    "SELECT member_id FROM memberships WHERE season_id = ? AND status = 'active' ORDER BY member_id",
    [seasonId]
  );
  const errors = [];
  let synced = 0;
  for (const member of members) {
    try {
      const result = await syncMemberNotifications({ db, actor: { id: member.member_id, seasonId }, seasonId });
      if (result.synced) synced += 1;
    } catch (error) {
      errors.push({ memberId: member.member_id, error: error?.message ?? 'notification_sync_failed' });
    }
  }
  return { synced, errors };
}

export async function listNotifications({ db, actor, seasonId }) {
  await requireNotifications(db);
  await membershipFor(db, actor, seasonId);
  await syncMemberNotifications({ db, actor, seasonId });
  const notifications = await db.all(
    `SELECT * FROM notifications WHERE season_id = ? AND member_id = ?
     ORDER BY read_at IS NULL DESC, created_at DESC, id DESC LIMIT 50`,
    [seasonId, actor.id]
  );
  const unread = await db.get(
    'SELECT COUNT(*) AS n FROM notifications WHERE season_id = ? AND member_id = ? AND read_at IS NULL',
    [seasonId, actor.id]
  );
  return { notifications: notifications.map(view), unreadCount: unread?.n ?? 0 };
}

export async function markNotificationRead({ db, actor, seasonId, notificationId, occurredAt = nowIso() }) {
  await requireNotifications(db);
  await membershipFor(db, actor, seasonId);
  if (typeof notificationId !== 'string' || notificationId.length === 0) throw new TypeError('notificationId is required');
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be valid');
  const timestampValue = new Date(Date.parse(occurredAt)).toISOString();
  const result = await db.get(
    `UPDATE notifications SET read_at = COALESCE(read_at, ?)
      WHERE id = ? AND season_id = ? AND member_id = ?
      RETURNING *`,
    [timestampValue, notificationId, seasonId, actor.id]
  );
  if (!result) {
    const error = new Error('Unknown notification');
    error.status = 404;
    error.code = 'not_found';
    throw error;
  }
  return view(result);
}
