// Sandbox private API: routes /api/sandbox/* through the identity boundary and
// authorization checks. All reads are served from the D1-shaped db port
// (env.DB); the browser never talks to the database directly.
//
// Fail-closed behavior:
//   - missing/invalid identity            -> 401, no data disclosed
//   - cross-member or non-steward steward reads -> 403, no data disclosed
//   - sensitive live operations           -> 403 operation_disabled_pending_owner_approval
//   - unknown routes                      -> 404

import { canAccessStewardRoom, canReadOwner, canViewAggregate } from './authorization.js';
import { resolveActor } from './identity.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

const FORBIDDEN = { error: 'forbidden' };
const DISABLED = { error: 'operation_disabled_pending_owner_approval' };

function seasonIdOf(env) {
  return env.SANDBOX_SEASON_ID ?? 'season-1';
}

// Signed balance from a category's normal side: assets/expenses are
// debit-positive; liabilities/equity/revenue are credit-positive.
function signedBalance(category, debitTotal, creditTotal) {
  const debit = debitTotal ?? 0;
  const credit = creditTotal ?? 0;
  return category === 'asset' || category === 'expense' ? debit - credit : credit - debit;
}

async function getOwnerFinances(env, ownerId) {
  const db = env.DB;
  if (!db) return null;
  const rows = await db.all(
    `SELECT a.id AS account_id, a.code, a.category,
            COALESCE(c.debit_total, 0) AS debit_total,
            COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'member' AND a.owner_id = ?`,
    [seasonIdOf(env), ownerId]
  );
  const accounts = rows.map((row) => ({
    accountId: row.account_id,
    code: row.code,
    category: row.category,
    balance: signedBalance(row.category, row.debit_total, row.credit_total)
  }));
  const availableCash = accounts
    .filter((account) => account.category === 'asset')
    .reduce((sum, account) => sum + account.balance, 0);
  return { ownerId, availableCash, accounts };
}

// Aggregate-only Economy Pulse projection. Never includes individual member
// balances, account rows, or journal lines.
async function getEconomyPulse(env) {
  const db = env.DB;
  if (!db) return null;
  const seasonId = seasonIdOf(env);
  const season = await db.get('SELECT id, name, status, opening_supply FROM seasons WHERE id = ?', [
    seasonId
  ]);
  const cashByOwnerType = await db.all(
    `SELECT a.owner_type AS ownerType,
            COALESCE(SUM(CASE WHEN a.category IN ('asset', 'expense')
                              THEN c.debit_total - c.credit_total
                         ELSE c.credit_total - c.debit_total END), 0) AS netCash
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ?
      GROUP BY a.owner_type`,
    [seasonId]
  );
  const control = await db.get(
    `SELECT COALESCE(c.credit_total, 0) AS credit_total, COALESCE(c.debit_total, 0) AS debit_total
       FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.code = 'orb-control'`,
    [seasonId]
  );
  return {
    aggregateOnly: true,
    season: season
      ? { id: season.id, name: season.name, status: season.status, openingSupply: season.opening_supply }
      : null,
    supply: {
      opening: season?.opening_supply ?? 0,
      outstandingOrbs: control ? control.credit_total - control.debit_total : 0
    },
    cashByOwnerType
  };
}

export async function handleSandboxApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  const actor = await resolveActor(request, env);
  if (!actor) return json({ error: 'authentication_required' }, 401);

  if (path === '/api/sandbox/me' && request.method === 'GET') {
    return json({ id: actor.id, alias: actor.alias, role: actor.role, synthetic: actor.synthetic === true });
  }

  if (path === '/api/sandbox/finances' && request.method === 'GET') {
    const owner = url.searchParams.get('owner');
    if (!owner) return json({ error: 'owner_required' }, 400);
    if (!canReadOwner(actor, owner)) return json(FORBIDDEN, 403);
    const finances = await getOwnerFinances(env, owner);
    if (!finances) return json({ error: 'database_unavailable' }, 503);
    return json(finances);
  }

  if (path === '/api/sandbox/finances/ledger' && request.method === 'GET') {
    const owner = url.searchParams.get('owner');
    if (!owner) return json({ error: 'owner_required' }, 400);
    if (!canReadOwner(actor, owner)) return json(FORBIDDEN, 403);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const db = env.DB;
    if (!db) return json({ error: 'database_unavailable' }, 503);
    const seasonId = seasonIdOf(env);
    const accounts = await db.all(
      `SELECT id AS accountId, code, category, statement_group AS statementGroup
         FROM accounts
        WHERE season_id = ? AND owner_type = 'member' AND owner_id = ?`,
      [seasonId, owner]
    );
    // Return every line of each entry that touches the owner's accounts, so
    // statement projections can classify cash flow by counterparty. The
    // response separately lists the owner's own account ids; calculations
    // always restrict to those (matching-member privacy).
    const lines = await db.all(
      `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt,
              jl.account_id AS accountId, jl.description, jl.debit, jl.credit,
              a.category, a.statement_group AS statementGroup
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id
        WHERE je.season_id = ?
          AND je.id IN (
            SELECT DISTINCT jl2.entry_id
              FROM journal_lines jl2
              JOIN accounts a2 ON a2.id = jl2.account_id
             WHERE a2.season_id = ? AND a2.owner_type = 'member' AND a2.owner_id = ?
          )
          AND (? IS NULL OR je.occurred_at >= ?)
          AND (? IS NULL OR je.occurred_at <= ?)
        ORDER BY je.occurred_at, je.id, jl.id`,
      [seasonId, seasonId, owner, from, from, to, to]
    );
    return json({
      ownerId: owner,
      period: { from, to },
      ownerAccountIds: accounts.map((account) => account.accountId),
      accounts,
      lines
    });
  }

  if (path === '/api/sandbox/economy/pulse' && request.method === 'GET') {
    if (!canViewAggregate(actor)) return json(FORBIDDEN, 403);
    const pulse = await getEconomyPulse(env);
    if (!pulse) return json({ error: 'database_unavailable' }, 503);
    return json(pulse);
  }

  if (path.startsWith('/api/sandbox/steward/')) {
    if (!canAccessStewardRoom(actor)) return json(FORBIDDEN, 403);
    if (path === '/api/sandbox/steward/overview' && request.method === 'GET') {
      // Aggregate-only projection; individual member finances stay hidden
      // until the owner approves a different steward-visibility policy.
      const pulse = await getEconomyPulse(env);
      if (!pulse) return json({ error: 'database_unavailable' }, 503);
      return json(pulse);
    }
    // Sensitive season reset/close, treasury policy actions, and
    // approval-dependent operations stay disabled until the owner approves
    // the approval matrix.
    return json(DISABLED, 403);
  }

  return json({ error: 'not_found' }, 404);
}
