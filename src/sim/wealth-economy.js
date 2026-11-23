import { calculatePortfolioTotalsCents } from './investing-economy.js';
import { normalizePropertyProfile } from './property-economy.js';
import { normalizeBusinessProfile } from './small-business.js';

const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);

export const SOCIAL_CLASS_BANDS = Object.freeze([
  Object.freeze({ id: 'starting', label: 'Starting', minimumNetWorthCents: 0 }),
  Object.freeze({ id: 'building', label: 'Building', minimumNetWorthCents: 500_000 }),
  Object.freeze({ id: 'established', label: 'Established', minimumNetWorthCents: 2_000_000 }),
  Object.freeze({ id: 'prosperous', label: 'Prosperous', minimumNetWorthCents: 10_000_000 }),
  Object.freeze({ id: 'high-wealth', label: 'High wealth', minimumNetWorthCents: 50_000_000 })
]);

const IN_DEBT_BAND = Object.freeze({
  id: 'in-debt',
  label: 'In debt',
  minimumNetWorthCents: null
});

export const SOCIAL_CLASS_POLICY_NOTE = 'Fictional in-app tiers based only on local net worth in Orbs; not a real-world financial or social assessment.';

function requireSafeCents(value, label) {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be stored as integer cents.`);
  }
  return value;
}

function requireNonNegativeCents(value, label) {
  requireSafeCents(value, label);
  if (value < 0) throw new RangeError(`${label} must be non-negative.`);
  return value;
}

function safeCentsFromBigInt(value, label) {
  if (value > MAX_SAFE_CENTS || value < -MAX_SAFE_CENTS) {
    throw new RangeError(`${label} is outside the supported local range.`);
  }
  return Number(value);
}

function sumNonNegativeCents(values, label) {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  if (total < 0n) throw new RangeError(`${label} cannot be negative.`);
  return safeCentsFromBigInt(total, label);
}

/**
 * Classifies fictional member wealth using only the app's local Orbs model.
 * Savings earmarked for a goal remain the member's asset; goals do not remove
 * those funds from net worth. The thresholds are game policy, not real-world
 * income, credit, or social-class guidance.
 */
export function classifyMemberSocialClass(netWorthCents) {
  requireSafeCents(netWorthCents, 'Fictional net worth');
  if (netWorthCents < 0) return IN_DEBT_BAND;
  for (let index = SOCIAL_CLASS_BANDS.length - 1; index >= 0; index -= 1) {
    if (netWorthCents >= SOCIAL_CLASS_BANDS[index].minimumNetWorthCents) {
      return SOCIAL_CLASS_BANDS[index];
    }
  }
  return SOCIAL_CLASS_BANDS[0];
}

/**
 * Computes a transparent local-only wealth breakdown in integer cents.
 * Property is held at its fixed simulated purchase value and its remaining
 * mortgage is counted as a liability. Business value includes cash only;
 * investments use current fictional quotes, not historical realized P/L.
 */
export function calculateMemberWealth({
  walletCents = 0,
  savingsCents = 0,
  positions = [],
  quotes = [],
  property = null,
  business = null
} = {}) {
  requireSafeCents(walletCents, 'Wallet balance');
  requireNonNegativeCents(savingsCents, 'Savings balance');

  const propertyProfile = property == null ? null : normalizePropertyProfile(property);
  if (property != null && !propertyProfile) {
    throw new RangeError('The saved fictional property profile is invalid.');
  }
  const businessProfile = business == null ? null : normalizeBusinessProfile(business);
  if (business != null && !businessProfile) {
    throw new RangeError('The saved fictional business profile is invalid.');
  }

  const portfolio = calculatePortfolioTotalsCents(positions, quotes);
  const walletAssetCents = Math.max(walletCents, 0);
  const walletDebtCents = Math.max(-walletCents, 0);
  const propertyValueCents = propertyProfile?.purchasePriceCents ?? 0;
  const propertyLoanCents = propertyProfile?.remainingLoanCents ?? 0;
  const propertyEquityCents = propertyValueCents - propertyLoanCents;
  const businessCashCents = businessProfile?.cashCents ?? 0;

  const totalAssetsCents = sumNonNegativeCents([
    walletAssetCents,
    savingsCents,
    portfolio.currentValueCents,
    propertyValueCents,
    businessCashCents
  ], 'Fictional total assets');
  const totalLiabilitiesCents = sumNonNegativeCents([
    walletDebtCents,
    propertyLoanCents
  ], 'Fictional total liabilities');
  const netWorthCents = safeCentsFromBigInt(
    BigInt(totalAssetsCents) - BigInt(totalLiabilitiesCents),
    'Fictional net worth'
  );

  return {
    walletCents,
    walletAssetCents,
    walletDebtCents,
    savingsCents,
    investmentValueCents: portfolio.currentValueCents,
    propertyValueCents,
    propertyLoanCents,
    propertyEquityCents,
    businessCashCents,
    totalAssetsCents,
    totalLiabilitiesCents,
    netWorthCents,
    socialClass: classifyMemberSocialClass(netWorthCents),
    socialClassPolicyNote: SOCIAL_CLASS_POLICY_NOTE
  };
}
