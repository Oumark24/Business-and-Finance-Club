const STORAGE_PREFIX = 'mh-orbs:financial-request-id:v1:';
const STORAGE_VERSION = 1;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function canonicalValue(value, ancestors = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError('Financial request payload numbers must be finite.');
    }
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError('Financial request payload must be JSON-safe.');
    }
    return value;
  }

  if (ancestors.has(value)) throw new TypeError('Financial request payload cannot be circular.');
  ancestors.add(value);
  const result = Array.isArray(value)
    ? value.map((item) => canonicalValue(item, ancestors))
    : Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key], ancestors)]));
  ancestors.delete(value);
  return result;
}

function serializePayload(payload) {
  const json = JSON.stringify(canonicalValue(payload));
  if (typeof json !== 'string') throw new TypeError('Financial request payload must be serializable.');
  return json;
}

function makeFallbackUuid() {
  const digits = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  digits[12] = '4';
  digits[16] = (8 + Math.floor(Math.random() * 4)).toString(16);
  const hex = digits.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function createOpaqueId(cryptoProvider, makeId) {
  try {
    const value = typeof makeId === 'function' ? makeId() : cryptoProvider?.randomUUID?.();
    if (typeof value === 'string' && value.trim()) return value;
  } catch {
    // A memory-only ID is still needed so repeated submissions in this tab are stable.
  }
  try {
    const value = cryptoProvider?.randomUUID?.();
    if (typeof value === 'string' && value.trim()) return value;
  } catch {
    // Fall through to a UUID-shaped, non-persisted fallback.
  }
  return makeFallbackUuid();
}

async function sha256(cryptoProvider, value) {
  if (typeof TextEncoder !== 'function' || typeof cryptoProvider?.subtle?.digest !== 'function') {
    throw new Error('Web Crypto is unavailable.');
  }
  const digest = await cryptoProvider.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function keyFor(operation) {
  return `${STORAGE_PREFIX}${encodeURIComponent(operation)}`;
}

function parseRecord(raw, operation) {
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!record || record.version !== STORAGE_VERSION || record.operation !== operation
    || typeof record.requestId !== 'string' || !record.requestId.trim()
    || !HASH_PATTERN.test(record.memberIdHash || '') || !HASH_PATTERN.test(record.payloadHash || '')) {
    return null;
  }
  return record;
}

export function createFinancialRequestIds({ storage, crypto: cryptoProvider, makeId } = {}) {
  const memory = new Map();

  async function get(operation, memberId, payload) {
    if (typeof operation !== 'string' || !operation.trim()) {
      throw new TypeError('A financial operation name is required.');
    }
    const canonicalPayload = serializePayload(payload);
    const identity = `${String(memberId)}\u0000${canonicalPayload}`;
    const prior = memory.get(operation);
    let requestId = prior?.identity === identity ? prior.requestId : null;
    const remember = (persisted) => {
      requestId ||= createOpaqueId(cryptoProvider, makeId);
      memory.set(operation, { identity, requestId });
      return { requestId, persisted };
    };

    let memberIdHash;
    let payloadHash;
    try {
      memberIdHash = await sha256(cryptoProvider, String(memberId));
      payloadHash = await sha256(cryptoProvider, canonicalPayload);
    } catch {
      return remember(false);
    }

    if (typeof storage?.getItem !== 'function' || typeof storage?.setItem !== 'function') {
      return remember(false);
    }

    const storageKey = keyFor(operation);
    let raw;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      return remember(false);
    }

    if (raw !== null) {
      const existing = parseRecord(raw, operation);
      if (!existing) return remember(false);
      if (existing.memberIdHash === memberIdHash && existing.payloadHash === payloadHash) {
        requestId = existing.requestId;
        memory.set(operation, { identity, requestId });
        return { requestId, persisted: true };
      }
    }

    requestId ||= createOpaqueId(cryptoProvider, makeId);
    const record = {
      version: STORAGE_VERSION,
      operation,
      memberIdHash,
      payloadHash,
      requestId
    };
    try {
      storage.setItem(storageKey, JSON.stringify(record));
      memory.set(operation, { identity, requestId });
      return { requestId, persisted: true };
    } catch {
      memory.set(operation, { identity, requestId });
      return { requestId, persisted: false };
    }
  }

  function clear(operation) {
    memory.delete(operation);
    try {
      storage?.removeItem?.(keyFor(operation));
    } catch {
      // A failed clear cannot authorize a new request ID; any retained record remains safe to replay.
    }
  }

  return { get, clear };
}
