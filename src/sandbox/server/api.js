// Sandbox private API: routes /api/sandbox/* through the identity boundary and
// authorization checks. All reads are served from the D1-shaped db port
// (env.DB); the browser never talks to the database directly.
//
// Fail-closed behavior:
//   - missing/invalid identity            -> 401, no data disclosed
//   - no active membership in the resolved season -> 403, no data disclosed
//   - suspended membership                -> 403 (only /api/sandbox/me allowed)
//   - cross-member or non-steward steward reads -> 403, no data disclosed
//   - sensitive live operations           -> 403 operation_disabled_pending_owner_approval
//   - unknown routes                      -> 404
//
// Season resolution is consistent per request: env.SANDBOX_SEASON_ID when set,
// otherwise the database's active season. Role and membership status always
// come from the database membership row, never from client-controlled data.

import {
  canAccessStewardRoom,
  canAdminister,
  canViewAggregate,
  resolveSeasonId
} from './authorization.js';
import { loadPrivacyContext, pseudonymizeLedgerLines, sanitizeClubValue } from './privacy.js';
import * as authService from './auth-service.js';
import * as adminService from './admin-service.js';
import {
  listMemberCashRequests,
  requestMemberCash,
  reviewMemberCashRequest,
  transferMemberFunds
} from './banking-service.js';
import { applyForVenture, listVentureApplications, reviewVentureApplication } from './business-service.js';
import {
  getVentureManagement,
  getVentureReputation,
  listInvestmentOptions,
  listVentureEmployees,
  purchaseVentureInvestment,
  upsertVentureEmployee,
  updateVentureTerms
} from './business-operations-service.js';
import {
  getVentureClosure,
  getVentureQuarterlyReport,
  listOwnershipTransfers,
  listStewardQuarterlyReports,
  requestOwnershipTransfer,
  requestVentureClosure,
  reviewOwnershipTransfer,
  reviewVentureClosure
} from './business-governance-service.js';
import {
  applyForLoan,
  listLoans,
  makeLoanPayment,
  requestLoanAdjustment,
  requestRefinancing,
  reviewLoanApplication,
  reviewLoanAdjustment
} from './loan-service.js';
import {
  assessLearning,
  createLearningReflection,
  getResidentAssignment,
  listLearningRecords
} from './resident-service.js';
import { importSchoolCalendar, listSchoolCalendar } from './calendar-service.js';
import { resolveActor } from './identity.js';
import { resolveEconomicSubject } from './economic-subject-service.js';
import { joinSchool, rotateSchoolCode, selectSchool, resolveRequestedSchool } from './school-service.js';
import { validateStateChangingRequest } from './request-security.js';
import { getEconomyPulse, getEconomyStatus } from './pulse.js';
import { getMoneyScale } from './money-scale.js';
import { buildStatements } from '../domain/statements.js';
import { reputationFromEvents, ventureCapacity } from '../domain/business-demand.js';
import { orbInputToStorage } from '../domain/money-conversion.js';
import { createEconomyPolicy, listEconomyPolicies } from './policy.js';
import { postOrbSupplyAdjustment } from './supply.js';
import { getMonetaryPolicyStatus } from './monetary-service.js';
import { listNotifications, markNotificationRead } from './notification-service.js';
import {
  contributeToSavingsGoal,
  createSavingsGoal,
  listSavings,
  moveSavingsFunds
} from './savings-service.js';
import {
  executePersonalTrade,
  getPersonalPortfolio
} from './portfolio-service.js';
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
  acceptOwnershipGrant,
  recordDistribution,
  recordOperatingExpense,
  recordRestock,
  recordSale,
  rejectOwnershipGrant,
  requestOwnershipGrant
} from './venture-service.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

function currentQuarterKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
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
async function readJsonBodyWithScale(request, scale = 1) {
  const text = await request.text();
  if (text.length > 16 * 1024) {
    const error = new Error('payload_too_large');
    error.status = 413;
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const error = new Error('invalid_json');
    error.status = 400;
    error.code = 'invalid_json';
    throw error;
  }
  try {
    // This is the only request-money conversion boundary. The browser sends
    // decimal Orbs and the server converts them to the season's storage units.
    return orbInputToStorage(parsed, scale);
  } catch (cause) {
    const error = new Error(cause?.message ?? 'validation_failed');
    error.status = 400;
    error.code = 'validation_failed';
    throw error;
  }
}

function withMoneyScale(body, moneyScale) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  return { ...body, moneyScale };
}

