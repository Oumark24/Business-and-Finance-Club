// Request identity boundary for the sandbox Worker.
//
// Synthetic local test identities are available ONLY when the environment
// explicitly opts into a local runtime via SANDBOX_RUNTIME=development|test.
// Every other value — including an absent variable — is treated as production
// and fails closed: no actor is ever resolved, and no request header can
// grant access. The production identity provider and email policy remain an
// open owner decision; nothing here provisions real identities.

const SYNTHETIC_IDENTITIES = [
  { id: 'test-member-ada', alias: 'Ada (test)', role: 'member' },
  { id: 'test-member-grace', alias: 'Grace (test)', role: 'member' },
  { id: 'test-steward-line', alias: 'Line (test steward)', role: 'steward' }
];

const SYNTHETIC_HEADER = 'x-sandbox-test-user';

export function isLocalRuntime(env) {
  const runtime = env?.SANDBOX_RUNTIME;
  return runtime === 'development' || runtime === 'test';
}

export async function resolveActor(request, env) {
  if (!isLocalRuntime(env)) return null; // production fail-closed
  const header = request.headers.get(SYNTHETIC_HEADER);
  if (!header) return null;
  const identity = SYNTHETIC_IDENTITIES.find((entry) => entry.id === header);
  if (!identity) return null;
  return { ...identity, synthetic: true };
}
