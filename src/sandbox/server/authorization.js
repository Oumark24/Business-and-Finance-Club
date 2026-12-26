// Server-side authorization helpers.
//
// Roles (memberships.role): member, steward, teacher, admin.
//   - steward + teacher  -> Steward Room (club-wide aggregate views/tools)
//   - admin              -> account management (members, roles, suspension,
//                           admin-initiated password recovery, audit log)
// Suspension is enforced globally in api.js and mirrored here so direct
// service calls also fail closed.
//
// Season resolution is centralized here so every request uses the same
// season: env.SANDBOX_SEASON_ID when set, otherwise the database's active
// season. There is no silent 'season-1' fallback.

export function isSuspended(actor) {
  return actor?.membershipStatus === 'suspended';
}

export function canAccessStewardRoom(actor) {
  if (!actor || isSuspended(actor)) return false;
  return actor.role === 'steward' || actor.role === 'teacher';
}

export function canAdminister(actor) {
  if (!actor || isSuspended(actor)) return false;
  return actor.role === 'admin';
}

export function canReadOwner(actor, ownerId) {
  if (!actor || isSuspended(actor)) return false;
  return actor.id === ownerId;
}

export function canViewAggregate(actor) {
  if (!actor || isSuspended(actor)) return false;
  return true;
}

export function canManageVentures(actor) {
  if (!actor || isSuspended(actor)) return false;
  // Any active club member may propose a venture; ownership and approvals
  // are enforced per-venture in the venture service.
  return actor.role === 'member' || actor.role === 'steward' || actor.role === 'teacher' || actor.role === 'admin';
}

// Resolves the season for the current request consistently:
//   1. env.SANDBOX_SEASON_ID when explicitly set
//   2. otherwise the database's active season (most recently created)
// Returns null when no season can be determined.
export async function resolveSeasonId(db, env) {
  if (env?.SANDBOX_SEASON_ID) return env.SANDBOX_SEASON_ID;
  if (!db) return null;
  const season = await db.get("SELECT id FROM seasons WHERE status = 'active' ORDER BY created_at DESC LIMIT 1");
  return season?.id ?? null;
}

// Loads the actor's current membership in the given season from the database
// and returns an authoritative actor view whose role/status come from the
// membership row (never from client-supplied or stale actor fields).
// Returns null unless the actor is active in this season.
export async function requireActiveMembership(db, actor, seasonId) {
  if (!actor || isSuspended(actor) || typeof actor.id !== 'string' || !seasonId) return null;
  if (actor.seasonId && actor.seasonId !== seasonId) return null;
  const membership = await db.get(
    "SELECT * FROM memberships WHERE member_id = ? AND season_id = ? AND status = 'active'",
    [actor.id, seasonId]
  );
  if (!membership) return null;
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
  if (!season) return null;
  if (membership.school_id && season.school_id && membership.school_id !== season.school_id) return null;
  // Return the database membership row (including member_id for audit
  // records) plus the authoritative actor/season fields. Callers must not
  // lose member_id when role/status are refreshed from the database.
  return {
    ...membership,
    actorId: actor.id,
    seasonId,
    membershipStatus: membership.status
  };
}
