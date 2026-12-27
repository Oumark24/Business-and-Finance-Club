// Resolve the authenticated controller and the economic person they currently
// control. Legacy rows have resident_id = NULL. Resident mode never silently
// falls back to a second wallet after a member has had an assignment.

import { requireActiveMembership } from './authorization.js';

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

export async function hasColumn(db, table, column) {
  if (!await hasTable(db, table)) return false;
  const rows = await db.all(`PRAGMA table_info(${table})`);
  return rows.some((row) => row.name === column);
}

function subjectError(message, status = 409, code = 'resident_assignment_required') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export async function hasDetailedResidents(db, seasonId) {
  if (!await hasTable(db, 'residents')) return false;
  const row = await db.get(
    "SELECT 1 AS present FROM residents WHERE season_id = ? AND population_tier = 'detailed' AND status = 'active' LIMIT 1",
    [seasonId]
  );
  return Boolean(row);
}

export async function activeResidentAssignment(db, actor, seasonId) {
  if (!actor?.id || !await hasTable(db, 'resident_assignments')) return null;
  return db.get(
    `SELECT * FROM resident_assignments
      WHERE season_id = ? AND member_id = ? AND status = 'active'
      ORDER BY assigned_at DESC, id DESC LIMIT 1`,
    [seasonId, actor.id]
  );
}

async function hasAssignmentHistory(db, actor, seasonId) {
  if (!await hasTable(db, 'resident_assignments')) return false;
  const row = await db.get(
    'SELECT 1 AS present FROM resident_assignments WHERE season_id = ? AND member_id = ? LIMIT 1',
    [seasonId, actor.id]
  );
  return Boolean(row);
}

function legacySubject(membership, actor, seasonId) {
  return {
    actorMemberId: actor.id,
    subjectResidentId: null,
    ownerType: 'member',
    ownerId: actor.id,
    schoolId: membership.school_id ?? null,
    seasonId,
    membership,
    assignment: null,
    legacy: true
  };
}

function residentSubject(membership, actor, seasonId, assignment) {
  return {
    actorMemberId: actor.id,
    subjectResidentId: assignment.resident_id,
    ownerType: 'member',
    ownerId: assignment.resident_id,
    schoolId: membership.school_id ?? null,
    seasonId,
    membership,
    assignment,
    legacy: false
  };
}

export async function resolveEconomicSubject(db, actor, seasonId, { legacyFallback = false } = {}) {
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw subjectError('forbidden: active school membership required', 403, 'forbidden');
  const season = await db.get('SELECT status FROM seasons WHERE id = ?', [seasonId]);
  if (!season || season.status !== 'active') throw subjectError('forbidden: active school economy required', 403, 'forbidden');
  const assignment = await activeResidentAssignment(db, actor, seasonId);
  if (assignment) {
    const resident = await db.get('SELECT status FROM residents WHERE id = ? AND season_id = ?', [assignment.resident_id, seasonId]);
    if (resident?.status === 'active') return residentSubject(membership, actor, seasonId, assignment);
    return null;
  }
  // A member with assignment history must receive another resident rather
  // than reviving an old member wallet. Members with no assignment history
  // retain the pre-resident/legacy path used by older schemas and fixtures.
  if (await hasAssignmentHistory(db, actor, seasonId) && await hasDetailedResidents(db, seasonId) && !legacyFallback) {
    return null;
  }
  return legacySubject(membership, actor, seasonId);
}

export async function requireEconomicSubject(db, actor, seasonId) {
  const subject = await resolveEconomicSubject(db, actor, seasonId);
  if (!subject) {
    throw subjectError('an active resident assignment is required for personal financial operations');
  }
  return subject;
}

export function subjectCashCode(subject) {
  return subject?.subjectResidentId ? 'resident-cash' : 'member-cash';
}

export function subjectEntity(subject) {
  return subject?.subjectResidentId
    ? { entityType: 'resident', entityId: subject.ownerId }
    : { entityType: 'member', entityId: subject.ownerId };
}

export function subjectBinding(subject) {
  return subject?.subjectResidentId ?? null;
}

