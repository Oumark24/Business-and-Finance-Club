// Server-side privacy projections for club-wide and cross-member responses.
// Raw member and member-account identifiers stay in the database; responses
// use aliases or opaque labels instead. The original ledger remains immutable.
//
// Redaction covers:
//   - raw identifiers in free text and nested JSON
//   - URL-encoded identifiers (e.g. encodeURIComponent output) in free text
//   - member-owned account owner IDs (the owner_id of member accounts)
//   - legacy snapshots using snake_case database column names

const MEMBER_ID_FIELDS = new Set([
  'authorId', 'author_id', 'actorId', 'actor_id',
  'memberId', 'member_id', 'ownerId', 'owner_id', 'requested_by', 'related_entity_id',
  'grantee_id', 'granteeId', 'owner_id'
]);
const ACCOUNT_ID_FIELDS = new Set(['accountId', 'account_id']);

// Fields whose values are raw reference IDs that should be replaced with
// opaque handles in club-wide output.
const REFERENCE_ID_FIELDS = new Set(['referenceId', 'reference_id']);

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
    // The owner_id of a member-owned account IS a member identifier. Include
    // it even if the member row is missing (legacy/orphaned records), so
    // redaction still catches raw owner IDs appearing in text or JSON.
    const ownerId = account?.owner_id ?? account?.ownerId;
    if (typeof ownerId === 'string' && ownerId.length > 0) memberIds.add(ownerId);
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

// Builds the set of all identifier variants that must be redacted from free
// text: the raw ID and its URL-encoded form (with and without encoding of
// special characters). Sorted longest-first so overlapping IDs redact
// correctly.
function identifierVariants(ids) {
  const variants = [];
  for (const id of ids) {
    variants.push({ id, replacement: '' });
    let encoded = encodeURIComponent(id);
    if (encoded !== id) variants.push({ id: encoded, replacement: '' });
    // Also try encoding only the characters that are commonly encoded in
    // URLs but left alone by encodeURIComponent (e.g. spaces as %20 vs +).
    const partiallyEncoded = id.replace(/ /g, '%20');
    if (partiallyEncoded !== id && partiallyEncoded !== encoded) {
      variants.push({ id: partiallyEncoded, replacement: '' });
    }
  }
  return variants.sort((left, right) => right.id.length - left.id.length);
}

export function redactPrivacyText(value, context) {
  if (typeof value !== 'string' || value.length === 0) return value;
  // Remove identifiers from free text rather than substituting an alias:
  // a malicious alias could itself contain another member's raw ID.
  // Covers both raw and URL-encoded forms.
  const replacements = [
    ...identifierVariants(context.accountIds),
    ...identifierVariants(context.memberIds)
  ];

  let result = value;
  for (const { id, replacement } of replacements) {
    result = result.split(id).join(replacement);
  }
  return result;
}

// Recursively sanitize JSON-shaped club-wide data, including legacy snapshots
// that used snake_case database column names. Member IDs become null and
// member-account IDs become stable opaque labels; aliases remain available.
// Raw reference IDs are replaced with opaque handles.
export function sanitizeClubValue(value, context) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeClubValue(item, context));
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, nested] of Object.entries(value)) {
      if (MEMBER_ID_FIELDS.has(key) && typeof nested === 'string') {
        // Unknown/legacy identifiers are hidden too; never require a complete
        // membership join before enforcing the privacy boundary.
        result[key] = null;
      } else if (ACCOUNT_ID_FIELDS.has(key) && typeof nested === 'string') {
        result[key] = context.accountLabel(nested);
      } else if (REFERENCE_ID_FIELDS.has(key) && typeof nested === 'string') {
        // Raw reference IDs are never exposed; use an opaque handle.
        result[key] = context.accountLabel(`ref:${nested}`);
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

// Generates an opaque handle for a research reference ID. The handle is
// stable for a given context so the same reference always maps to the same
// opaque label within a response.
export function opaqueReferenceHandle(referenceId, context) {
  return context.accountLabel(`ref:${referenceId}`);
}
