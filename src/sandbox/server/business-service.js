// Business ownership applications and leadership review. A pending application
// is deliberately inert: it creates no venture, owner, account, or journal
// entry. Approval delegates to the existing venture service so the approved
// business uses the same ledger and authorization infrastructure.

import { validateVenture } from '../domain/ventures.js';
import { orbInputToStorage } from '../domain/money-conversion.js';
import { requireActiveMembership } from './authorization.js';
import { getMoneyScale } from './money-scale.js';
import { compareCanonicalPayloads } from './ledger-service.js';
import { createVenture, creationRequestPayload } from './venture-service.js';

const LEADERSHIP_ROLES = new Set(['steward', 'teacher', 'admin']);

function requiredString(value, field, max = 200) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

function businessError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function hasApplicationsTable(db) {
  return Boolean(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'venture_applications'"));
}

function scopedKey(seasonId, applicantId, key) {
  return ['venture-application', seasonId, applicantId, key]
    .map((part) => encodeURIComponent(part))
    .join(':');
}

function view(row) {
  if (!row) return null;
  return {
    applicationId: row.id,
    seasonId: row.season_id,
    applicantId: row.applicant_id,
    name: row.name,
    sector: row.sector,
    borough: row.borough,
    offer: row.offer,
    price: row.price,
    unitCost: row.unit_cost,
    operatingCosts: row.operating_costs,
    status: row.status,
    ventureId: row.venture_id ?? null,
    reviewNote: row.review_note ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at
  };
}

async function requireApplicationsSchema(db) {
  if (!await hasApplicationsTable(db)) {
    throw businessError('venture application schema not available; run migration 0018', 503, 'schema_not_available');
  }
}

async function assertNoCurrentBusiness(db, seasonId, applicantId, { excludeApplicationId = null } = {}) {
  const owned = await db.get(
    `SELECT v.id FROM ventures v JOIN venture_owners vo ON vo.venture_id = v.id
      WHERE v.season_id = ? AND vo.member_id = ? AND v.status <> 'closed' LIMIT 1`,
    [seasonId, applicantId]
  );
  if (owned) throw businessError('business_limit_reached', 409, 'business_limit_reached');
  const pending = await db.get(
    `SELECT id FROM venture_applications
      WHERE season_id = ? AND applicant_id = ? AND status = 'pending'
        AND (? IS NULL OR id <> ?)
      LIMIT 1`,
    [seasonId, applicantId, excludeApplicationId, excludeApplicationId]
  );
  if (pending) throw businessError('business_limit_reached', 409, 'business_limit_reached');
}

export async function applyForVenture({
  db,
  actor,
  input,
  idempotencyKey,
  inputMoneyScale = 'orbs',
  occurredAt = new Date().toISOString()
}) {
  await requireApplicationsSchema(db);
  const seasonId = input?.seasonId;
  requiredString(seasonId, 'seasonId');
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw businessError('forbidden: active school membership required', 403, 'forbidden');
  const key = requiredString(idempotencyKey, 'idempotencyKey');
  if (!['orbs', 'storage'].includes(inputMoneyScale)) throw new RangeError(`Unknown input money scale: ${String(inputMoneyScale)}`);
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');
  const moneyScale = await getMoneyScale(db, seasonId);
  const storageInput = inputMoneyScale === 'storage' ? input : orbInputToStorage(input, moneyScale);
  // Client-supplied status and owners are never trusted. The application is
  // always pending/draft and the eventual owner is the authenticated applicant.
  const model = validateVenture({
    ...storageInput,
    status: 'draft',
    ownership: [{ memberId: actor.id, share: 100 }]
  });
  const scoped = scopedKey(seasonId, actor.id, key);
  const canonicalPayload = creationRequestPayload(actor, seasonId, model, moneyScale);
  const existing = await db.get('SELECT * FROM venture_applications WHERE idempotency_key = ?', [scoped]);
  if (existing) {
    if (existing.applicant_id !== actor.id || existing.season_id !== seasonId ||
        compareCanonicalPayloads(existing.canonical_payload_json, canonicalPayload) !== 'match') {
      throw businessError('idempotency_conflict', 409, 'idempotency_conflict');
    }
    return { ...view(existing), duplicate: true };
  }
  await assertNoCurrentBusiness(db, seasonId, actor.id);
  const applicationId = `application:${crypto.randomUUID()}`;
  try {
    await db.batch([{
      sql: `INSERT INTO venture_applications
              (id, season_id, applicant_id, name, sector, borough, offer, price, unit_cost,
               operating_costs, status, idempotency_key, canonical_payload_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      params: [
        applicationId, seasonId, actor.id, model.name, model.sector, model.borough, model.offer,
        model.price, model.unitCost, model.operatingCosts, scoped, canonicalPayload, occurredAt
      ]
    }]);
  } catch (error) {
    const concurrent = await db.get('SELECT * FROM venture_applications WHERE idempotency_key = ?', [scoped]);
    if (concurrent && compareCanonicalPayloads(concurrent.canonical_payload_json, canonicalPayload) === 'match') {
      return { ...view(concurrent), duplicate: true };
    }
    throw error;
  }
  const created = await db.get('SELECT * FROM venture_applications WHERE id = ?', [applicationId]);
  return view(created);
}

export async function listVentureApplications({ db, actor, seasonId }) {
  await requireApplicationsSchema(db);
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership) throw businessError('forbidden: active school membership required', 403, 'forbidden');
  const leadership = LEADERSHIP_ROLES.has(membership.role);
  const rows = leadership
    ? await db.all('SELECT * FROM venture_applications WHERE season_id = ? ORDER BY created_at, id', [seasonId])
    : await db.all('SELECT * FROM venture_applications WHERE season_id = ? AND applicant_id = ? ORDER BY created_at, id', [seasonId, actor.id]);
  return rows.map(view);
}

export async function reviewVentureApplication({
  db,
  actor,
  applicationId,
  seasonId,
  decision,
  reviewNote = null,
  occurredAt = new Date().toISOString()
}) {
  await requireApplicationsSchema(db);
  const membership = await requireActiveMembership(db, actor, seasonId);
  if (!membership || !LEADERSHIP_ROLES.has(membership.role)) {
    throw businessError('forbidden: club leadership required', 403, 'forbidden');
  }
  requiredString(applicationId, 'applicationId');
  if (!['approve', 'reject'].includes(decision)) throw new RangeError('decision must be approve or reject');
  if (reviewNote !== null && (typeof reviewNote !== 'string' || reviewNote.length > 500)) {
    throw new TypeError('reviewNote must be at most 500 characters');
  }
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be a valid timestamp');
  const application = await db.get('SELECT * FROM venture_applications WHERE id = ? AND season_id = ?', [applicationId, seasonId]);
  if (!application) throw businessError('Unknown venture application', 404, 'not_found');
  if (application.status === 'approved') {
    return { status: 'duplicate', applicationId, ventureId: application.venture_id };
  }
  if (application.status === 'rejected') throw businessError('application_already_rejected', 409, 'application_already_rejected');

  if (decision === 'reject') {
    await db.batch([{
      sql: `UPDATE venture_applications
               SET status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
      params: [reviewNote, actor.id, occurredAt, applicationId]
    }]);
    return view(await db.get('SELECT * FROM venture_applications WHERE id = ?', [applicationId]));
  }

  const existingCreation = await db.get(
    'SELECT venture_id FROM venture_creation_requests WHERE idempotency_key = ?',
    [application.idempotency_key]
  );
  if (!existingCreation) {
    await assertNoCurrentBusiness(db, seasonId, application.applicant_id, { excludeApplicationId: applicationId });
  }
  const applicantActor = { ...actor, id: application.applicant_id, role: 'member', seasonId };
  const created = await createVenture({
    db,
    actor: applicantActor,
    input: {
      seasonId,
      name: application.name,
      sector: application.sector,
      borough: application.borough,
      offer: application.offer,
      price: application.price,
      unitCost: application.unit_cost,
      operatingCosts: application.operating_costs,
      status: 'active'
    },
    idempotencyKey: application.idempotency_key,
    inputMoneyScale: 'storage',
    occurredAt
  });
  const ventureId = created.ventureId;
  if (!ventureId) throw new Error('approved_venture_missing_identifier');
  await db.batch([{
    sql: `UPDATE venture_applications
             SET status = 'approved', venture_id = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?
           WHERE id = ? AND status = 'pending'`,
    params: [ventureId, reviewNote, actor.id, occurredAt, applicationId]
  }]);
  const approved = await db.get('SELECT * FROM venture_applications WHERE id = ?', [applicationId]);
  if (approved.status !== 'approved' || approved.venture_id !== ventureId) {
    throw businessError('idempotency_conflict', 409, 'idempotency_conflict');
  }
  return { status: 'approved', applicationId, ventureId, application: view(approved) };
}
