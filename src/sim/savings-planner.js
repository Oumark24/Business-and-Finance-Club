function requireSafeInteger(value, label) {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be a safe integer number of cents.`);
}

function toSafeNumber(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new RangeError(`${label} is outside the supported balance range.`);
  return number;
}

export function calculateSavingsPlan({ targetCents, savedCents, monthlyContributionCents, walletCents }) {
  requireSafeInteger(targetCents, 'Target');
  requireSafeInteger(savedCents, 'Saved balance');
  requireSafeInteger(monthlyContributionCents, 'Monthly contribution');
  requireSafeInteger(walletCents, 'Wallet balance');
  if (targetCents < 0) throw new RangeError('Target must be a non-negative integer number of cents.');
  if (savedCents < 0) throw new RangeError('Saved balance must be a non-negative integer number of cents.');
  if (monthlyContributionCents < 0) throw new RangeError('Monthly contribution must be a non-negative integer number of cents.');

  const target = BigInt(targetCents);
  const saved = BigInt(savedCents);
  const requestedContribution = BigInt(monthlyContributionCents);
  const wallet = BigInt(walletCents);
  const remaining = target > saved ? target - saved : 0n;
  const isComplete = remaining === 0n;
  if (!isComplete && requestedContribution === 0n) throw new RangeError('Monthly contribution must be greater than zero.');
  const firstContribution = isComplete
    ? 0n
    : requestedContribution < remaining ? requestedContribution : remaining;
  const months = isComplete ? 0n : (remaining + requestedContribution - 1n) / requestedContribution;
  const walletAfterFirstContribution = wallet - firstContribution;
  const contributionPercentOfWallet = wallet > 0n && firstContribution > 0n && firstContribution <= wallet
    ? ((firstContribution * 100n) + (wallet / 2n)) / wallet
    : 0n;

  return {
    remainingCents: toSafeNumber(remaining, 'Remaining balance'),
    months: toSafeNumber(months, 'Months'),
    firstContributionCents: toSafeNumber(firstContribution, 'First contribution'),
    walletAfterFirstContributionCents: toSafeNumber(walletAfterFirstContribution, 'Wallet after first contribution'),
    contributionPercentOfWallet: toSafeNumber(contributionPercentOfWallet, 'Contribution percentage'),
    isComplete
  };
}
