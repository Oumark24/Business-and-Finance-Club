const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatCents(cents) {
  const value = Number(cents);
  if (!Number.isFinite(value)) return usd.format(0);
  return usd.format(Math.round(value) / 100);
}

export function signedCents(cents) {
  const value = Number(cents);
  if (!Number.isFinite(value)) return usd.format(0);
  const rounded = Math.round(value) / 100;
  return rounded > 0 ? `+${usd.format(rounded)}` : usd.format(rounded);
}
