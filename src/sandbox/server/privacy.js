// Server-side privacy projections for club-wide and cross-member responses.
// Raw member and member-account identifiers stay in the database; responses
// use aliases or opaque labels instead. The original ledger remains immutable.

const MEMBER_ID_FIELDS = new Set([
  'authorId', 'author_id', 'actorId', 'actor_id',
  'memberId', 'member_id', 'ownerId', 'owner_id', 'requested_by', 'related_entity_id'
]);
const ACCOUNT_ID_FIELDS = new Set(['accountId', 'account_id']);

export function createPrivacyContext({ members = [], accounts = [] } = {}) {
  const memberIds = new Set();
  const memberAliases = new Map();
  const accountIds = new Set();
  const accountLabels = new Map();
  let nextAccountLabel = 1;

  for (const member of members) {
    if (!member || typeof member.id !== 'string' || member.id.length === 0) continue;
    memberIds.add(member.id);
    memberAliases.set(
      member.id,
      typeof member.alias === 'string' && member.alias.length > 0 ? member.alias : 'member'
    );
  }
  for (const account of accounts) {
    const ownerType = account?.owner_type ?? account?.ownerType;
    if (ownerType !== 'member') continue;
    if (typeof account.id === 'string' && account.id.length > 0) accountIds.add(account.id);
    if (typeof account.accountId === 'string' && account.accountId.length > 0) accountIds.add(account.accountId);
  }

  return {
    memberIds,
    memberAliases,
    accountIds,
    accountLabel(accountId) {
      if (!accountLabels.has(accountId)) {
        accountLabels.set(accountId, `external:${nextAccountLabel++}`);
      }
      return accountLabels.get(accountId);
    }
  };
}

export async function loadPrivacyContext(db, seasonId) {
  const [members, accounts] = await Promise.all([
    db.all('SELECT DISTINCT m.id, m.alias FROM members m JOIN memberships ms ON ms.member_id = m.id WHERE ms.season_id = ?', [seasonId]),
    db.all("SELECT id, owner_type, owner_id FROM accounts WHERE season_id = ? AND owner_type = 'member'", [seasonId])
  ]);
  return createPrivacyContext({ members, accounts });
}

export function redactPrivacyText(value, context) {
  if (typeof value !== 'string' || value.length === 0) return value;
  // Remove identifiers from free text rather than substituting an alias:
  // a malicious alias could itself contain another member's raw ID.
  const replacements = [
    ...[...context.accountIds].map((id) => ({ id, replacement: '' })),
    ...[...context.memberIds].map((id) => ({ id, replacement: '' }))
  ].sort((left, right) => right.id.length - left.id.length);

  let result = value;
  for (const { id, replacement } of replacements) {
    result = result.split(id).join(replacement);
  }
  return result;
}

// Recursively sanitize JSON-shaped club-wide data, including legacy snapshots
// that used snake_case database column names. Member IDs become null and
// member-account IDs become stable opaque labels; aliases remain available.
export function sanitizeClubValue(value, context) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeClubValue(item, context));
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, nested] of Object.entries(value)) {
      if (MEMBER_ID_FIELDS.has(key) && typeof nested === 'string' && context.memberIds.has(nested)) {
        result[key] = null;
      } else if (ACCOUNT_ID_FIELDS.has(key) && typeof nested === 'string' && context.accountIds.has(nested)) {
        result[key] = context.accountLabel(nested);
      } else {
        result[key] = sanitizeClubValue(nested, context);
      }
    }
    return result;
  }
  if (typeof value === 'string') return redactPrivacyText(value, context);
  return value;
}

// Project ledger lines for a matching member. Other members' rows retain
// amounts and aliases for statements, but not raw IDs or ID-bearing text.
export function pseudonymizeLedgerLines(lines, ownerId, context) {
  const ownEntries = new Set(
    lines
      .filter((line) => line.ownerType === 'member' && line.ownerId === ownerId)
      .map((line) => line.entryId)
  );
  const externalEntries = new Map();
  const externalLabel = (entryId) => {
    if (!externalEntries.has(entryId)) {
      externalEntries.set(entryId, `external-entry:${externalEntries.size + 1}`);
    }
    return externalEntries.get(entryId);
  };
  return lines.map((line) => {
    const ownEntry = ownEntries.has(line.entryId);
    const ownLine = line.ownerType === 'member' && line.ownerId === ownerId;
    const projected = {
      ...line,
      entryId: ownEntry ? line.entryId : externalLabel(line.entryId),
      memo: redactPrivacyText(line.memo, context),
      description: redactPrivacyText(line.description, context),
      ownerAlias: redactPrivacyText(line.ownerAlias, context)
    };
    if (ownLine || (ownEntry && line.ownerType !== 'member')) return projected;
    if (line.ownerType !== 'member') return projected;
    return {
      ...projected,
      accountId: context.accountLabel(line.accountId),
      ownerId: null,
      ownerAlias: projected.ownerAlias ?? 'member'
    };
  });
}
