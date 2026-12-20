// Sandbox private API: routes /api/sandbox/* through the identity boundary and
// authorization checks. All reads are served from the D1-shaped db port
// (env.DB); the browser never talks to the database directly.
//
// Fail-closed behavior:
//   - missing/invalid identity            -> 401, no data disclosed
//   - cross-member or non-steward steward reads -> 403, no data disclosed
//   - sensitive live operations           -> 403 operation_disabled_pending_owner_approval
//   - unknown routes                      -> 404

import { canAccessStewardRoom, canAdminister, canReadOwner, canViewAggregate, isSuspended } from './authorization.js';
import { loadPrivacyContext, pseudonymizeLedgerLines, sanitizeClubValue } from './privacy.js';
import * as authService from './auth-service.js';
import * as adminService from './admin-service.js';
import { resolveActor } from './identity.js';
import { validateStateChangingRequest } from './request-security.js';
import { getEconomyPulse, getEconomyStatus, seasonIdOf } from './pulse.js';
import { buildStatements } from '../domain/statements.js';
import { listEconomyPolicies } from './policy.js';
import {
  addComment,
  listCaseNotes,
  listStewardActions,
  saveCaseNote
} from './research-service.js';
import {
  completeAliasPath,
  completeDayReview,
  completeStartingAllocation,
  getOnboarding
} from './onboarding-service.js';
import {
  createVenture,
  recordDistribution,
  recordEquityContribution,
  recordOperatingExpense,
  recordRestock,
  recordSale
} from './venture-service.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

