// Research domain logic: case-note validation. Note bodies are plain text;
// they are stored verbatim and rendered as text by Svelte's escaped
// interpolation, so HTML/script-like input is never executed.

import { assertOrbAmount } from './money.js';

export const NOTE_TEMPLATES = [
  'company-analysis',
  'investment-thesis',
  'economic-commentary',
  'financial-review'
];

export const REFERENCE_TYPES = ['venture', 'statement', 'transaction', 'indicator'];

function validIsoOrNull(value) {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
  return iso.test(value) && Number.isFinite(Date.parse(value));
}

export function validateCaseNote(input) {
  if (typeof input !== 'object' || input === null) {
    throw new TypeError('Case note input must be an object');
  }
  if (!NOTE_TEMPLATES.includes(input.template)) {
    throw new RangeError(`Unknown note template: ${String(input.template)}`);
  }
  const period = input.period ?? null;
  if (period !== null) {
    if (typeof period !== 'object') throw new TypeError('period must be an object or null');
    if (!validIsoOrNull(period.from) || !validIsoOrNull(period.to)) {
      throw new TypeError('period from/to must be ISO timestamps or null');
    }
    if (period.from && period.to && Date.parse(period.from) > Date.parse(period.to)) {
      throw new RangeError('period from must not be after period to');
    }
  }
  if (!Array.isArray(input.references) || input.references.length === 0 || input.references.length > 10) {
    throw new TypeError('Case note requires between 1 and 10 references');
  }
  const references = input.references.map((reference) => {
    if (!REFERENCE_TYPES.includes(reference?.type)) {
      throw new RangeError(`Unknown reference type: ${String(reference?.type)}`);
    }
    if (typeof reference.id !== 'string' || reference.id.length === 0 || reference.id.length > 200) {
      throw new TypeError('Reference id must be a non-empty string of at most 200 characters');
    }
    return { type: reference.type, id: reference.id };
  });
  if (typeof input.body !== 'string' || input.body.length === 0 || input.body.length > 10000) {
    throw new TypeError('Note body must be a string of 1 to 10000 characters');
  }
  // Bounded plain-text body; HTML is never interpreted.
  return {
    template: input.template,
    period: period ? { from: period.from ?? null, to: period.to ?? null } : null,
    references,
    body: input.body
  };
}

export function validateComment(body) {
  if (typeof body !== 'string' || body.length === 0 || body.length > 2000) {
    throw new TypeError('Comment body must be a string of 1 to 2000 characters');
  }
  return body;
}

// Re-exported for callers that validate referenced amounts.
export { assertOrbAmount };
