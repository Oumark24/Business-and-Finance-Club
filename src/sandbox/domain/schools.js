// School access codes identify an existing season-scoped economy. They are
// membership credentials, not roles and not a substitute for authorization.

export function normalizeSchoolCode(value) {
  const code = String(value ?? '').trim();
  if (!/^\d{6,7}$/.test(code)) {
    throw new RangeError('School code must contain exactly six or seven digits');
  }
  return code;
}

export function isSchoolCode(value) {
  try {
    normalizeSchoolCode(value);
    return true;
  } catch {
    return false;
  }
}
