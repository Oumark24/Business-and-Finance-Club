// Authorization rules for the sandbox API.
//
// Owner decisions intentionally left open (do not silently decide them):
//   - whether stewards can view individual member finances or only aggregates
//   - which sensitive operations require teacher/two-person approval
// Until the owner resolves them, the defaults below are fail-closed:
//   - a member can read only their own private owner records
//   - stewards receive aggregate-only projections, never individual finances
//   - sensitive live operations are disabled

export function canReadOwner(actor, ownerId) {
  if (!actor || typeof ownerId !== 'string' || ownerId.length === 0) return false;
  if (actor.role === 'steward') return false; // aggregate-only until policy is approved
  return actor.id === ownerId;
}

export function canAccessStewardRoom(actor) {
  return Boolean(actor) && actor.role === 'steward';
}

export function canViewAggregate(actor) {
  // Any authenticated club member may view aggregate Economy Pulse data;
  // individual statements stay private by default.
  return Boolean(actor);
}

export function isSensitiveOperationEnabled() {
  // No approval matrix has been approved by the owner yet.
  return false;
}