function ventureErrorResponse(error) {
  if (error?.code === 'insufficient_funds' || /insufficient_funds/.test(error?.message ?? '')) {
    return json({ error: 'insufficient_funds' }, 409);
  }
  if (['invalid_employee', 'employee_already_active', 'venture_not_active', 'invalid_buyer', 'buyer_already_owner',
    'invalid_transfer_share', 'ownership_changed_after_request', 'closure_obligations_open',
    'closure_already_exists', 'closure_already_rejected', 'transfer_already_rejected',
    'borrowing_limit_exceeded', 'repayment_unaffordable', 'loan_not_open', 'application_already_rejected',
    'refinance_already_requested', 'refinance_terms_changed', 'adjustment_already_rejected',
    'deposit_limit_exceeded', 'cash_request_already_rejected', 'goal_target_exceeded', 'goal_funds_protected',
    'insufficient_position', 'calendar_dates_must_be_future',
    'academic_period_required', 'academic_period_bounds_required', 'academic_period_date_mismatch',
    'academic_period_conflict', 'academic_calendar_exhausted', 'school_calendar_required',
    'school_calendar_incomplete', 'school_tenant_required', 'assignment_limit_reached'].includes(error?.code)) {
    return json({ error: error.code }, error.status ?? 409);
  }
  if (error?.code === 'insufficient_cash') return json({ error: 'insufficient_cash' }, 409);
  if (error?.code === 'business_limit_reached') return json({ error: 'business_limit_reached' }, 409);
  if (error?.code === 'schema_not_available') return json({ error: 'schema_not_available' }, 503);
  if (error?.code === 'application_already_rejected') return json({ error: 'application_already_rejected' }, 409);
  if (error?.status === 413) return json({ error: 'payload_too_large' }, 413);
  if (error?.status === 400) {
    return json({ error: error.code === 'invalid_json' ? 'invalid_json' : 'validation_failed' }, 400);
  }
  if (error?.status === 409 || error?.message === 'idempotency_conflict') {
    return json({ error: 'idempotency_conflict' }, 409);
  }
  if (/ownership shares cannot exceed 100/.test(error?.message ?? '')) {
    return json({ error: 'ownership_cap_exceeded' }, 409);
  }
  if (/insufficient_funds/.test(error?.message ?? '')) {
    return json({ error: 'insufficient_funds' }, 409);
  }
  if (/UNIQUE constraint failed: journal_entries\.reverses_entry_id/.test(error?.message ?? '')) {
    return json({ error: 'already_reversed' }, 409);
  }
  if (/UNIQUE constraint failed/.test(error?.message ?? '')) {
    return json({ error: 'idempotency_conflict' }, 409);
  }
  if (error instanceof RangeError || error instanceof TypeError) {
    return json({ error: 'validation_failed' }, 400);
  }
  const message = error?.message ?? '';
  if (/Unknown venture|Unknown note|Unknown transaction|Unknown ownership grant|Unknown ownership transfer|Unknown venture closure|Unknown loan application|Unknown loan adjustment|Unknown member cash request|Unknown notification|Unknown savings goal|Unknown loan|Unknown resident|Unknown academic period|Unknown market quote/.test(message)) {
    return json({ error: 'not_found' }, 404);
  }
  if (/grant_venture_mismatch/.test(message)) return json({ error: 'grant_venture_mismatch' }, 404);
  if (/grant_already_rejected/.test(message)) return json({ error: 'grant_already_rejected' }, 409);
  if (/grant_already_accepted/.test(message)) return json({ error: 'grant_already_accepted' }, 409);
  if (/grant_already_accepted_by_owner/.test(message)) return json({ error: 'grant_already_accepted_by_owner' }, 409);
  if (/already a recorded venture owner/.test(message)) return json({ error: 'already_owner' }, 409);
  if (/ownership grant schema not available|venture creation request schema not available/.test(message)) {
    return json({ error: 'schema_not_available' }, 503);
  }
  if (/\bowners\b|forbidden|active club member/i.test(message)) return json(FORBIDDEN, 403);
  if (/not active/.test(message)) return json({ error: 'venture_not_active' }, 400);
  if (/Insufficient venture inventory/.test(message)) return json({ error: 'insufficient_inventory' }, 400);
  if (/Insufficient member cash|Insufficient venture cash for investment/.test(message)) return json({ error: 'insufficient_cash' }, 409);
  if (/market sale schema not available/.test(message)) return json({ error: 'schema_not_available' }, 503);
  return json({ error: 'request_failed' }, 500);
}

function scopedIdempotencyKey(actor, ventureId, action, key) {
  if (typeof key !== 'string' || key.length === 0) return key;
  // Encode every component so client text cannot inject separators or collide
  // with internal suffixes such as the sale COGS entry's `:cogs` suffix.
  return [actor.id, ventureId, action, key].map((part) => encodeURIComponent(part)).join(':');
}

async function apiTableExists(db, table) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]));
}

