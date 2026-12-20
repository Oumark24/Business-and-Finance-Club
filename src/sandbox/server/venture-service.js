// Venture service: creation, sales, equity contributions, and pro-rata
// distributions. Every financial movement posts through the immutable ledger
// with idempotency keys; the browser never writes balances or journal lines.
// Authorization (member ownership, available cash, policy version) is
// enforced at the Worker boundary beside each operation.

import { assertOrbAmount } from '../domain/money.js';
import { computeProRataDistribution, validateVenture } from '../domain/ventures.js';
import { postJournalEntries, postJournalEntry } from './ledger-service.js';
import { canManageVentures, requireActiveMembership } from './authorization.js';
import { ensureAccount } from './accounts.js';

function nowIso() {
  return new Date().toISOString();
}

async function hasTable(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function hasColumn(db, table, column) {
  const row = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
  return Boolean(row?.sql && new RegExp(`\\b${column}\\b`).test(row.sql));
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

async function accountBalance(db, accountId) {
  return availableCash(db, accountId);
}

// Current book equity available for a distribution: contributed/other equity
// plus cumulative revenue less expenses, less prior contra-equity distributions.
// Cash is checked separately; a profitable venture can still lack cash.
async function availableVentureEquity(db, seasonId, ventureId) {
  const rows = await db.all(
    `SELECT a.category, a.code, COALESCE(c.debit_total, 0) AS debit_total,
            COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ?`,
    [seasonId, ventureId]
  );
  let equity = 0;
  let revenue = 0;
  let expenses = 0;
  for (const row of rows) {
    if (row.category === 'equity') equity += row.credit_total - row.debit_total;
    else if (row.category === 'revenue') revenue += row.credit_total - row.debit_total;
    else if (row.category === 'expense') expenses += row.debit_total - row.credit_total;
  }
  return Math.max(0, equity + revenue - expenses);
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
  const season = await db.get('SELECT status FROM seasons WHERE id = ?', [venture.season_id]);
  if (!season || season.status !== 'active') throw new Error('forbidden: season is not active');
  return membership;
}

async function requireVentureOwner(db, actor, venture) {
  await requireVentureAccess(db, actor, venture);
  const owner = await db.get(
    'SELECT share FROM venture_owners WHERE venture_id = ? AND member_id = ?',
    [venture.id, actor.id]
  );
  if (!owner) throw new Error('forbidden: only recorded venture owners can manage this venture');
}

async function operationRecord(db, entryId, action) {
  if (action === 'sales') {
    return db.get('SELECT buyer_id AS actor_id, venture_id FROM venture_sales WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'equity') {
    return db.get('SELECT investor_id AS actor_id, venture_id FROM equity_contributions WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'distributions') {
    const actorExpression = await hasColumn(db, 'distributions', 'requested_by') ? 'requested_by' : 'NULL';
    return db.get(`SELECT venture_id, ${actorExpression} AS actor_id FROM distributions WHERE journal_entry_id = ?`, [entryId]);
  }
  if (action === 'restock' && await hasTable(db, 'venture_restocks')) {
    return db.get('SELECT venture_id, requested_by AS actor_id FROM venture_restocks WHERE journal_entry_id = ?', [entryId]);
  }
  if (action === 'expenses' && await hasTable(db, 'venture_expenses')) {
    return db.get('SELECT venture_id, requested_by AS actor_id FROM venture_expenses WHERE journal_entry_id = ?', [entryId]);
  }
  return null;
}

// Idempotent replay short-circuit. A key is never allowed to suppress a
// different actor, venture, or operation; ambiguous legacy distributions and
// incomplete records fail closed instead of being repaired with new money.
async function alreadyPosted(db, idempotencyKey, { actor, ventureId, action, legacyIdempotencyKey } = {}) {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length === 0) return null;
  const existing = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [idempotencyKey]);
  if (existing) {
    const record = await operationRecord(db, existing.id, action);
    const sameVenture = record?.venture_id === ventureId;
    const sameActor = record?.actor_id === actor?.id;
    if (sameVenture && sameActor) {
      return { status: 'duplicate', entryId: existing.id };
    }
    return { status: 'idempotency_conflict' };
  }
  if (!legacyIdempotencyKey || legacyIdempotencyKey === idempotencyKey || !actor) return null;

  // API keys are actor-scoped going forward. If a pre-scoping entry exists
  // under the raw client key, suppress only when the same actor and operation
  // can be established. Ambiguous legacy distributions return a conflict.
  const legacy = await db.get('SELECT id FROM journal_entries WHERE idempotency_key = ?', [legacyIdempotencyKey]);
  if (!legacy) return null;
  const record = await operationRecord(db, legacy.id, action);
  const sameVenture = record?.venture_id === ventureId;
  if (sameVenture && record?.actor_id === actor.id) return { status: 'duplicate' };
  if (action === 'distributions' && sameVenture) return { status: 'idempotency_conflict' };
  return null;
}

export async function createVenture({ db, actor, input, occurredAt = nowIso() }) {
  const validated = validateVenture({
    ...input,
    // Ownership is always server-assigned; client-supplied owner arrays are
    // ignored rather than trusted or required.
    ownership: [{ memberId: actor.id, share: 100 }]
  });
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

export async function recordRestock({
  db, actor, ventureId, amount, idempotencyKey, seasonId = null,
  legacyIdempotencyKey = null, occurredAt = nowIso()
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  await requireVentureOwner(db, actor, venture);
  const duplicate = await alreadyPosted(db, idempotencyKey, {
    actor, ventureId, action: 'restock', legacyIdempotencyKey
  });
  if (duplicate) return duplicate;
  const quantity = assertOrbAmount(amount, { allowZero: false });
  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  if ((await availableCash(db, accounts.cash.id)) < quantity) {
    throw new RangeError('Insufficient venture cash for restock');
  }
  const entryId = `entry:${idempotencyKey}`;
  const additionalStatements = [];
  if (await hasTable(db, 'venture_restocks')) {
    additionalStatements.push({
      sql: `INSERT INTO venture_restocks
              (id, venture_id, season_id, amount, requested_by, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [`restock:${idempotencyKey}`, ventureId, venture.season_id, quantity, actor.id, idempotencyKey, entryId, occurredAt]
    });
  }
  const result = await postJournalEntry(db, {
    id: entryId,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Restock inventory for ${venture.name}`,
    occurredAt,
    lines: [
      { accountId: accounts.inventory.id, description: 'Inventory purchase', debit: quantity, credit: 0 },
      { accountId: accounts.cash.id, description: 'Inventory payment', debit: 0, credit: quantity }
    ]
  }, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, amount: quantity };
}

export async function recordOperatingExpense({
  db, actor, ventureId, amount, category = 'operating', memo = '',
  idempotencyKey, seasonId = null, legacyIdempotencyKey = null, occurredAt = nowIso()
}) {
  const venture = await getVenture(db, ventureId, seasonId ?? actor?.seasonId);
  await requireVentureOwner(db, actor, venture);
  const duplicate = await alreadyPosted(db, idempotencyKey, {
    actor, ventureId, action: 'expenses', legacyIdempotencyKey
  });
  if (duplicate) return duplicate;
  const quantity = assertOrbAmount(amount, { allowZero: false });
  if (!['operating', 'rent', 'tax', 'wages'].includes(category)) {
    throw new RangeError('Unknown venture expense category');
  }
  if (typeof memo !== 'string' || memo.length > 500) throw new TypeError('Expense memo must be at most 500 characters');
  const accounts = await ventureAccounts(db, venture.season_id, ventureId);
  if ((await availableCash(db, accounts.cash.id)) < quantity) {
    throw new RangeError('Insufficient venture cash for operating expense');
  }
  const code = category === 'tax' ? 'tax-expenses' : category === 'rent' ? 'rent-expenses' : category === 'wages' ? 'wage-expenses' : 'operating-expenses';
  const expense = await ensureAccount(db, {
    seasonId: venture.season_id, ownerType: 'venture', ownerId: ventureId, code,
    name: `Venture ${category} expenses`, category: 'expense',
    statementGroup: category === 'tax' ? 'tax' : 'operating'
  });
  const entryId = `entry:${idempotencyKey}`;
  const additionalStatements = [];
  if (await hasTable(db, 'venture_expenses')) {
    additionalStatements.push({
      sql: `INSERT INTO venture_expenses
              (id, venture_id, season_id, category, amount, memo, requested_by, idempotency_key, journal_entry_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [`expense:${idempotencyKey}`, ventureId, venture.season_id, category, quantity, memo, actor.id, idempotencyKey, entryId, occurredAt]
    });
  }
  const result = await postJournalEntry(db, {
    id: entryId,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: memo || `Venture ${category} expense for ${venture.name}`,
    occurredAt,
    lines: [
      { accountId: expense.id, description: `${category} expense`, debit: quantity, credit: 0 },
      { accountId: accounts.cash.id, description: `${category} payment`, debit: 0, credit: quantity }
    ]
  }, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, amount: quantity };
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

  const saleEntry = {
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
  };
  const entries = [saleEntry];
  if (cogs > 0) {
    entries.push({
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

  // The sale, COGS, cache updates, and sales record are one atomic D1 batch.
  // A metadata constraint failure therefore cannot leave a charge without a
  // sale record (or a sale without its COGS entry).
  const result = await postJournalEntries(db, entries, {
    additionalStatements: [{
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
        saleEntry.id,
        occurredAt
      ]
    }]
  });
  if (result.status === 'duplicate') return { status: 'duplicate' };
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

  // Investor asset and venture contributed capital — never revenue. Ownership
  // and the contribution record commit in the same batch as the journal entry.
  const contributionEntryId = `entry:${idempotencyKey}`;
  const result = await postJournalEntry(db, {
    id: contributionEntryId,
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
  }, {
    additionalStatements: [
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
          contributionEntryId,
          occurredAt
        ]
      }
    ]
  });
  if (result.status === 'duplicate') return { status: 'duplicate' };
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
  if ((await availableVentureEquity(db, venture.season_id, ventureId)) < amount) {
    throw new RangeError('Distribution exceeds eligible venture equity');
  }

  const payouts = computeProRataDistribution(
    amount,
    owners.map((owner) => ({ memberId: owner.member_id, share: owner.share }))
  );
  const capitalCache = await db.get('SELECT debit_total, credit_total FROM balance_cache WHERE account_id = ?', [
    contributedCapital.id
  ]);
  let remainingCapital = capitalCache ? capitalCache.credit_total - capitalCache.debit_total : 0;
  const lines = [];

  for (const payout of payouts) {
    if (payout.amount === 0) continue;
    const memberCash = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: 'member-cash', name: 'Member Cash', category: 'asset', statementGroup: 'cash' });
    const investment = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: `investment-${ventureId}`, name: `Investment in venture ${ventureId}`, category: 'asset', statementGroup: 'investment' });
    const investmentBasis = Math.max(0, await accountBalance(db, investment.id));
    // Return recorded capital first, never driving an investment asset below
    // zero. Any remainder is a distribution of venture earnings, recorded as
    // investment income to the member and contra-equity for the venture.
    const capital = Math.min(payout.amount, investmentBasis, Math.max(0, remainingCapital));
    const earnings = payout.amount - capital;
    remainingCapital -= capital;
    lines.push(
      { accountId: memberCash.id, description: `Distribution to ${payout.memberId}`, debit: payout.amount, credit: 0 },
      { accountId: ventureCash.id, description: 'Distribution paid to owners', debit: 0, credit: payout.amount }
    );
    if (capital > 0) {
      lines.push(
        { accountId: investment.id, description: `Return of investment to ${payout.memberId}`, debit: 0, credit: capital },
        { accountId: contributedCapital.id, description: 'Distribution reduces contributed capital', debit: capital, credit: 0 }
      );
    }
    if (earnings > 0) {
      const distributionIncome = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'member', ownerId: payout.memberId, code: 'distribution-income', name: 'Investment Distribution Income', category: 'revenue', statementGroup: 'investment-income' });
      const ventureDistributions = await ensureAccount(db, { seasonId: venture.season_id, ownerType: 'venture', ownerId: ventureId, code: 'distributions', name: 'Owner Distributions', category: 'equity', statementGroup: 'distribution' });
      lines.push(
        { accountId: distributionIncome.id, description: `Investment distribution income to ${payout.memberId}`, debit: 0, credit: earnings },
        { accountId: ventureDistributions.id, description: 'Distribution of venture earnings', debit: earnings, credit: 0 }
      );
    }
  }

  const distributionEntryId = `entry:${idempotencyKey}`;
  const hasRequester = await hasColumn(db, 'distributions', 'requested_by');
  const distributionStatement = hasRequester
    ? {
        sql: `INSERT INTO distributions
                (id, venture_id, season_id, amount, requested_by, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [`distribution:${idempotencyKey}`, ventureId, venture.season_id, amount, actor.id, idempotencyKey, distributionEntryId, occurredAt]
      }
    : {
        sql: `INSERT INTO distributions (id, venture_id, season_id, amount, idempotency_key, journal_entry_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(idempotency_key) DO NOTHING`,
        params: [`distribution:${idempotencyKey}`, ventureId, venture.season_id, amount, idempotencyKey, distributionEntryId, occurredAt]
      };
  const additionalStatements = [distributionStatement];
  if (await hasTable(db, 'steward_actions')) {
    additionalStatements.push({
      sql: `INSERT INTO steward_actions (id, season_id, actor_id, action, detail_json, created_at)
            VALUES (?, ?, ?, 'venture_distribution', ?, ?)`,
      params: [
        `steward:distribution:${idempotencyKey}`,
        venture.season_id,
        actor.id,
        JSON.stringify({ ventureId, amount }),
        occurredAt
      ]
    });
  }
  const result = await postJournalEntry(db, {
    id: distributionEntryId,
    seasonId: venture.season_id,
    idempotencyKey,
    memo: `Distribution of ${amount} Orbs from ${ventureId} to owners`,
    occurredAt,
    lines
  }, { additionalStatements });
  if (result.status === 'duplicate') return { status: 'duplicate' };
  return { status: 'posted', entryId: result.entryId, payouts };
}
