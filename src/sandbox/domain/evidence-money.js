// Opaque JSON evidence uses a separate, explicit presentation format:
//
//   Typed database columns store integer storage units (whole Orbs in a
//   legacy schema, hundredths after migration 0016). JSON evidence is stored
//   in Orbs (scale 1), because it is a historical/presentation snapshot, not
//   an authoritative balance or a source for new financial calculations.
//   Legacy JSON evidence was already whole-Orb scale 1, so it remains
//   compatible without rewriting immutable rows.
//
// Every conversion below is driven by an explicit path for the column's
// known shape. We deliberately do not recursively guess that arbitrary JSON
// keys such as "amount" or "price" are money. Quantities, ownership shares,
// counts, days, and identifiers are never converted.

import {
  LEGACY_ORB_SCALE,
  ORB_SCALE,
  formatMinorUnits,
  minorUnitsToOrbs,
  parseSignedOrbAmount
} from './money.js';

export const EVIDENCE_ORB_SCALE = LEGACY_ORB_SCALE;

const STATEMENT_MONEY_PATHS = [
  ['incomeStatement', 'revenue'],
  ['incomeStatement', 'investmentIncome'],
  ['incomeStatement', 'cogs'],
  ['incomeStatement', 'operatingExpenses'],
  ['incomeStatement', 'taxes'],
  ['incomeStatement', 'netIncome'],
  ['cashFlow', 'operating'],
  ['cashFlow', 'investing'],
  ['cashFlow', 'financing'],
  ['cashFlow', 'receipts'],
  ['cashFlow', 'payments'],
  ['cashFlow', 'netChange'],
  ['balanceSheet', 'assets'],
  ['balanceSheet', 'liabilities'],
  ['balanceSheet', 'equity'],
  ['balanceSheet', 'retainedEarnings'],
  ['balanceSheet', 'totalLiabilitiesAndEquity'],
  ['transactionVolume']
];

const PULSE_MONEY_PATHS = [
  ['season', 'openingSupply'],
  ['supply', 'opening'],
  ['supply', 'issued'],
  ['supply', 'destroyed'],
  ['supply', 'openingIssuance'],
  ['supply', 'outstandingOrbs'],
  ['supply', 'expectedOutstanding'],
  ['cashByOwnerType', '*', 'cash'],
  ['cashByOwnerType', '*', 'netCash'],
  ['transactionVolume'],
  ['cashFlow', 'receipts'],
  ['cashFlow', 'payments'],
  ['cashFlow', 'netChange'],
  ['cityCollections'],
  ['venturePerformance', 'revenue'],
  ['venturePerformance', 'expenses'],
  ['venturePerformance', 'margin'],
  ['lowCashVentures', 'threshold'],
  ['openArrears', 'totalAmount'],
  ['moneyFlow', '*', 'amount']
];

// Financial fields that can occur in a canonical journal request in addition
// to its authoritative lines. This list is intentionally explicit and is
// shared by idempotency comparison and evidence serialization.
export const CANONICAL_PAYLOAD_MONEY_PATHS = [
  ['amount'],
  ['price'],
  ['unitCost'],
  ['unit_cost'],
  ['cogs'],
  ['operatingCosts'],
  ['operating_costs'],
  ['totalAmount'],
  ['total_amount'],
  ['startingCash'],
  ['wage'],
  ['livingCost'],
  ['rent'],
  ['tax'],
  ['principal'],
  ['interest'],
  ['loanAmount'],
  ['payment'],
  ['capital'],
  ['earnings'],
  ['debt'],
  ['lines', '*', 'debit'],
  ['lines', '*', 'credit'],
  ['payouts', '*', 'amount']
];

export const VENTURE_CREATION_MONEY_PATHS = [
  ['price'],
  ['unitCost'],
  ['operatingCosts']
];

export const NOTE_SNAPSHOT_MONEY_PATHS = {
  venture: [
    ['venture', 'price'],
    ['venture', 'unitCost']
  ],
  transaction: [
    ['lines', '*', 'debit'],
    ['lines', '*', 'credit']
  ],
  statement: STATEMENT_MONEY_PATHS.map((path) => ['statements', ...path]),
  indicator: PULSE_MONEY_PATHS.map((path) => ['pulse', ...path])
};

export const ONBOARDING_SNAPSHOT_MONEY_PATHS = [
  ['availableCash'],
  ...STATEMENT_MONEY_PATHS.map((path) => ['statements', ...path])
];

export const STEWARD_DETAIL_MONEY_PATHS = [
  ['amount']
];

export const RECONCILIATION_MISMATCH_MONEY_PATHS = [
  ['*', 'ledger', 'debit'],
  ['*', 'ledger', 'credit'],
  ['*', 'cached', 'debit'],
  ['*', 'cached', 'credit']
];

