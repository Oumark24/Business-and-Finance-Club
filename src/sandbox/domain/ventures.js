// Venture domain logic: bounded validation and pro-rata distribution math.
// All amounts are whole Orbs; ownership shares are integer percentages.

import { assertOrbAmount } from './money.js';

export const VENTURE_SECTORS = ['food', 'retail', 'professional-services', 'media', 'logistics'];
export const VENTURE_BOROUGHS = ['manhattan', 'brooklyn', 'queens', 'bronx', 'staten-island'];
export const VENTURE_STATUSES = ['draft', 'active', 'closed'];

function boundedString(value, field, max) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new TypeError(`Venture field "${field}" must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

export function validateVenture(input) {
  if (typeof input !== 'object' || input === null) {
    throw new TypeError('Venture input must be an object');
  }
  const name = boundedString(input.name, 'name', 80);
  const offer = boundedString(input.offer, 'offer', 120);
  if (!VENTURE_SECTORS.includes(input.sector)) {
    throw new RangeError(`Unknown venture sector: ${String(input.sector)}`);
  }
  if (!VENTURE_BOROUGHS.includes(input.borough)) {
    throw new RangeError(`Unknown borough: ${String(input.borough)}`);
  }
  const price = assertOrbAmount(input.price, { allowZero: false });
  const unitCost = assertOrbAmount(input.unitCost ?? 0);
  const operatingCosts = assertOrbAmount(input.operatingCosts ?? 0);
  const status = input.status ?? 'draft';
  if (!VENTURE_STATUSES.includes(status)) {
    throw new RangeError(`Unknown venture status: ${String(status)}`);
  }
  if (!Array.isArray(input.ownership) || input.ownership.length === 0) {
    throw new TypeError('Venture requires at least one owner');
  }
  let totalShare = 0;
  const ownership = input.ownership.map((owner) => {
    if (typeof owner?.memberId !== 'string' || owner.memberId.length === 0) {
      throw new TypeError('Each owner requires a memberId');
    }
    const share = assertOrbAmount(owner.share, { allowZero: false });
    if (share > 100) throw new RangeError('Ownership share cannot exceed 100');
    totalShare += share;
    return { memberId: owner.memberId, share };
  });
  if (totalShare > 100) {
    throw new RangeError(`Ownership shares total ${totalShare}, exceeding 100`);
  }

  return {
    name,
    sector: input.sector,
    borough: input.borough,
    offer,
    price,
    unitCost,
    operatingCosts,
    status,
    ownership
  };
}

// Compute ownership shares after a new owner joins with `newShare`.
//
// If the existing owners' total plus the new share does not exceed 100, no
// dilution is needed and existing shares are returned unchanged. Otherwise
// existing owners are diluted pro-rata so their combined share becomes
// exactly (100 - newShare), using integer largest-remainder math: each owner
// receives floor(share * target / total); any remaining whole percentage
// points go to the owners with the largest fractional remainder (ties broken
// by memberId) so the diluted total is exact.
//
// A diluted share of 0 means that owner is fully diluted out; the caller must
// DELETE their venture_owners row rather than UPDATE it to 0 (the schema
// requires share > 0).
export function computeDilutedOwnership(existingOwners, newShare) {
  assertOrbAmount(newShare, { allowZero: false });
  if (newShare > 100) throw new RangeError('New ownership share cannot exceed 100');
  if (!Array.isArray(existingOwners)) {
    throw new TypeError('Existing owners must be an array');
  }
  const totalExisting = existingOwners.reduce((sum, owner) => sum + owner.share, 0);
  if (totalExisting < 0) throw new RangeError('Existing ownership shares cannot be negative');

  if (existingOwners.length === 0 || totalExisting === 0) {
    return {
      diluted: [],
      newShare,
      total: newShare,
      removed: []
    };
  }

  const combined = totalExisting + newShare;
  if (combined <= 100) {
    return {
      diluted: existingOwners.map((owner) => ({ memberId: owner.memberId, share: owner.share })),
      newShare,
      total: combined,
      removed: []
    };
  }

  // Dilute existing owners to fill exactly (100 - newShare).
  const targetExisting = 100 - newShare;
  const shares = existingOwners.map((owner) => {
    const exact = (owner.share * targetExisting) / totalExisting;
    const floor = Math.floor(exact);
    return {
      memberId: owner.memberId,
      share: floor,
      remainder: exact - floor
    };
  });

  const distributed = shares.reduce((sum, entry) => sum + entry.share, 0);
  const remainder = targetExisting - distributed;
  if (remainder > 0) {
    const sorted = [...shares].sort(
      (a, b) => b.remainder - a.remainder || a.memberId.localeCompare(b.memberId)
    );
    for (let i = 0; i < remainder; i++) {
      sorted[i % sorted.length].share += 1;
    }
  }

  const diluted = shares
    .map(({ memberId, share }) => ({ memberId, share }))
    .filter((entry) => entry.share > 0);
  const removed = shares
    .filter((entry) => entry.share === 0)
    .map((entry) => entry.memberId);

  return {
    diluted,
    newShare,
    total: targetExisting + newShare,
    removed
  };
}

// Pro-rata distribution with exact integer conservation: every owner receives
// floor(amount * share / totalShares); any remainder Orbs go to the owner
// with the largest share (ties broken by memberId) so payouts sum exactly to
// the distributed amount.
export function computeProRataDistribution(amount, owners) {
  assertOrbAmount(amount, { allowZero: false });
  if (!Array.isArray(owners) || owners.length === 0) {
    throw new TypeError('Distribution requires at least one owner');
  }
  const totalShares = owners.reduce((sum, owner) => sum + owner.share, 0);
  if (totalShares <= 0) throw new RangeError('Ownership shares must be positive');

  const payouts = owners.map((owner) => ({
    memberId: owner.memberId,
    share: owner.share,
    amount: Math.floor((amount * owner.share) / totalShares)
  }));
  let remainder = amount - payouts.reduce((sum, payout) => sum + payout.amount, 0);
  if (remainder > 0) {
    const sorted = [...payouts].sort(
      (a, b) => b.share - a.share || a.memberId.localeCompare(b.memberId)
    );
    sorted[0].amount += remainder;
  }
  return payouts.map(({ memberId, amount: payout }) => ({ memberId, amount: payout }));
}
