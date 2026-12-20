// Venture service: creation, sales, equity contributions, and pro-rata
// distributions. Every financial movement posts through the immutable ledger
// with idempotency keys; the browser never writes balances or journal lines.
// Authorization (member ownership, available cash, policy version) is
// enforced at the Worker boundary beside each operation.

import { assertOrbAmount } from '../domain/money.js';
import { computeProRataDistribution, validateVenture } from '../domain/ventures.js';
import { postJournalEntry } from './ledger-service.js';
import { canManageVentures, requireActiveMembership } from './authorization.js';

function nowIso() {
  return new Date().toISOString();
}

async function ensureAccount(db, { seasonId, ownerType, ownerId, code, name, category, statementGroup }) {
  await db.batch([
    {
      sql: `INSERT INTO accounts (id, season_id, owner_type, owner_id, code, name, category, statement_group)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(season_id, owner_type, owner_id, code) DO NOTHING`,
      params: [
        `acc:${seasonId}:${ownerType}:${ownerId}:${code}`,
        seasonId,
        ownerType,
        ownerId,
        code,
        name,
        category,
        statementGroup
      ]
    }
  ]);
  return db.get(
    'SELECT * FROM accounts WHERE season_id = ? AND owner_type = ? AND owner_id = ? AND code = ?',
    [seasonId, ownerType, ownerId, code]
  );
}

async function ventureAccounts(db, seasonId, ventureId) {
  const base = { seasonId, ownerType: 'venture', ownerId: ventureId };
  const cash = await ensureAccount(db, { ...base, code: 'cash', name: 'Venture Cash', category: 'asset', statementGroup: 'cash' });
  const revenue = await ensureAccount(db, { ...base, code: 'revenue', name: 'Venture Revenue', category: 'revenue', statementGroup: 'revenue' });
  const cogs = await ensureAccount(db, { ...base, code: 'cogs', name: 'Cost of Goods Sold', category: 'expense', statementGroup: 'cogs' });
  const inventory = await ensureAccount(db, { ...base, code: 'inventory', name: 'Inventory', category: 'asset', statementGroup: 'inventory' });
  const contributedCapital = await ensureAccount(db, { ...base, code: 'contributed-capital', name: 'Contributed Capital', category: 'equity', statementGroup: 'contribution' });
  return { cash, revenue, cogs, inventory, contributedCapital };
}

async function availableCash(db, accountId) {
  const cache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    accountId
  ]);
  return cache ? cache.debit_total - cache.credit_total : 0;
}

async function getVenture(db, ventureId, seasonId = null) {
  const venture = seasonId
    ? await db.get('SELECT * FROM ventures WHERE id = ? AND season_id = ?', [ventureId, seasonId])
    : await db.get('SELECT * FROM ventures WHERE id = ?', [ventureId]);
  if (!venture) throw new Error(`Unknown venture: ${ventureId}`);
  return venture;
}

async function requireVentureAccess(db, actor, venture) {
  const membership = await requireActiveMembership(db, actor, venture.season_id);
  if (!membership || !canManageVentures({ ...actor, role: membership.role, membershipStatus: membership.status })) {
    throw new Error('forbidden: actor is not an active club member');
  }
  return membership;
}

// Idempotent replay short-circuit: if this idempotency key already posted,
// return the duplicate result before any validation can reject the replay.
async function alreadyPosted(db, idempotencyKey, { actor, ventureId, action, legacyIdempotencyKey } = {}) {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0) return null;
  const existing = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [
    idempotencyKey
  ]);
  if (existing) return { status: 'duplicate', entryId: existing.id };
  if (!legacyIdempotencyKey || legacyIdempotencyKey === idempotencyKey || !actor) return null;

  // API keys are actor-scoped going forward. If a pre-scoping entry exists
  // under the raw client key, suppress only when the same actor and operation
  // can be established. Ambiguous legacy distributions return a conflict.
  // Never disclose that other members' entry ID.
  const legacy = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [
    legacyIdempotencyKey
  ]);
  if (!legacy) return null;
  let ownerId = null;
  let sameVenture = false;
  if (action === 'sales') {
    const sale = await db.get('SELECT buyer_id, venture_id FROM venture_sales WHERE journal_entry_id = ?', [legacy.id]);
    ownerId = sale?.buyer_id ?? null;
    sameVenture = sale?.venture_id === ventureId;
  } else if (action === 'equity') {
    const contribution = await db.get('SELECT investor_id, venture_id FROM equity_contributions WHERE journal_entry_id = ?', [legacy.id]);
    ownerId = contribution?.investor_id ?? null;
    sameVenture = contribution?.venture_id === ventureId;
  } else if (action === 'distributions') {
    const distribution = await db.get('SELECT venture_id FROM distributions WHERE journal_entry_id = ?', [legacy.id]);
    sameVenture = distribution?.venture_id === ventureId;
    if (sameVenture) {
      // distributions has no requester column, so a legacy raw key cannot
      // prove which owner initiated it. Fail closed instead of either
      // double-posting a retry or silently suppressing another owner's work.
      return { status: 'idempotency_conflict' };
    }
  }
  return sameVenture && ownerId === actor.id ? { status: 'duplicate' } : null;
}

