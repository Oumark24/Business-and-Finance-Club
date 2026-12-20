// Password hashing compatible with Cloudflare Workers and Node.js.
// Uses PBKDF2-HMAC-SHA256 via the Web Crypto API (crypto.subtle), which is
// available in both runtimes. Passwords are never stored in plaintext and
// never reversibly encrypted. Each hash carries its own random salt and
// iteration count so parameters can be raised over time.
//
// Stored format: pbkdf2$sha256$<iterations>$<saltB64>$<hashB64>
//
// Note: PBKDF2 with high iteration counts can exceed Cloudflare Workers CPU
// limits depending on the plan. PASSWORD_ITERATIONS is configurable, but the
// secure default is not a claim of Workers compatibility. Run
// `npm run benchmark:passwords` and measure inside the target Worker runtime
// before deployment; Node.js timings are not a substitute for that check.

const DEFAULT_ITERATIONS = 100000;
const KEY_LENGTH = 32; // 256 bits
const SALT_LENGTH = 16; // 128 bits

// A public, non-secret dummy hash lets unknown-account logins perform the same
// PBKDF2 work as real password verification. Cache one promise per iteration
// count per isolate instead of generating a new dummy hash on every request.
const dummyHashCache = new Map();

export async function getDummyPasswordHash(env = {}) {
  const iterations = iterationsFromEnv(env);
  if (!dummyHashCache.has(iterations)) {
    const pending = hashPassword('dummy-login-password-not-a-secret', {
      PASSWORD_ITERATIONS: String(iterations)
    }).catch((error) => {
      dummyHashCache.delete(iterations);
      throw error;
    });
    dummyHashCache.set(iterations, pending);
  }
  return dummyHashCache.get(iterations);
}

function iterationsFromEnv(env) {
  const raw = env?.PASSWORD_ITERATIONS;
  const parsed = Number.parseInt(raw ?? '', 10);
  if (Number.isSafeInteger(parsed) && parsed >= 10000 && parsed <= 2000000) return parsed;
  return DEFAULT_ITERATIONS;
}

function toB64(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

function fromB64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function derive(password, salt, iterations) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    keyMaterial,
    KEY_LENGTH * 8
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password, env = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('Password must be a non-empty string');
  }
  const iterations = iterationsFromEnv(env);
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const hash = await derive(password, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPassword(password, storedHash, env = {}) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = Number.parseInt(parts[2], 10);
  if (!Number.isSafeInteger(iterations) || iterations < 10000 || iterations > 2000000) return false;
  let salt;
  let expected;
  try {
    salt = fromB64(parts[3]);
    expected = fromB64(parts[4]);
  } catch {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  // Constant-time comparison.
  let diff = 0;
  for (let index = 0; index < actual.length; index += 1) diff |= actual[index] ^ expected[index];
  return diff === 0;
}
