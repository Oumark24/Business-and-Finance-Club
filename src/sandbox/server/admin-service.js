// Administrator account management.
//
// Every function in this module MUST be reached only through routes guarded
// by canAdminister() in api.js (server-side role check). The service itself
// also re-checks the actor role so a future route cannot accidentally skip
// authorization.
//
// Privacy guarantees:
// - password_hash is NEVER selected or returned.
// - Admins cannot view or choose a member's password. Admin-initiated
//   recovery only emails the member a reset link the member uses to choose
//   their own new password.
// - No private financial data is exposed here.
// - Every sensitive action is written to admin_audit_events.

import { randomToken, hashToken, newId } from './tokens.js';
import { sendEmail, EmailNotConfiguredError, emailSetupInstructions, assertEmailDeliveryConfigured } from './email.js';
import { revokeOtherSessions } from './sessions.js';
import { canAdminister, requireActiveMembership } from './authorization.js';

export const ADMIN_ROLES = ['member', 'steward', 'teacher', 'admin'];

function json(status, body, extra = {}) {
  return { status, body, ...extra };
}

function forbidden() {
  return json(403, { error: 'admin_required' });
}

async function requireAdmin(db, env, actor) {
  if (!actor || actor.synthetic || !canAdminister(actor)) return null;
  const seasonId = await currentSeasonId(db, env);
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || membership.role !== 'admin') return null;
  const admin = await db.get('SELECT * FROM members WHERE id = ?', [actor.id]);
  return admin ?? null;
}

