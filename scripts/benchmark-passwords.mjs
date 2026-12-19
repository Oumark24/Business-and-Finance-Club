// Local password-hashing benchmark. This is deliberately NOT a Cloudflare
// Workers compatibility test: Node.js and Workers have different CPU limits.
// Run the same measurement inside the actual Worker runtime/plan before
// choosing a production PASSWORD_ITERATIONS value.
import { hashPassword, verifyPassword } from '../src/sandbox/server/passwords.js';

const iterations = process.env.PASSWORD_ITERATIONS ?? '100000';
const env = { PASSWORD_ITERATIONS: iterations };
const password = process.env.BENCHMARK_PASSWORD ?? `${crypto.randomUUID()}${crypto.randomUUID()}`;
const runs = Math.max(1, Math.min(20, Number.parseInt(process.env.BENCHMARK_RUNS ?? '3', 10) || 3));

const hashTimes = [];
const verifyTimes = [];
let storedHash;
for (let index = 0; index < runs; index += 1) {
  const hashStart = performance.now();
  storedHash = await hashPassword(password, env);
  hashTimes.push(performance.now() - hashStart);

  const verifyStart = performance.now();
  const valid = await verifyPassword(password, storedHash, env);
  verifyTimes.push(performance.now() - verifyStart);
  if (!valid) throw new Error('password verification self-check failed');
}

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
console.log(JSON.stringify({
  runtime: 'node.js (not a Cloudflare Workers measurement)',
  iterations: Number(iterations),
  runs,
  averageHashMs: Number(average(hashTimes).toFixed(2)),
  averageVerifyMs: Number(average(verifyTimes).toFixed(2)),
  maxHashMs: Number(Math.max(...hashTimes).toFixed(2)),
  maxVerifyMs: Number(Math.max(...verifyTimes).toFixed(2)),
  note: 'Measure inside the target Worker plan and leave CPU headroom before deployment.'
}, null, 2));