async function listVentures(env, actor, seasonId) {
  const db = env.DB;
  if (!db) return null;
  const ventures = await db.all(
    `SELECT id, name, sector, borough, offer, price, unit_cost AS unitCost, operating_costs AS operatingCosts, status
       FROM ventures WHERE season_id = ? ORDER BY created_at, id`,
    [seasonId]
  );
  const privacyContext = await loadPrivacyContext(db, seasonId);
  const hasGrantsTable = Boolean(
    await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ownership_grants'")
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

    // Pending grants are visible to current owners (for consent) and to the
    // grantee (for their own request status). Other members receive no grant
    // participant projection. Grant IDs are opaque server-generated values;
    // aliases, never raw member IDs, identify participants.
    venture.pendingGrants = [];
    venture.currentMemberGrantee = false;
    if (hasGrantsTable && actor?.id) {
      const grants = await db.all(
        `SELECT g.id, g.grantee_id, g.amount, g.requested_share, g.created_at
           FROM ownership_grants g
          WHERE g.venture_id = ?
            AND NOT EXISTS (SELECT 1 FROM ownership_grant_outcomes o WHERE o.grant_id = g.id)
            AND NOT EXISTS (
              SELECT 1 FROM ownership_grant_consents c
               WHERE c.grant_id = g.id AND c.decision = 'rejected'
            )
            AND (
              g.grantee_id = ?
              OR EXISTS (
                SELECT 1 FROM venture_owners vo
                 WHERE vo.venture_id = g.venture_id AND vo.member_id = ?
              )
            )
          ORDER BY g.created_at, g.id`,
        [venture.id, actor.id, actor.id]
      );
      for (const grant of grants) {
        const consents = await db.all(
          'SELECT owner_id, decision FROM ownership_grant_consents WHERE grant_id = ?',
          [grant.id]
        );
        const acceptedFrom = new Set(
          consents.filter((c) => c.decision === 'accepted').map((c) => c.owner_id)
        );
        const ownerIds = owners.map((o) => o.memberId);
        const isGrantee = grant.grantee_id === actor.id;
        venture.currentMemberGrantee ||= isGrantee;
        venture.pendingGrants.push({
          id: grant.id,
          granteeAlias: privacyContext.memberAliases.get(grant.grantee_id) ?? 'member',
          amount: grant.amount,
          requestedShare: grant.requested_share,
          createdAt: grant.created_at,
          consentsReceived: ownerIds.filter((id) => acceptedFrom.has(id)).length,
          consentsRequired: ownerIds.length,
          currentMemberConsented: acceptedFrom.has(actor.id),
          canRespond: venture.currentMemberOwner && !acceptedFrom.has(actor.id)
        });
      }
    }

    const accounts = await db.all(
      `SELECT a.code, a.category, COALESCE(c.debit_total, 0) AS debit_total,
              COALESCE(c.credit_total, 0) AS credit_total
         FROM accounts a LEFT JOIN balance_cache c ON c.account_id = a.id
        WHERE a.season_id = ? AND a.owner_type = 'venture' AND a.owner_id = ?`,
      [seasonId, venture.id]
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

    const leadership = ['steward', 'teacher', 'admin'].includes(actor?.role);
    venture.canViewPrivate = venture.currentMemberOwner || leadership;
    venture.canOperate = venture.currentMemberOwner && venture.status === 'active';
    let reputationEvents = [];
    let purchases = [];
    let employeeCount = 0;
    if (await apiTableExists(db, 'venture_reputation_events')) {
      reputationEvents = await db.all('SELECT delta FROM venture_reputation_events WHERE venture_id = ?', [venture.id]);
    }
    if (await apiTableExists(db, 'venture_investment_purchases')) {
      purchases = await db.all('SELECT capacity_delta FROM venture_investment_purchases WHERE venture_id = ?', [venture.id]);
    }
    if (await apiTableExists(db, 'venture_employees')) {
      employeeCount = (await db.get('SELECT COUNT(*) AS n FROM venture_employees WHERE venture_id = ? AND active = 1', [venture.id]))?.n ?? 0;
    }
    venture.reputation = reputationFromEvents(reputationEvents);
    venture.employeeCount = employeeCount;
    venture.capacity = ventureCapacity(purchases);
    if (!venture.canViewPrivate) {
      for (const field of ['unitCost', 'operatingCosts', 'cash', 'inventory', 'revenue', 'expenses', 'margin', 'contributedCapital', 'lowCash']) {
        delete venture[field];
      }
    }
  }
  return sanitizeClubValue(ventures, privacyContext);
}

// Signed balance from a category's normal side: assets/expenses are
// debit-positive; liabilities/equity/revenue are credit-positive.
function signedBalance(category, debitTotal, creditTotal) {
  const debit = debitTotal ?? 0;
  const credit = creditTotal ?? 0;
  return category === 'asset' || category === 'expense' ? debit - credit : credit - debit;
}

async function getOwnerFinances(env, ownerId, seasonId, subject = null) {
  const db = env.DB;
  if (!db) return null;
  const rows = await db.all(
    `SELECT a.id AS account_id, a.code, a.category, a.statement_group AS statement_group,
            COALESCE(c.debit_total, 0) AS debit_total,
            COALESCE(c.credit_total, 0) AS credit_total
       FROM accounts a
       LEFT JOIN balance_cache c ON c.account_id = a.id
      WHERE a.season_id = ? AND a.owner_type = 'member' AND a.owner_id = ?`,
    [seasonId, ownerId]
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
  const assets = accounts
    .filter((account) => account.category === 'asset')
    .reduce((sum, account) => sum + account.balance, 0);
  // Keep the category check explicit: liability balances use their normal
  // credit-positive sign, so net worth is assets minus liabilities.
  const liabilityTotal = accounts
    .filter((account) => account.category === 'liability')
    .reduce((sum, account) => sum + account.balance, 0);
  return { ownerId, subjectResidentId: subject?.subjectResidentId ?? null, availableCash, netWorth: assets - liabilityTotal, accounts, moneyScale: await getMoneyScale(db, seasonId) };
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
      return serviceResponse(await authService.register({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    if (path === '/api/sandbox/auth/verify-email' && request.method === 'POST') {
      return serviceResponse(await authService.verifyEmail({ db, env, body: await readJsonBodyWithScale(request) }));
    }
    if (path === '/api/sandbox/auth/resend-verification' && request.method === 'POST') {
      return serviceResponse(await authService.resendVerification({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    if (path === '/api/sandbox/auth/login' && request.method === 'POST') {
      return serviceResponse(await authService.login({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    if (path === '/api/sandbox/auth/logout' && request.method === 'POST') {
      return serviceResponse(await authService.logout({ db, env, request }));
    }
    if (path === '/api/sandbox/auth/me' && request.method === 'GET') {
      return serviceResponse(await authService.me({ db, env, request }));
    }
    if (path === '/api/sandbox/auth/change-password' && request.method === 'POST') {
      return serviceResponse(await authService.changePassword({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    if (path === '/api/sandbox/auth/forgot-password' && request.method === 'POST') {
      return serviceResponse(await authService.forgotPassword({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    if (path === '/api/sandbox/auth/reset-password' && request.method === 'POST') {
      return serviceResponse(await authService.resetPassword({ db, env, body: await readJsonBodyWithScale(request), request }));
    }
    return null;
  } catch (error) {
    if (error?.status === 413) return json({ error: 'payload_too_large' }, 413);
    if (error?.status === 400) {
    return json({ error: error.code === 'invalid_json' ? 'invalid_json' : 'validation_failed' }, 400);
  }
    throw error;
  }
}

async function hasRequiredOnboarding(db, seasonId, memberId) {
  const table = await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'onboarding_progress'");
  // Databases before migration 0010 predate the onboarding feature. Once the
  // schema exists, a missing or incomplete row is never treated as complete.
  if (!table) return true;
  const progress = await db.get(
    'SELECT alias_path_completed_at, starting_allocation_completed_at, day_review_completed_at FROM onboarding_progress WHERE season_id = ? AND member_id = ?',
    [seasonId, memberId]
  );
  return Boolean(
    progress?.alias_path_completed_at &&
    progress?.starting_allocation_completed_at &&
    progress?.day_review_completed_at
  );
}

async function handleOnboardingRoute(request, env, actor, path) {
  try {
    if (path === '/api/sandbox/onboarding' && request.method === 'GET') {
      return json(await getOnboarding({ db: env.DB, env, actor }));
    }
    if (path === '/api/sandbox/onboarding/alias-path' && request.method === 'POST') {
      const body = await readJsonBodyWithScale(request, env.MONEY_SCALE ?? 1);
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

async function handleSandboxApiRoutes(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  let requestMoneyScale = 1;
  const readJsonBody = (request) => readJsonBodyWithScale(request, requestMoneyScale);

  const originError = validateStateChangingRequest(request, env);
  if (originError) return json({ error: originError }, 403);

  if (path.startsWith('/api/sandbox/auth/') && !['/api/sandbox/auth/join-school', '/api/sandbox/auth/select-school'].includes(path)) {
    const response = await handleAuthRoute(request, env, path);
    if (response) return response;
    return json({ error: 'not_found' }, 404);
  }

  const db = env.DB;
  if (!db) return json({ error: 'database_unavailable' }, 503);

  const actor = await resolveActor(request, env);
  if (!actor) return json({ error: 'authentication_required' }, 401);

  if (['/api/sandbox/auth/join-school', '/api/sandbox/auth/select-school'].includes(path)) {
    if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
    try {
      const body = await readJsonBody(request);
      const result = path === '/api/sandbox/auth/join-school'
        ? await joinSchool({ db, actor, body, request, env })
        : await selectSchool({ db, actor, body, request, env });
      return json(result);
    } catch (error) {
      if (error?.status && error?.code) {
        return json({
          error: error.code,
          ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {})
        }, error.status);
      }
      if (error instanceof RangeError || error instanceof TypeError) {
        return json({ error: 'validation_failed' }, 400);
      }
      throw error;
    }
  }

  // An optional school-code header selects a school explicitly. It never
  // bypasses the membership check below. Otherwise retain the existing
  // session/configuration resolution for backward compatibility.
  let requestedSchool = null;
  try {
    requestedSchool = await resolveRequestedSchool(db, request);
  } catch (error) {
    if (error?.status && error?.code) return json({ error: error.code }, error.status);
    throw error;
  }
  const seasonId = requestedSchool?.id ?? actor.seasonId ?? (actor.synthetic ? await resolveSeasonId(db, env) : null);
  if (!seasonId) {
    if (path === '/api/sandbox/me') {
      return json({
        id: actor.id,
        alias: actor.alias,
        role: actor.role ?? null,
        synthetic: actor.synthetic === true,
        membershipStatus: actor.membershipStatus ?? 'none',
        seasonId: null,
        moneyScale: actor.moneyScale ?? 1,
        memberships: actor.memberships ?? []
      });
    }
    const hasMemberships = Array.isArray(actor.memberships) && actor.memberships.length > 0;
    return json(
      { error: hasMemberships ? 'school_selection_required' : 'no_membership' },
      hasMemberships ? 409 : 403
    );
  }

  const moneyScale = await getMoneyScale(db, seasonId);
  requestMoneyScale = moneyScale;

  // Keep downstream services on the same tenant and money scale as this
  // request. Onboarding, pulse, and admin services must not resolve a
  // different active season while handling a school-selected request.
  env = { ...env, SANDBOX_SEASON_ID: seasonId, MONEY_SCALE: moneyScale };

  // Load the actor's membership in the resolved season from the database.
  // Role and status come from this row — never from client-controlled actor
  // fields (which synthetic identities or forged requests could influence).
  const membership = await db.get(
    'SELECT * FROM memberships WHERE member_id = ? AND season_id = ?',
    [actor.id, seasonId]
  );
  if (membership?.school_id) {
    const membershipSeason = await db.get('SELECT * FROM seasons WHERE id = ?', [seasonId]);
    if (!membershipSeason || (membershipSeason.school_id && membershipSeason.school_id !== membership.school_id)) {
      return json(FORBIDDEN, 403);
    }
  }

  // /api/sandbox/me stays available to any authenticated identity so members
  // can check their own status. Every other route requires an active
  // membership in the resolved season; non-members and cross-season members
  // receive a non-revealing 403.
  if (path !== '/api/sandbox/me') {
    if (!membership) return json(FORBIDDEN, 403);
    if (membership.status === 'suspended') return json({ error: 'account_suspended' }, 403);
  }

  // Authoritative actor: role/status/season come from the database
  // membership. Falls back to the resolved actor only for /api/sandbox/me
  // when no membership row exists.
  const authActor = membership
    ? { ...actor, role: membership.role, membershipStatus: membership.status, seasonId, moneyScale }
    : { ...actor, moneyScale };

  const isOnboardingRoute = path.startsWith('/api/sandbox/onboarding');
  const isAdministrativeRoute = path.startsWith('/api/sandbox/admin/');
  if (!authActor.synthetic && !isOnboardingRoute && !isAdministrativeRoute && path !== '/api/sandbox/me') {
    if (!await hasRequiredOnboarding(db, seasonId, actor.id)) {
      return json({ error: 'onboarding_incomplete' }, 403);
    }
  }

  if (path.startsWith('/api/sandbox/onboarding')) {
    const response = await handleOnboardingRoute(request, env, authActor, path);
    if (response) return response;
  }

  // Administrator account management. Every route here is guarded by a
  // server-side role check (canAdminister) and every mutation is audited.
  if (path.startsWith('/api/sandbox/admin/')) {
    if (!canAdminister(authActor)) return json(FORBIDDEN, 403);
    if (path === '/api/sandbox/admin/members' && request.method === 'GET') {
      return serviceResponse(await adminService.listMembers({ db, env, actor: authActor, query: url.searchParams.get('q') ?? '' }));
    }
    if (path === '/api/sandbox/admin/audit' && request.method === 'GET') {
      return serviceResponse(await adminService.listAuditEvents({ db, env, actor: authActor }));
    }
    const adminMember = path.match(/^\/api\/sandbox\/admin\/members\/([^/]+)\/(suspend|reactivate|role|password-reset)$/);
    if (adminMember && request.method === 'POST') {
      const [, memberId, action] = adminMember;
      const body = action === 'role' ? await readJsonBody(request) : {};
      if (action === 'suspend') return serviceResponse(await adminService.suspendMember({ db, env, actor: authActor, memberId }));
      if (action === 'reactivate') return serviceResponse(await adminService.reactivateMember({ db, env, actor: authActor, memberId }));
      if (action === 'role') return serviceResponse(await adminService.setRole({ db, env, actor: authActor, memberId, body }));
      return serviceResponse(await adminService.initiatePasswordReset({ db, env, actor: authActor, memberId }));
    }
    return json({ error: 'not_found' }, 404);
  }

  if (path === '/api/sandbox/me' && request.method === 'GET') {
    return json({
      id: authActor.id,
      alias: authActor.alias,
      role: authActor.role,
      synthetic: authActor.synthetic === true,
      membershipStatus: authActor.membershipStatus ?? 'none',
      seasonId: authActor.seasonId ?? null,
      moneyScale: authActor.moneyScale ?? 1,
      memberships: authActor.memberships ?? []
    });
  }

  if (path === '/api/sandbox/notifications' && request.method === 'GET') {
    try {
      return json(await listNotifications({ db, actor: authActor, seasonId }));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const notificationReadRoute = path.match(/^\/api\/sandbox\/notifications\/([^/]+)\/read$/);
  if (notificationReadRoute && request.method === 'POST') {
    try {
      return json(await markNotificationRead({
        db, actor: authActor, seasonId, notificationId: notificationReadRoute[1]
      }));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/residents/assignment' && request.method === 'GET') {
    try {
      const assignment = await getResidentAssignment({
        db, actor: authActor, seasonId, includeHistory: url.searchParams.get('history') === '1'
      });
      return json(withMoneyScale({ assignment, moneyScale }, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/residents/learning' && request.method === 'GET') {
    try {
      const records = await listLearningRecords({ db, actor: authActor, seasonId });
      return json({ records, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/residents/learning/reflections' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const record = await createLearningReflection({
        db, env, actor: authActor, seasonId,
        assignmentId: body.assignmentId, explanation: body.explanation
      });
      return json(withMoneyScale({ record, moneyScale }, moneyScale), 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/residents/learning/assessment' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const assessment = await assessLearning({
        db, actor: authActor, seasonId, academicPeriodId: body.academicPeriodId ?? null
      });
      return json({ assessment, moneyScale }, 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/calendar' && request.method === 'GET') {
    try {
      return json(await listSchoolCalendar({ db, actor: authActor, seasonId }));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/calendar' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await importSchoolCalendar({
        db, actor: authActor, seasonId, input: body,
        idempotencyKey: body.idempotencyKey
      });
      return json(result, result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances' && request.method === 'GET') {
    const requestedOwner = url.searchParams.get('owner');
    if (!requestedOwner) return json({ error: 'owner_required' }, 400);
    const subject = await resolveEconomicSubject(env.DB, authActor, seasonId);
    if (!subject) return json({ error: 'resident_assignment_required' }, 409);
    const owner = requestedOwner === 'active' ? subject.ownerId : requestedOwner;
    if (owner !== subject.ownerId) return json(FORBIDDEN, 403);
    const finances = await getOwnerFinances(env, owner, seasonId, subject);
    if (!finances) return json({ error: 'database_unavailable' }, 503);
    return json(finances);
  }

  if (path === '/api/sandbox/finances/savings' && request.method === 'GET') {
    try {
      return json(await listSavings({ db, actor: authActor, seasonId }));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/savings/goals' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await createSavingsGoal({
        db, actor: authActor, seasonId, input: body,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const savingsContributionRoute = path.match(/^\/api\/sandbox\/finances\/savings\/goals\/([^/]+)\/contributions$/);
  if (savingsContributionRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await contributeToSavingsGoal({
        db, actor: authActor, seasonId, goalId: savingsContributionRoute[1], input: body,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/savings/transfer' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await moveSavingsFunds({
        db, actor: authActor, seasonId, direction: body.direction, amount: body.amount,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/portfolio' && request.method === 'GET') {
    try {
      return json(await getPersonalPortfolio({ db, actor: authActor, seasonId }));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/portfolio/trades' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await executePersonalTrade({
        db, actor: authActor, seasonId, input: body,
        idempotencyKey: body.idempotencyKey
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/cash-requests' && request.method === 'GET') {
    try {
      const requests = await listMemberCashRequests({ db, actor: authActor, seasonId });
      return json({ requests, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/cash-requests' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await requestMemberCash({
        db, actor: authActor, seasonId, input: body,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const cashRequestReviewRoute = path.match(/^\/api\/sandbox\/finances\/cash-requests\/([^/]+)\/review$/);
  if (cashRequestReviewRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewMemberCashRequest({
        db, actor: authActor, seasonId, requestId: cashRequestReviewRoute[1],
        decision: body.decision, reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/transfers' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await transferMemberFunds({
        db,
        actor: authActor,
        seasonId,
        fromAccountId: body.fromAccountId,
        toAccountId: body.toAccountId,
        amount: body.amount,
        memo: body.memo,
        idempotencyKey: body.idempotencyKey,
        inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/finances/ledger' && request.method === 'GET') {
    const requestedOwner = url.searchParams.get('owner');
    if (!requestedOwner) return json({ error: 'owner_required' }, 400);
    const subject = await resolveEconomicSubject(db, authActor, seasonId);
    if (!subject) return json({ error: 'resident_assignment_required' }, 409);
    const owner = requestedOwner === 'active' ? subject.ownerId : requestedOwner;
    if (owner !== subject.ownerId) return json(FORBIDDEN, 403);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to))) ||
        (from && to && Date.parse(from) > Date.parse(to))) {
      return json({ error: 'invalid_period' }, 400);
    }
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
    let statements = null;
    let statementError = null;
    try {
      statements = buildStatements({
        journalLines: rawLines,
        ownerAccountIds,
        period: from || to ? { from, to } : null
      });
    } catch (error) {
      if (error?.code !== 'ambiguous_cash_flow_entry') throw error;
      // Keep the authoritative ledger lines available and make the
      // unclassifiable projection explicit instead of inventing a bucket or
      // failing the entire privacy-safe ledger response.
      statementError = { code: error.code, entryId: error.entryId ?? null };
    }
    const privacyContext = await loadPrivacyContext(db, seasonId);
    const lines = pseudonymizeLedgerLines(rawLines, owner, privacyContext);
    return json({
      ownerId: owner,
      subjectResidentId: subject.subjectResidentId,
      period: { from, to },
      ownerAccountIds,
      accounts,
      statements,
      statementError,
      lines,
      moneyScale
    });
  }

  if (path === '/api/sandbox/economy/pulse' && request.method === 'GET') {
    if (!canViewAggregate(authActor)) return json(FORBIDDEN, 403);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to))) ||
        (from && to && Date.parse(from) > Date.parse(to))) {
      return json({ error: 'invalid_period' }, 400);
    }
    const pulse = await getEconomyPulse(env, { from, to, seasonId });
    if (!pulse) return json({ error: 'database_unavailable' }, 503);
    return json(pulse);
  }

  if (path === '/api/sandbox/economy/monetary-policy' && request.method === 'GET') {
    try {
      const status = await getMonetaryPolicyStatus({ db, seasonId });
      return json(withMoneyScale(status, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/economy/status' && request.method === 'GET') {
    if (!canViewAggregate(authActor)) return json(FORBIDDEN, 403);
    const status = await getEconomyStatus(env, seasonId);
    if (!status) return json({ error: 'database_unavailable' }, 503);
    return json(status);
  }

  if (path === '/api/sandbox/loans/applications' && request.method === 'GET') {
    try {
      const loans = await listLoans({ db, actor: authActor, seasonId });
      return json({ loans, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (path === '/api/sandbox/loans/applications' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await applyForLoan({
        db, actor: authActor, seasonId, input: body, idempotencyKey: body.idempotencyKey,
        inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  const loanReviewRoute = path.match(/^\/api\/sandbox\/loans\/applications\/([^/]+)\/review$/);
  if (loanReviewRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewLoanApplication({
        db, actor: authActor, applicationId: loanReviewRoute[1], seasonId,
        decision: body.decision, reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (path === '/api/sandbox/loans' && request.method === 'GET') {
    try {
      const loans = await listLoans({ db, actor: authActor, seasonId });
      return json({ loans, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  const loanAdjustmentRoute = path.match(/^\/api\/sandbox\/loans\/([^/]+)\/adjustments$/);
  if (loanAdjustmentRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await requestLoanAdjustment({
        db, actor: authActor, seasonId, loanId: loanAdjustmentRoute[1], input: body,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  const loanAdjustmentReviewRoute = path.match(/^\/api\/sandbox\/loans\/adjustments\/([^/]+)\/review$/);
  if (loanAdjustmentReviewRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewLoanAdjustment({
        db, actor: authActor, seasonId, adjustmentId: loanAdjustmentReviewRoute[1],
        decision: body.decision, reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  const loanRefinanceRoute = path.match(/^\/api\/sandbox\/loans\/([^/]+)\/refinance$/);
  if (loanRefinanceRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await requestRefinancing({
        db, actor: authActor, seasonId, loanId: loanRefinanceRoute[1], input: body,
        idempotencyKey: body.idempotencyKey
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  const loanPaymentRoute = path.match(/^\/api\/sandbox\/loans\/([^/]+)\/payments$/);
  if (loanPaymentRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await makeLoanPayment({
        db, actor: authActor, loanId: loanPaymentRoute[1], seasonId,
        amount: body.amount, idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/members/directory' && request.method === 'GET') {
    if (membership?.status !== 'active') return json(FORBIDDEN, 403);
    const members = await db.all(
      `SELECT m.id, m.alias
         FROM members m
         JOIN memberships ms ON ms.member_id = m.id
        WHERE ms.season_id = ? AND ms.status = 'active'
        ORDER BY m.alias, m.id`,
      [seasonId]
    );
    return json({ members, moneyScale });
  }

  if (path === '/api/sandbox/ventures' && request.method === 'GET') {
    const ventures = await listVentures(env, authActor, seasonId);
    if (!ventures) return json({ error: 'database_unavailable' }, 503);
    return json({ ventures, moneyScale });
  }

  if (path === '/api/sandbox/ventures/applications' && request.method === 'GET') {
    const applications = await listVentureApplications({ db, actor: authActor, seasonId });
    const privacyContext = await loadPrivacyContext(db, seasonId);
    return json({ applications: sanitizeClubValue(applications, privacyContext), moneyScale });
  }

  if (path === '/api/sandbox/ventures' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await applyForVenture({
        db,
        actor: authActor,
        input: { ...body, seasonId },
        inputMoneyScale: 'storage',
        idempotencyKey: body.idempotencyKey
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const applicationReview = path.match(/^\/api\/sandbox\/ventures\/applications\/([^/]+)\/review$/);
  if (applicationReview && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewVentureApplication({
        db,
        actor: authActor,
        applicationId: applicationReview[1],
        seasonId,
        decision: body.decision,
        reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 200);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const privateReportRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/reports\/private$/);
  if (privateReportRoute && request.method === 'GET') {
    try {
      const quarter = url.searchParams.get('quarter') ?? currentQuarterKey();
      const report = await getVentureQuarterlyReport({
        db, actor: authActor, ventureId: privateReportRoute[1], seasonId, quarter, privateDetail: true
      });
      return json(withMoneyScale(report, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const reportRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/reports$/);
  if (reportRoute && request.method === 'GET') {
    try {
      const quarter = url.searchParams.get('quarter') ?? currentQuarterKey();
      const report = await getVentureQuarterlyReport({
        db, actor: authActor, ventureId: reportRoute[1], seasonId, quarter, privateDetail: false
      });
      return json(withMoneyScale(report, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const transfersRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/transfers$/);
  if (transfersRoute && request.method === 'GET') {
    try {
      const transfers = await listOwnershipTransfers({ db, actor: authActor, ventureId: transfersRoute[1], seasonId });
      return json({ transfers, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (transfersRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await requestOwnershipTransfer({
        db, actor: authActor, ventureId: transfersRoute[1], seasonId,
        buyerId: body.buyerId, transferredShare: body.transferredShare, amount: body.amount ?? 0,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const transferReviewRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/transfers\/([^/]+)\/review$/);
  if (transferReviewRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewOwnershipTransfer({
        db, actor: authActor, ventureId: transferReviewRoute[1], transferId: transferReviewRoute[2],
        seasonId, decision: body.decision, reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const closureRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/closure$/);
  if (closureRoute && request.method === 'GET') {
    try {
      return json(withMoneyScale(await getVentureClosure({ db, actor: authActor, ventureId: closureRoute[1], seasonId }), moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (closureRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await requestVentureClosure({
        db, actor: authActor, ventureId: closureRoute[1], seasonId, idempotencyKey: body.idempotencyKey
      });
      return json(withMoneyScale(result, moneyScale), result.duplicate ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const closureReviewRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/closure\/review$/);
  if (closureReviewRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await reviewVentureClosure({
        db, actor: authActor, ventureId: closureReviewRoute[1], closureId: body.closureId,
        seasonId, decision: body.decision, reviewNote: body.reviewNote ?? null
      });
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const managementRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/management$/);
  if (managementRoute && request.method === 'GET') {
    try {
      const management = await getVentureManagement({ db, actor: authActor, ventureId: managementRoute[1], seasonId });
      return json(withMoneyScale(management, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const reputationRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/reputation$/);
  if (reputationRoute && request.method === 'GET') {
    try {
      return json(withMoneyScale(await getVentureReputation({ db, ventureId: reputationRoute[1], seasonId }), moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const employeesRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/employees$/);
  if (employeesRoute && request.method === 'GET') {
    try {
      const employees = await listVentureEmployees({ db, actor: authActor, ventureId: employeesRoute[1], seasonId });
      return json({ employees, moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (employeesRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await upsertVentureEmployee({
        db, actor: authActor, ventureId: employeesRoute[1], seasonId,
        memberId: body.memberId, wage: body.wage, idempotencyKey: body.idempotencyKey,
        inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const termsRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/terms$/);
  if (termsRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await updateVentureTerms({
        db, actor: authActor, ventureId: termsRoute[1], seasonId, input: body,
        idempotencyKey: body.idempotencyKey, inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 200);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const investmentsRoute = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/investments$/);
  if (investmentsRoute && request.method === 'GET') {
    try {
      return json({ investments: await listInvestmentOptions({ db, seasonId }), moneyScale });
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }
  if (investmentsRoute && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
        return json({ error: 'idempotency_key_required' }, 400);
      }
      const result = await purchaseVentureInvestment({
        db, actor: authActor, ventureId: investmentsRoute[1], seasonId,
        investmentKey: body.investmentKey, idempotencyKey: body.idempotencyKey,
        inputMoneyScale: 'storage'
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  // Ownership grant request: a member asks to join a venture. Posts no money
  // and changes no ownership; current owners must explicitly accept.
  const grantRequest = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/grants$/);
  if (grantRequest && request.method === 'POST') {
    const [, ventureId] = grantRequest;
    try {
      const body = await readJsonBody(request);
      const result = await requestOwnershipGrant({
        db,
        actor: authActor,
        ventureId,
        seasonId,
        inputMoneyScale: 'storage',
        amount: body.amount,
        requestedShare: body.requestedShare,
        idempotencyKey: typeof body.idempotencyKey === 'string'
          ? scopedIdempotencyKey(authActor, ventureId, 'grant', body.idempotencyKey)
          : null
      });
      return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  // Owner-only accept/reject of a pending ownership grant.
  const grantConsent = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/grants\/([^/]+)\/(accept|reject)$/);
  if (grantConsent && request.method === 'POST') {
    const [, ventureId, grantId, decision] = grantConsent;
    try {
      const body = decision === 'accept' ? await readJsonBody(request) : {};
      if (decision === 'accept') {
        const result = await acceptOwnershipGrant({
          db,
          actor: authActor,
          grantId,
          ventureId,
          seasonId,
          idempotencyKey: typeof body.idempotencyKey === 'string'
            ? scopedIdempotencyKey(authActor, ventureId, 'grant-accept', body.idempotencyKey)
            : null
        });
        const privacyContext = await loadPrivacyContext(env.DB, seasonId);
        return json(withMoneyScale(sanitizeClubValue(result, privacyContext), moneyScale));
      } else {
        const result = await rejectOwnershipGrant({
          db,
          actor: authActor,
          grantId,
          ventureId,
          seasonId
        });
        return json(withMoneyScale(result, moneyScale));
      }
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  const ventureAction = path.match(/^\/api\/sandbox\/ventures\/([^/]+)\/(sales|distributions|restock|expenses)$/);
  if (ventureAction && request.method === 'POST') {
    const [, ventureId, action] = ventureAction;
    try {
      const body = await readJsonBody(request);
      const common = {
        db,
        actor: authActor,
        ventureId,
        seasonId,
        inputMoneyScale: 'storage',
        idempotencyKey: scopedIdempotencyKey(authActor, ventureId, action, body.idempotencyKey),
        legacyIdempotencyKey: body.idempotencyKey
      };
      let result;
      if (action === 'sales') {
        result = await recordSale({ ...common, quantity: body.quantity });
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
        const privacyContext = await loadPrivacyContext(db, seasonId);
        result = sanitizeClubValue({
          ...result,
          payouts: result.payouts.map((payout) => ({
            ...payout,
            memberId: null,
            alias: privacyContext.memberAliases.get(payout.memberId) ?? 'member'
          }))
        }, privacyContext);
      }
      return json(withMoneyScale(result, moneyScale));
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/research/notes' && request.method === 'GET') {
    return json({ notes: await listCaseNotes(db, seasonId), moneyScale });
  }

  if (path === '/api/sandbox/research/notes' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const result = await saveCaseNote({
        db,
        env,
        authorId: authActor.id,
        seasonId,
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
      const result = await addComment({
        db,
        noteId: commentMatch[1],
        authorId: authActor.id,
        seasonId,
        body: body.body
      });
      return json(result, 201);
    } catch (error) {
      return ventureErrorResponse(error);
    }
  }

  if (path === '/api/sandbox/steward/schools/rotate-code' && request.method === 'POST') {
    if (!canAccessStewardRoom(authActor) && !canAdminister(authActor)) return json(FORBIDDEN, 403);
    try {
      const body = await readJsonBody(request);
      const result = await rotateSchoolCode({
        db, actor: authActor, seasonId, schoolId: body.schoolId ?? null,
        occurredAt: new Date().toISOString()
      });
      return json({ ...result, moneyScale }, 201);
    } catch (error) {
      if (error?.status && error?.code) return json({ error: error.code }, error.status);
      return ventureErrorResponse(error);
    }
  }

  if (path.startsWith('/api/sandbox/steward/')) {
    if (!canAccessStewardRoom(authActor)) return json(FORBIDDEN, 403);
    if (path === '/api/sandbox/steward/policies' && request.method === 'POST') {
      try {
        const body = await readJsonBody(request);
        if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
          return json({ error: 'idempotency_key_required' }, 400);
        }
        const result = await createEconomyPolicy({
          db,
          seasonId,
          actor: authActor,
          config: body.config,
          effectiveFromDay: body.effectiveFromDay,
          occurredAt: new Date().toISOString(),
          idempotencyKey: body.idempotencyKey,
          inputMoneyScale: 'storage'
        });
        return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
      } catch (error) {
        return ventureErrorResponse(error);
      }
    }
    if (path === '/api/sandbox/steward/supply' && request.method === 'POST') {
      try {
        const body = await readJsonBody(request);
        if (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length === 0) {
          return json({ error: 'idempotency_key_required' }, 400);
        }
        const clock = await db.get('SELECT last_completed_day FROM simulation_clock WHERE season_id = ?', [seasonId]);
        const result = await postOrbSupplyAdjustment({
          db,
          seasonId,
          actor: authActor,
          type: body.type,
          amount: body.amount,
          memo: body.memo ?? 'Audited Orb supply adjustment',
          idempotencyKey: body.idempotencyKey,
          occurredAt: new Date().toISOString(),
          day: (clock?.last_completed_day ?? 0) + 1,
          inputMoneyScale: 'storage'
        });
        return json(withMoneyScale(result, moneyScale), result.status === 'duplicate' ? 200 : 201);
      } catch (error) {
        return ventureErrorResponse(error);
      }
    }
    if (path === '/api/sandbox/steward/business-reports' && request.method === 'GET') {
      try {
        const quarter = url.searchParams.get('quarter') ?? currentQuarterKey();
        const reports = await listStewardQuarterlyReports({ db, actor: authActor, seasonId, quarter });
        return json({ reports, moneyScale });
      } catch (error) {
        return ventureErrorResponse(error);
      }
    }
    if (path === '/api/sandbox/steward/overview' && request.method === 'GET') {
      // Aggregate-only projection; individual member finances stay hidden
      // until the owner approves a different steward-visibility policy.
      const pulse = await getEconomyPulse(env, { seasonId });
      if (!pulse) return json({ error: 'database_unavailable' }, 503);
      return json(pulse);
    }
    if (path === '/api/sandbox/steward/policies' && request.method === 'GET') {
      try {
        const policies = await listEconomyPolicies(db, seasonId);
        return json({
          policies: policies.map(({ configJson, ...policy }) => ({
            ...policy,
            config: parsePolicyConfig(configJson)
          })),
          moneyScale
        });
      } catch {
        return json({ error: 'invalid_policy_configuration' }, 500);
      }
    }
    if (path === '/api/sandbox/steward/audit' && request.method === 'GET') {
      return json({ actions: await listStewardActions(db, seasonId), moneyScale });
    }
    // Sensitive season reset/close, treasury policy actions, and
    // approval-dependent operations stay disabled until the owner approves
    // the approval matrix.
    return json(DISABLED, 403);
  }

  return json({ error: 'not_found' }, 404);
}

export async function handleSandboxApi(request, env, ctx) {
  try {
    return await handleSandboxApiRoutes(request, env, ctx);
  } catch (error) {
    if (typeof error?.code === 'string' && Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) {
      return json({ error: error.code }, error.status);
    }
    if (error instanceof RangeError || error instanceof TypeError) {
      return json({ error: 'validation_failed' }, 400);
    }
    return json({ error: 'request_failed' }, 500);
  }
}