function parsePolicyConfig(value) {
  try {
    const parsed = JSON.parse(value ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // Handled by the route's explicit invalid-policy response.
  }
  throw new Error('invalid_policy_configuration');
}

const FORBIDDEN = { error: 'forbidden' };
const DISABLED = { error: 'operation_disabled_pending_owner_approval' };

// Safe JSON body parsing with a bounded payload size.
async function readJsonBody(request) {
  const text = await request.text();
  if (text.length > 16 * 1024) {
    const error = new Error('payload_too_large');
    error.status = 413;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error('invalid_json');
    error.status = 400;
    throw error;
  }
}

function ventureErrorResponse(error) {
  if (error?.status === 413) return json({ error: 'payload_too_large' }, 413);
  if (error?.status === 400) return json({ error: 'invalid_json' }, 400);
  if (error?.status === 409 || error?.message === 'idempotency_conflict') {
    return json({ error: 'idempotency_conflict' }, 409);
  }
  if (error instanceof RangeError || error instanceof TypeError) {
    return json({ error: 'validation_failed' }, 400);
  }
  const message = error?.message ?? '';
  if (/Unknown venture|Unknown note|Unknown transaction/.test(message)) return json({ error: 'not_found' }, 404);
  if (/\bowners\b|forbidden|active club member/i.test(message)) return json(FORBIDDEN, 403);
  if (/not active/.test(message)) return json({ error: 'venture_not_active' }, 400);
  if (/Insufficient venture inventory/.test(message)) return json({ error: 'insufficient_inventory' }, 400);
  return json({ error: 'request_failed' }, 500);
}

function scopedIdempotencyKey(actor, ventureId, action, key) {
  if (typeof key !== 'string' || key.length === 0) return key;
  // Encode every component so client text cannot inject separators or collide
  // with internal suffixes such as the sale COGS entry's `:cogs` suffix.
  return [actor.id, ventureId, action, key].map((part) => encodeURIComponent(part)).join(':');
}

async function listVentures(env, actor) {
  const db = env.DB;
  if (!db) return null;
  const ventures = await db.all(
    `SELECT id, name, sector, borough, offer, price, unit_cost AS unitCost, operating_costs AS operatingCosts, status
       FROM ventures WHERE season_id = ? ORDER BY created_at, id`,
    [seasonIdOf(env)]
  );
  for (const venture of ventures) {
    const owners = await db.all(
      `SELECT vo.member_id AS memberId, vo.share, m.alias
         FROM venture_owners vo
         LEFT JOIN members m ON m.id = vo.member_id
        WHERE vo.venture_id = ? ORDER BY vo.member_id`,
      [venture.id]
    );
    venture.currentMemberOwner = owners.some((owner) => owner.memberId === actor?.id);
    venture.owners = owners.map((owner) => ({
      memberId: null,
      alias: owner.alias ?? 'member',
      share: owner.share
    }));
    const accounts = await db.all(
      `SELECT a.code, a.category, COALESCE(c.debit_total, 0) AS debit_total,
              COALESCE(c.credit_total, 0) AS credit_total
         FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
        WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ?`,
      [seasonIdOf(env), venture.id]
    );
    const byCode = new Map(accounts.map((account) => [account.code, account]));
    const balance = (code) => {
      const account = byCode.get(code);
      return account ? signedBalance(account.category, account.debit_total, account.credit_total) : 0;
    };
    venture.cash = balance('cash');
    venture.inventory = balance('inventory');
    venture.revenue = balance('revenue');
    venture.expenses = ['cogs', 'operating-expenses', 'rent-expenses', 'tax-expenses', 'wage-expenses']
      .reduce((sum, code) => sum + balance(code), 0);
    venture.margin = venture.revenue - venture.expenses;
    venture.contributedCapital = balance('contributed-capital');
    venture.lowCash = venture.cash <= 0;
  }
  const privacyContext = await loadPrivacyContext(db, seasonIdOf(env));
  return sanitizeClubValue(ventures, privacyContext);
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
    `SELECT a.id AS account_id, a.code, a.category, a.statement_group AS statement_group,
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
    statementGroup: row.statement_group,
    balance: signedBalance(row.category, row.debit_total, row.credit_total)
  }));
  const availableCash = accounts
    .filter((account) => account.category === 'asset' && (account.code === 'member-cash' || account.statementGroup === 'cash'))
    .reduce((sum, account) => sum + account.balance, 0);
  return { ownerId, availableCash, accounts };
}

// Converts an auth/admin service result ({status, body, cookie?}) into a
// Response, forwarding Set-Cookie when the service issued one.
function serviceResponse(result) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (result.cookie) headers['set-cookie'] = result.cookie;
  return new Response(JSON.stringify(result.body), { status: result.status, headers });
}

// Public + session auth routes. These are handled BEFORE the actor gate so
// that login/register/verify/recover work without an existing session.
// Each service enforces its own session requirements (logout/me/change).
async function handleAuthRoute(request, env, path) {
  const db = env.DB;
  if (!db) return json({ error: 'database_unavailable' }, 503);
  try {
    if (path === '/api/sandbox/auth/register' && request.method === 'POST') {
      return serviceResponse(await authService.register({ db, env, body: await readJsonBody(request), request }));
    }
    if (path === '/api/sandbox/auth/verify-email' && request.method === 'POST') {
      return serviceResponse(await authService.verifyEmail({ db, env, body: await readJsonBody(request) }));
    }
    if (path === '/api/sandbox/auth/resend-verification' && request.method === 'POST') {
      return serviceResponse(await authService.resendVerification({ db, env, body: await readJsonBody(request), request }));
    }
    if (path === '/api/sandbox/auth/login' && request.method === 'POST') {
      return serviceResponse(await authService.login({ db, env, body: await readJsonBody(request), request }));
    }
    if (path === '/api/sandbox/auth/logout' && request.method === 'POST') {
      return serviceResponse(await authService.logout({ db, env, request }));
    }
    if (path === '/api/sandbox/auth/me' && request.method === 'GET') {
      return serviceResponse(await authService.me({ db, env, request }));
    }
    if (path === '/api/sandbox/auth/change-password' && request.method === 'POST') {
      return serviceResponse(await authService.changePassword({ db, env, body: await readJsonBody(request), request }));
    }
    if (path === '/api/sandbox/auth/forgot-password' && request.method === 'POST') {
      return serviceResponse(await authService.forgotPassword({ db, env, body: await readJsonBody(request), request }));
    }
    if (path === '/api/sandbox/auth/reset-password' && request.method === 'POST') {
      return serviceResponse(await authService.resetPassword({ db, env, body: await readJsonBody(request), request }));
    }
    return null;
  } catch (error) {
    if (error?.status === 413) return json({ error: 'payload_too_large' }, 413);
    if (error?.status === 400) return json({ error: 'invalid_json' }, 400);
    throw error;
  }
}

async function handleOnboardingRoute(request, env, actor, path) {
  try {
    if (path === '/api/sandbox/onboarding' && request.method === 'GET') {
      return json(await getOnboarding({ db: env.DB, env, actor }));
    }
    if (path === '/api/sandbox/onboarding/alias-path' && request.method === 'POST') {
      const body = await readJsonBody(request);
      return json(await completeAliasPath({
        db: env.DB, env, actor, alias: body.alias, path: body.path
      }), 200);
    }
    if (path === '/api/sandbox/onboarding/starting-allocation' && request.method === 'POST') {
      return json(await completeStartingAllocation({ db: env.DB, env, actor }));
    }
    if (path === '/api/sandbox/onboarding/day-review' && request.method === 'POST') {
      return json(await completeDayReview({ db: env.DB, env, actor }));
    }
    return null;
  } catch (error) {
    if (error?.status === 403 || /active club membership|season is not active/.test(error?.message ?? '')) {
      return json(FORBIDDEN, 403);
    }
    if (error?.message === 'insufficient_treasury_funds') return json({ error: error.message }, 409);
    if (error instanceof RangeError || error instanceof TypeError || /first|locked|not_configured|no_active/.test(error?.message ?? '')) {
      return json({ error: error.message ?? 'validation_failed' }, 400);
    }
    throw error;
  }
}

export async function handleSandboxApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  const originError = validateStateChangingRequest(request, env);
  if (originError) return json({ error: originError }, 403);

  if (path.startsWith('/api/sandbox/auth/')) {
    const response = await handleAuthRoute(request, env, path);
    if (response) return response;
    return json({ error: 'not_found' }, 404);
  }

  const actor = await resolveActor(request, env);
  if (!actor) return json({ error: 'authentication_required' }, 401);

  // Suspended members keep only their own auth/me + logout; everything else
  // is denied server-side.
  if (isSuspended(actor) && path !== '/api/sandbox/me') {
    return json({ error: 'account_suspended' }, 403);
  }

  if (path.startsWith('/api/sandbox/onboarding')) {
    const response = await handleOnboardingRoute(request, env, actor, path);
    if (response) return response;
  }

  // Administrator account management. Every route here is guarded by a
  // server-side role check (canAdminister) and every mutation is audited.
  if (path.startsWith('/api/sandbox/admin/')) {
    if (!canAdminister(actor)) return json(FORBIDDEN, 403);
    const db = env.DB;
    if (!db) return json({ error: 'database_unavailable' }, 503);
    if (path === '/api/sandbox/admin/members' && request.method === 'GET') {
      return serviceResponse(await adminService.listMembers({ db, env, actor, query: url.searchParams.get('q') ?? '' }));
    }
    if (path === '/api/sandbox/admin/audit' && request.method === 'GET') {
      return serviceResponse(await adminService.listAuditEvents({ db, env, actor }));
    }
    const adminMember = path.match(/^\/api\/sandbox\/admin\/members\/([^/]+)\/(suspend|reactivate|role|password-reset)$/);
    if (adminMember && request.method === 'POST') {
      const [, memberId, action] = adminMember;
      const body = action === 'role' ? await readJsonBody(request) : {};
      if (action === 'suspend') return serviceResponse(await adminService.suspendMember({ db, env, actor, memberId }));
      if (action === 'reactivate') return serviceResponse(await adminService.reactivateMember({ db, env, actor, memberId }));
      if (action === 'role') return serviceResponse(await adminService.setRole({ db, env, actor, memberId, body }));
      return serviceResponse(await adminService.initiatePasswordReset({ db, env, actor, memberId }));
    }
    return json({ error: 'not_found' }, 404);
  }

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
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to))) ||
        (from && to && Date.parse(from) > Date.parse(to))) {
      return json({ error: 'invalid_period' }, 400);
    }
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
    // statement projections can classify cash flow by counterparty. Privacy:
    // lines belonging to OTHER members are pseudonymized (opaque account
    // label + alias, no internal member/account ids); the owner's own lines
    // keep their ids. Debit/credit/category/statementGroup are preserved so
    // financial statements stay accurate without exposing personal data.
    const rawLines = await db.all(
      `SELECT je.id AS entryId, je.memo, je.occurred_at AS occurredAt,
              jl.account_id AS accountId, jl.description, jl.debit, jl.credit,
              a.category, a.statement_group AS statementGroup,
              a.owner_type AS ownerType, a.owner_id AS ownerId,
              m.alias AS ownerAlias
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id
         LEFT JOIN members m ON m.id = a.owner_id AND a.owner_type = 'member'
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
    const ownerAccountIds = accounts.map((account) => account.accountId);
    // Compute statements on the server from the authoritative raw lines
    // before applying the privacy projection. The browser receives totals,
    // not an editable balance or a client-authored statement.
    const statements = buildStatements({
      journalLines: rawLines,
      ownerAccountIds,
      period: from || to ? { from, to } : null
    });
    const privacyContext = await loadPrivacyContext(db, seasonId);
    const lines = pseudonymizeLedgerLines(rawLines, owner, privacyContext);
    return json({
      ownerId: owner,
      period: { from, to },
      ownerAccountIds,
      accounts,
      statements,
      lines
    });
  }

  if (path === '/api/sandbox/economy/pulse' && request.method === 'GET') {
    if (!canViewAggregate(actor)) return json(FORBIDDEN, 403);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to))) ||
        (from && to && Date.parse(from) > Date.parse(to))) {
      return json({ error: 'invalid_period' }, 400);
    }
    const pulse = await getEconomyPulse(env, { from, to });
    if (!pulse) return json({ error: 'database_unavailable' }, 503);
    return json(pulse);
  }

  if (path === '/api/sandbox/economy/status' && request.method === 'GET') {
    if (!canViewAggregate(actor)) return json(FORBIDDEN, 403);
    const status = await getEconomyStatus(env);
    if (!status) return json({ error: 'database_unavailable' }, 503);
    return json(status);
  }

  if (path === '/api/sandbox/ventures' && request.method === 'GET') {
    const ventures = await listVentures(env, actor);
    if (!ventures) return json({ error: 'database_unavailable' }, 503);
    return json({ ventures });
  }

  if (path === '/api/sandbox/ventures' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await createVenture({
        db: env.DB,
        actor,
        input: { ...body, seasonId: seasonIdOf(env) }
      });
      return json(result, 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const ventureAction = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/(sales|equity|distributions|restock|expenses)$/);
  if (ventureAction && request.method === 'POST') {
    const [, ventureId, action] = ventureAction;
    try {
      const body = await readJsonBody(request);
      const common = {
        db: env.DB,
        actor,
        ventureId,
        seasonId: seasonIdOf(env),
        idempotencyKey: scopedIdempotencyKey(actor, ventureId, action, body.idempotencyKey),
        legacyIdempotencyKey: body.idempotencyKey
      };
      let result;
      if (action === 'sales') {
        result = await recordSale({ ...common, quantity: body.quantity });
      } else if (action === 'equity') {
        result = await recordEquityContribution({
          ...common,
          amount: body.amount,
          ownershipShare: body.ownershipShare
        });
      } else if (action === 'restock') {
        result = await recordRestock({ ...common, amount: body.amount });
      } else if (action === 'expenses') {
        result = await recordOperatingExpense({
          ...common,
          amount: body.amount,
          category: body.category,
          memo: body.memo
        });
      } else {
        result = await recordDistribution({ ...common, amount: body.amount });
      }
      if (result?.status === 'idempotency_conflict') {
        return json({ error: 'idempotency_conflict' }, 409);
      }
      if (action === 'distributions' && result?.payouts) {
        const privacyContext = await loadPrivacyContext(env.DB, seasonIdOf(env));
        result = sanitizeClubValue({
          ...result,
          payouts: result.payouts.map((payout) => ({
            ...payout,
            memberId: null,
            alias: privacyContext.memberAliases.get(payout.memberId) ?? 'member'
          }))
        }, privacyContext);
      }
      return json(result);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/research/notes' && request.method === 'GET') {
    const db = env.DB;
    if (!db) return json({ error: 'database_unavailable' }, 503);
    return json({ notes: await listCaseNotes(db, seasonIdOf(env)) });
  }

  if (path === '/api/sandbox/research/notes' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const db = env.DB;
      if (!db) return json({ error: 'database_unavailable' }, 503);
      const result = await saveCaseNote({
        db,
        env,
        authorId: actor.id,
        seasonId: seasonIdOf(env),
        template: body.template,
        period: body.period ?? null,
        references: body.references,
        body: body.body
      });
      return json(result, 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const commentMatch = path.match(/^\/api\/sandbox\/research\/notes\/([^/]+)\/comments$/);
  if (commentMatch && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const db = env.DB;
      if (!db) return json({ error: 'database_unavailable' }, 503);
      const result = await addComment({
        db,
        noteId: commentMatch[1],
        authorId: actor.id,
        seasonId: seasonIdOf(env),
        body: body.body
      });
      return json(result, 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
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
    if (path === '/api/sandbox/steward/policies' && request.method === 'GET') {
      const db = env.DB;
      if (!db) return json({ error: 'database_unavailable' }, 503);
      try {
        const policies = await listEconomyPolicies(db, seasonIdOf(env));
        return json({
          policies: policies.map(({ configJson, ...policy }) => ({
            ...policy,
            config: parsePolicyConfig(configJson)
          }))
        });
      } catch {
        return json({ error: 'invalid_policy_configuration' }, 500);
      }
    }
    if (path === '/api/sandbox/steward/audit' && request.method === 'GET') {
      const db = env.DB;
      if (!db) return json({ error: 'database_unavailable' }, 503);
      return json({ actions: await listStewardActions(db, seasonIdOf(env)) });
    }
    // Sensitive season reset/close, treasury policy actions, and
    // approval-dependent operations stay disabled until the owner approves
    // the approval matrix.
    return json(DISABLED, 403);
  }

  return json({ error: 'not_found' }, 404);
}
