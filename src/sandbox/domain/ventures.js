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