export async function createVenture({ db, actor, input, occurredAt = nowIso() }) {
  const validated = validateVenture(input);
  const seasonId = input.seasonId;
  if (typeof seasonId !== 'string' || seasonId.length === 0) {
    throw new TypeError('input.seasonId is required');
  }
  await requireVentureAccess(db, actor, { season_id: seasonId });
  // Initial ownership is server-assigned to the creator. Co-owners can join
  // later through their own equity contributions; client-supplied owner IDs
  // are never trusted to grant or transfer ownership.
  const model = { ...validated, ownership: [{ memberId: actor.id, share: 100 }] };
  const ventureId = input.id ?? crypto.randomUUID();
  await db.batch([
    {
      sql: `INSERT INTO ventures
              (id, season_id, name, sector, borough, offer, price, unit_cost, operating_costs, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        ventureId,
        seasonId,
        model.name,
        model.sector,
        model.borough,
        model.offer,
        model.price,
        model.unitCost,
        model.operatingCosts,
        model.status,
        occurredAt
      ]
    },
    ...model.ownership.map((owner) => ({
      sql: 'INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, ?)',
      params: [ventureId, owner.memberId, owner.share]
    }))
  ]);
  const accounts = await ventureAccounts(db, seasonId, ventureId);
  return {
    ventureId,
    ...model,
    accounts: Object.fromEntries(
      Object.entries(accounts).map(([key, account]) => [key, account.id])
    )
  };
}

export async function recordSale({ db, actor, ventureId, quantity, idempotencyKey, seasonId = null, legacyIdempotencyKey = null, occurredAt = nowIso() }) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  await requireVentureAccess(db, actor, venture);
  const duplicate = await alreadyPosted(db, idempotencyKey, {
    actor, ventureId, action: 'sales', legacyIdempotencyKey
  });
  if (duplicate) return duplicate;
  if (venture.status !== 'active') throw new Error(`Venture ${ventureId} is not active`);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError('quantity must be a positive integer');
  }
  const amount = assertOrbAmount(quantity * venture.price, { allowZero: false });
  const cogs = assertOrbAmount(quantity * venture.unit_cost);

  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const { cash: ventureCash, revenue: ventureRevenue, cogs: ventureCogs, inventory: ventureInventory } = accounts;
  const memberCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const memberPurchases = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: 'purchases', name: 'Member Purchases', category: 'expense', statementGroup: 'operating' });

  // Validate everything before posting so a rejected sale leaves no partial
  // journal entries or sales records.
  if ((await availableCash(db, memberCash.id)) < amount) {
    throw new RangeError('Insufficient member cash for this sale');
  }
  if ((await availableCash(db, ventureInventory.id)) < cogs) {
    throw new Error('Insufficient venture inventory for this sale');
  }

  const result = await postJournalEntry(db, {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Sale of ${quantity} × ${venture.name} to ${actor.id}`,
    occurredAt,
    lines: [
      { accountId: ventureCash.id, description: 'Sale proceeds', debit: amount, credit: 0 },
      { accountId: ventureRevenue.id, description: 'Sale revenue', debit: 0, credit: amount },
      { accountId: memberPurchases.id, description: 'Member purchase', debit: amount, credit: 0 },
      { accountId: memberCash.id, description: 'Member payment', debit: 0, credit: amount }
    ]
  });
  if (result.status === 'duplicate') return { status: 'duplicate' };

  if (cogs > 0) {
    await postJournalEntry(db, {
      id: `entry:${idempotencyKey}:cogs`,
      seasonId: venture.season_id,
      idempotencyKey: `${idempotencyKey}:cogs`,
      memo: `Cost of goods sold for sale ${idempotencyKey}`,
      occurredAt,
      lines: [
        { accountId: ventureCogs.id, description: 'COGS', debit: cogs, credit: 0 },
        { accountId: ventureInventory.id, description: 'Inventory reduction', debit: 0, credit: cogs }
      ]
    });
  }

  await db.batch([
    {
      sql: `INSERT INTO venture_sales
              (id, venture_id, season_id, buyer_id, quantity, total_amount, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        `sale:${idempotencyKey}`,
        ventureId,
        venture.season_id,
        actor.id,
        quantity,
        amount,
        idempotencyKey,
        result.entryId,
        occurredAt
      ]
    }
  ]);
  return { status: 'posted', entryId: result.entryId, amount, cogs };
}

export async function recordEquityContribution({
  db,
  actor,
  ventureId,
  amount,
  ownershipShare,
  idempotencyKey,
  seasonId = null,
  legacyIdempotencyKey = null,
  occurredAt = nowIso()
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  await requireVentureAccess(db, actor, venture);
  const duplicate = await alreadyPosted(db, idempotencyKey, {
    actor, ventureId, action: 'equity', legacyIdempotencyKey
  });
  if (duplicate) return duplicate;
  assertOrbAmount(amount, { allowZero: false });
  assertOrbAmount(ownershipShare, { allowZero: false });
  if (ownershipShare > 100) throw new RangeError('Ownership share cannot exceed 100');

  const totalShares = await db.get(
    'SELECT COALESCE(SUM(share), 0) AS total FROM venture_owners WHERE venture_id = ?',
    [ventureId]
  );
  const resultingTotal = totalShares.total + ownershipShare;
  if (resultingTotal > 100) {
    throw new RangeError(`Ownership shares would total ${resultingTotal}, exceeding 100`);
  }

  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const { cash: ventureCash, contributedCapital } = accounts;
  const memberCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
  const investment = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: actor.id, code: `investment-${ventureId}`, name: `Investment in venture ${ventureId}`, category: 'asset', statementGroup: 'investment' });

  if ((await availableCash(db, memberCash.id)) < amount) {
    throw new RangeError('Insufficient member cash for this equity contribution');
  }

  // Investor asset and venture contributed capital — never revenue.
  const result = await postJournalEntry(db, {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Equity contribution of ${amount} Orbs by ${actor.id} to ${ventureId}`,
    occurredAt,
    lines: [
      { accountId: investment.id, description: 'Investment asset', debit: amount, credit: 0 },
      { accountId: memberCash.id, description: 'Investor payment', debit: 0, credit: amount },
      { accountId: ventureCash.id, description: 'Contributed cash', debit: amount, credit: 0 },
      { accountId: contributedCapital.id, description: 'Contributed capital', debit: 0, credit: amount }
    ]
  });
  if (result.status === 'duplicate') return { status: 'duplicate' };

  await db.batch([
    {
      sql: `INSERT INTO venture_owners (venture_id, member_id, share) VALUES (?, ?, ?)
            ON CONFLICT(venture_id, member_id) DO UPDATE SET share = venture_owners.share + excluded.share`,
      params: [ventureId, actor.id, ownershipShare]
    },
    {
      sql: `INSERT INTO equity_contributions
              (id, venture_id, season_id, investor_id, amount, ownership_share, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [
        `equity:${idempotencyKey}`,
        ventureId,
        venture.season_id,
        actor.id,
        amount,
        ownershipShare,
        idempotencyKey,
        result.entryId,
        occurredAt
      ]
    }
  ]);
  return { status: 'posted', entryId: result.entryId };
}

export async function recordDistribution({ db, actor, ventureId, amount, idempotencyKey, seasonId = null, legacyIdempotencyKey = null, occurredAt = nowIso() }) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  await requireVentureAccess(db, actor, venture);
  const owners = await db.all('SELECT member_id, share FROM venture_owners WHERE venture_id = ? ORDER BY member_id', [
    ventureId
  ]);
  if (!owners.some((owner) => owner.member_id === actor.id)) {
    throw new Error('Only recorded venture owners can receive distributions');
  }
  const duplicate = await alreadyPosted(db, idempotencyKey, {
    actor, ventureId, action: 'distributions', legacyIdempotencyKey
  });
  if (duplicate) return duplicate;
  assertOrbAmount(amount, { allowZero: false });

  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  const { cash: ventureCash, contributedCapital } = accounts;
  if ((await availableCash(db, ventureCash.id)) < amount) {
    throw new RangeError('Distribution exceeds venture available cash');
  }

  const payouts = computeProRataDistribution(
    amount,
    owners.map((owner) => ({ memberId: owner.member_id, share: owner.share }))
  );

  const lines = [];
  for (const payout of payouts) {
    const memberCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    const investment = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: `investment-${ventureId}`, name: `Investment in venture ${ventureId}`, category: 'asset', statementGroup: 'investment' });
    lines.push(
      { accountId: memberCash.id, description: `Distribution to ${payout.memberId}`, debit: payout.amount, credit: 0 },
      { accountId: investment.id, description: `Return of investment to ${payout.memberId}`, debit: 0, credit: payout.amount }
    );
  }
  lines.push(
    { accountId: contributedCapital.id, description: 'Distribution reduces contributed capital', debit: amount, credit: 0 },
    { accountId: ventureCash.id, description: 'Distribution paid to owners', debit: 0, credit: amount }
  );

  const result = await postJournalEntry(db, {
    id: `entry:${idempotencyKey}`,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Distribution of ${amount} Orbs from ${ventureId} to owners`,
    occurredAt,
    lines
  });
  if (result.status === 'duplicate') return { status: 'duplicate' };

  await db.batch([
    {
      sql: `INSERT INTO distributions (id, venture_id, season_id, amount, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      params: [`distribution:${idempotencyKey}`, ventureId, venture.season_id, amount, idempotencyKey, result.entryId, occurredAt]
    }
  ]);
  return { status: 'posted', entryId: result.entryId, payouts };
}
