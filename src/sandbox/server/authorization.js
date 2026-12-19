// Server-side authorization helpers.
//
// Roles (memberships.role): member, steward, teacher, admin.
//   - steward + teacher  -> Steward Room (club-wide aggregate views/tools)
//   - admin              -> account management (members, roles, suspension,
//                           admin-initiated password recovery, audit log)
// Suspension is enforced globally in api.js and mirrored here so direct
// service calls also fail closed.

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
