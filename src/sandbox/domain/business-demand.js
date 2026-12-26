// Deterministic, explainable demand projection for the shared market.
// This is a planning projection only: every actual sale is validated and
// posted by the ledger service. Money values remain integer storage units.

export const BASE_DAILY_CAPACITY = 2;
export const BASE_REPUTATION = 50;

export function reputationFromEvents(events = []) {
  const total = events.reduce((sum, event) => sum + (event.delta ?? 0), 0);
  return Math.max(0, Math.min(100, BASE_REPUTATION + total));
}

export function ventureCapacity(purchases = []) {
  return BASE_DAILY_CAPACITY + purchases.reduce((sum, purchase) => sum + (purchase.capacity_delta ?? 0), 0);
}

// One to five potential units per day, capped by recorded capacity. A cheaper
// competing offer in the same sector/borough reduces demand; a price more than
// three times unit cost (when unit cost is nonzero) reduces it once more.
// The formula deliberately uses integer comparisons, not floating-point money.
export function backgroundDemandBonus(backgroundWeight = 0) {
  if (!Number.isSafeInteger(backgroundWeight) || backgroundWeight < 0) return 0;
  // Initial configurable assumption: every five weighted background households
  // can offset one unit of competition/affordability penalty, capped at three.
  // This changes demand only; every sale still draws real treasury cash.
  return Math.min(3, Math.floor(backgroundWeight / 5));
}

export function estimateDailyDemand({
  venture,
  competitors = [],
  reputation = BASE_REPUTATION,
  capacity,
  backgroundWeight = 0,
  customerFunds = null
}) {
  if (!venture || venture.status !== 'active') return 0;
  const availableCapacity = Number.isSafeInteger(capacity) && capacity >= 0 ? capacity : ventureCapacity();
  const base = 1 + Math.floor(Math.max(0, Math.min(100, reputation)) / 25);
  const cheaperCompetitors = competitors.filter((candidate) =>
    candidate.id !== venture.id &&
    candidate.status === 'active' &&
    candidate.sector === venture.sector &&
    candidate.borough === venture.borough &&
    candidate.price < venture.price
  ).length;
  const affordabilityPenalty = venture.unit_cost > 0 && venture.price > venture.unit_cost * 3 ? 1 : 0;
  const projected = base + backgroundDemandBonus(backgroundWeight) - cheaperCompetitors - affordabilityPenalty;
  // When a real customer cash account is supplied, demand is also bounded by
  // the units that account can actually pay for. No quantity is projected from
  // thin air when that account is empty or its balance is invalid.
  const hasFundingLimit = customerFunds !== null && customerFunds !== undefined;
  const affordableCapacity = !hasFundingLimit
    ? availableCapacity
    : Number.isSafeInteger(customerFunds) && customerFunds >= 0 && venture.price > 0
      ? Math.floor(customerFunds / venture.price)
      : 0;
  const quantity = Math.max(0, Math.min(availableCapacity, affordableCapacity, projected));
  return Number.isSafeInteger(quantity) ? quantity : 0;
}