function convertValue(value, fromScale, toScale) {
  if (value === null || value === undefined || fromScale === toScale) return value;
  if (fromScale === ORB_SCALE && toScale === LEGACY_ORB_SCALE) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
      throw new RangeError(`Evidence money value must be an integer storage amount: ${String(value)}`);
    }
    return minorUnitsToOrbs(value);
  }
  if (fromScale === LEGACY_ORB_SCALE && toScale === ORB_SCALE) {
    return parseSignedOrbAmount(value);
  }
  throw new RangeError(`Unsupported evidence money conversion: ${fromScale} -> ${toScale}`);
}

function applyPath(value, path, fromScale, toScale) {
  if (path.length === 0) return convertValue(value, fromScale, toScale);
  const [key, ...rest] = path;
  if (key === '*') {
    if (!Array.isArray(value)) return value;
    return value.map((item) => applyPath(item, rest, fromScale, toScale));
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || !(key in value)) return value;
  return { ...value, [key]: applyPath(value[key], rest, fromScale, toScale) };
}

export function convertEvidencePaths(value, paths, fromScale = EVIDENCE_ORB_SCALE, toScale = EVIDENCE_ORB_SCALE) {
  if (fromScale !== LEGACY_ORB_SCALE && fromScale !== ORB_SCALE) {
    throw new RangeError(`Unsupported evidence scale: ${String(fromScale)}`);
  }
  if (toScale !== LEGACY_ORB_SCALE && toScale !== ORB_SCALE) {
    throw new RangeError(`Unsupported evidence scale: ${String(toScale)}`);
  }
  let result = value;
  for (const path of paths) result = applyPath(result, path, fromScale, toScale);
  return result;
}

function applyTransformPath(value, path, transform) {
  if (path.length === 0) return transform(value);
  const [key, ...rest] = path;
  if (key === '*') {
    if (!Array.isArray(value)) return value;
    return value.map((item) => applyTransformPath(item, rest, transform));
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || !(key in value)) return value;
  return { ...value, [key]: applyTransformPath(value[key], rest, transform) };
}

export function transformEvidencePaths(value, paths, transform) {
  let result = value;
  for (const path of paths) result = applyTransformPath(result, path, transform);
  return result;
}

export function evidenceToOrbs(value, paths, storageScale = LEGACY_ORB_SCALE) {
  return convertEvidencePaths(value, paths, storageScale, EVIDENCE_ORB_SCALE);
}

// Canonical idempotency payloads use exact decimal strings for fractional
// storage units. This avoids collisions caused by rounding large JavaScript
// numbers while preserving the legacy numeric representation at scale 1.
export function evidenceToCanonical(value, paths, storageScale = LEGACY_ORB_SCALE) {
  if (storageScale === LEGACY_ORB_SCALE) return value;
  return transformEvidencePaths(value, paths, (amount) => {
    if (amount === null || amount === undefined) return amount;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
      throw new RangeError(`Canonical money value must be an integer storage amount: ${String(amount)}`);
    }
    return formatMinorUnits(amount);
  });
}

// Compare historical Orb-denominated JSON and newly canonicalized payloads by
// exact minor-unit values. Non-money fields are left untouched.
export function normalizeEvidenceForComparison(value, paths) {
  return transformEvidencePaths(value, paths, (amount) => {
    if (amount === null || amount === undefined) return amount;
    return String(parseSignedOrbAmount(amount));
  });
}

export function noteSnapshotToOrbs(snapshot, type, storageScale = LEGACY_ORB_SCALE) {
  const paths = NOTE_SNAPSHOT_MONEY_PATHS[type];
  if (!paths) return snapshot;
  const result = evidenceToOrbs(snapshot, paths, storageScale);
  // The source pulse carries its storage-scale marker. The evidence itself is
  // now explicitly Orb-denominated, so do not leave a misleading marker in
  // the historical snapshot.
  if (type === 'indicator' && result?.pulse && typeof result.pulse === 'object') {
    return { ...result, pulse: { ...result.pulse, moneyScale: EVIDENCE_ORB_SCALE } };
  }
  return result;
}

export function onboardingSnapshotToOrbs(snapshot, storageScale = LEGACY_ORB_SCALE) {
  return evidenceToOrbs(snapshot, ONBOARDING_SNAPSHOT_MONEY_PATHS, storageScale);
}

export function stewardDetailToOrbs(detail, storageScale = LEGACY_ORB_SCALE) {
  return evidenceToOrbs(detail, STEWARD_DETAIL_MONEY_PATHS, storageScale);
}

export function reconciliationMismatchesToOrbs(mismatches, storageScale = LEGACY_ORB_SCALE) {
  return evidenceToOrbs(mismatches, RECONCILIATION_MISMATCH_MONEY_PATHS, storageScale);
}