async function audit(db, { adminId, action, targetMemberId = null, details = null, now }) {
  await db.batch([
    {
      sql: `INSERT INTO admin_audit_events (id, admin_id, action, target_member_id, detail_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [newId('audit'), adminId, action, targetMemberId, details ? JSON.stringify(details) : '{}', now.toISOString()]
    }
  ]);
}

async function currentSeasonId(db, env) {
  if (env.SANDBOX_SEASON_ID) return env.SANDBOX_SEASON_ID;
  const season = await db.get("SELECT id FROM seasons WHERE status = 'active' ORDER BY created_at LIMIT 1");
  return season?.id ?? null;
}

// GET /api/sandbox/admin/members?q=...
// Never selects password_hash. Supports search by username, alias, or email.
export async function listMembers({ db, env, actor, query = '', now = new Date() }) {
  const admin = await requireAdmin(db, env, actor);
  if (!admin) return forbidden();
  const seasonId = await currentSeasonId(db, env);

  const needle = String(query).trim().toLowerCase();
  const rows = needle
    ? await db.all(
        `SELECT m.id, m.username, m.alias, m.email, m.email_verified_at, m.created_at,
                ms.role, ms.status AS membership_status, ms.season_id
         FROM members m
         LEFT JOIN memberships ms ON ms.member_id = m.id AND ms.season_id = ?
         WHERE lower(m.username) LIKE ? OR lower(m.alias) LIKE ? OR lower(m.email) LIKE ?
         ORDER BY m.created_at
         LIMIT 200`,
        [seasonId, `%${needle}%`, `%${needle}%`, `%${needle}%`]
      )
    : await db.all(
        `SELECT m.id, m.username, m.alias, m.email, m.email_verified_at, m.created_at,
                ms.role, ms.status AS membership_status, ms.season_id
         FROM members m
         LEFT JOIN memberships ms ON ms.member_id = m.id AND ms.season_id = ?
         ORDER BY m.created_at
         LIMIT 200`,
        [seasonId]
      );

  return json(200, {
    members: rows.map((row) => ({
      id: row.id,
      username: row.username,
      alias: row.alias,
      email: row.email,
      emailVerified: Boolean(row.email_verified_at),
      role: row.role ?? null,
      membershipStatus: row.membership_status ?? null,
      createdAt: row.created_at
    }))
  });
}

async function targetMembership(db, env, targetMemberId) {
  const seasonId = await currentSeasonId(db, env);
  const target = await db.get('SELECT * FROM members WHERE id = ?', [targetMemberId]);
  if (!target) return { target: null, membership: null };
  const membership = seasonId
    ? await db.get('SELECT * FROM memberships WHERE member_id = ? AND season_id = ?', [targetMemberId, seasonId])
    : null;
  return { target, membership };
}

// POST /api/sandbox/admin/members/:id/role  { role }
export async function setRole({ db, env, actor, memberId, body, now = new Date() }) {
  const admin = await requireAdmin(db, env, actor);
  if (!admin) return forbidden();
  if (admin.id === memberId) return json(400, { error: 'cannot_change_own_role' });
  const role = String(body.role ?? '');
  if (!ADMIN_ROLES.includes(role)) return json(400, { error: 'invalid_role' });

  const { target, membership } = await targetMembership(db, env, memberId);
  if (!target || !membership) return json(404, { error: 'member_not_found' });

  await db.batch([
    { sql: 'UPDATE memberships SET role = ? WHERE id = ?', params: [role, membership.id] },
    {
      sql: `INSERT INTO admin_audit_events (id, admin_id, action, target_member_id, detail_json, created_at)
            VALUES (?, ?, 'role_changed', ?, ?, ?)`,
      params: [newId('audit'), admin.id, memberId, JSON.stringify({ from: membership.role, to: role }), now.toISOString()]
    }
  ]);
  return json(200, { memberId, role });
}

async function setMembershipStatus({ db, env, actor, memberId, status, now = new Date() }) {
  const admin = await requireAdmin(db, env, actor);
  if (!admin) return forbidden();
  if (admin.id === memberId) return json(400, { error: 'cannot_modify_own_account' });

  const { target, membership } = await targetMembership(db, env, memberId);
  if (!target || !membership) return json(404, { error: 'member_not_found' });

  const statements = [
    { sql: 'UPDATE memberships SET status = ? WHERE id = ?', params: [status, membership.id] },
    {
      sql: `INSERT INTO admin_audit_events (id, admin_id, action, target_member_id, detail_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [newId('audit'), admin.id, status === 'suspended' ? 'member_suspended' : 'member_reactivated', memberId, JSON.stringify({ from: membership.status, to: status }), now.toISOString()]
    }
  ];
  if (status === 'suspended') {
    // Suspended members lose every existing session immediately.
    statements.push({
      sql: `UPDATE sessions SET revoked_at = ? WHERE member_id = ? AND revoked_at IS NULL`,
      params: [now.toISOString(), memberId]
    });
  }
  await db.batch(statements);
  return json(200, { memberId, membershipStatus: status });
}

export async function suspendMember(args) {
  return setMembershipStatus({ ...args, status: 'suspended' });
}

export async function reactivateMember(args) {
  return setMembershipStatus({ ...args, status: 'active' });
}

// POST /api/sandbox/admin/members/:id/password-reset
// Admin-initiated recovery: emails the member a single-use reset link.
// The admin never sees or sets the new password; no temporary passwords.
export async function initiatePasswordReset({ db, env, actor, memberId, now = new Date() }) {
  const admin = await requireAdmin(db, env, actor);
  if (!admin) return forbidden();

  const { target } = await targetMembership(db, env, memberId);
  if (!target) return json(404, { error: 'member_not_found' });
  if (!target.email_verified_at || !target.email) {
    return json(400, { error: 'member_email_not_verified' });
  }

  let base;
  try {
    assertEmailDeliveryConfigured(env);
    base = String(env.APP_BASE_URL ?? '').replace(/\/+$/, '');
  } catch (error) {
    if (!(error instanceof EmailNotConfiguredError)) throw error;
    return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
  }

  const token = randomToken();
  const tokenHash = await hashToken(token);
  await db.batch([
    {
      sql: `UPDATE password_resets SET used_at = ? WHERE member_id = ? AND used_at IS NULL`,
      params: [now.toISOString(), memberId]
    },
    {
      sql: `INSERT INTO password_resets (id, member_id, token_hash, requested_by, requested_by_admin_id, expires_at, created_at)
            VALUES (?, ?, ?, 'admin', ?, ?, ?)`,
      params: [newId('reset'), memberId, tokenHash, admin.id, new Date(now.getTime() + 3600 * 1000).toISOString(), now.toISOString()]
    }
  ]);

  try {
    const link = `${base}/sandbox/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail(env, {
      to: target.email,
      subject: 'A club administrator requested a password reset',
      text: [
        `Hi ${target.alias},`,
        '',
        'A club administrator initiated a password reset for your account.',
        `Choose a new password: ${link}`,
        '',
        'This link expires in 1 hour and can only be used once.',
        'The administrator cannot see or choose your new password.',
        'If you did not expect this email, contact a club steward.'
      ].join('\n')
    });
  } catch (error) {
    if (!(error instanceof EmailNotConfiguredError)) throw error;
    return json(503, { error: 'email_not_configured', emailSetup: emailSetupInstructions() });
  }

  await audit(db, { adminId: admin.id, action: 'password_reset_initiated', targetMemberId: memberId, now });
  return json(200, { initiated: true, message: 'A recovery email has been sent to the member.' });
}

// GET /api/sandbox/admin/audit
export async function listAuditEvents({ db, env, actor, now = new Date() }) {
  const admin = await requireAdmin(db, env, actor);
  if (!admin) return forbidden();
  const rows = await db.all(
    `SELECT e.id, e.action, e.target_member_id, e.detail_json, e.created_at,
            a.alias AS admin_alias, t.alias AS target_alias
     FROM admin_audit_events e
     LEFT JOIN members a ON a.id = e.admin_id
     LEFT JOIN members t ON t.id = e.target_member_id
     ORDER BY e.created_at DESC
     LIMIT 100`
  );
  return json(200, {
    events: rows.map((row) => ({
      id: row.id,
      action: row.action,
      adminAlias: row.admin_alias,
      targetAlias: row.target_alias,
      targetMemberId: row.target_member_id,
      details: row.detail_json ? JSON.parse(row.detail_json) : null,
      createdAt: row.created_at
    }))
  });
}
