// Run PBKDF2 inside local workerd through Miniflare. This uses the real
// passwords.js module and Web Crypto implementation, but it is still a local
// runtime measurement—not proof of a deployed Cloudflare plan's CPU budget.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverRoot = path.join(projectRoot, 'src/sandbox/server');
const iterations = process.env.PASSWORD_ITERATIONS ?? '100000';
const runs = Math.max(1, Math.min(10, Number.parseInt(process.env.BENCHMARK_RUNS ?? '3', 10) || 3));

const benchmarkSource = `
import { hashPassword, verifyPassword } from './passwords.js';
export default {
  async fetch() {
    const env = { PASSWORD_ITERATIONS: ${JSON.stringify(iterations)} };
    const password = crypto.randomUUID() + crypto.randomUUID();
    // Warm up module/Crypto initialization before recording measurements.
    const warmupHash = await hashPassword(password, env);
    await verifyPassword(password, warmupHash, env);
    const measurements = [];
    for (let index = 0; index < ${runs}; index += 1) {
      const hashStart = performance.now();
      const hash = await hashPassword(password, env);
      const hashMs = performance.now() - hashStart;
      const verifyStart = performance.now();
      const valid = await verifyPassword(password, hash, env);
      const verifyMs = performance.now() - verifyStart;
      if (!valid) throw new Error('password verification self-check failed');
      measurements.push({ hashMs, verifyMs });
    }
    return Response.json({ measurements });
  }
};
`;

const mf = new Miniflare({
  workers: [
    {
      config: {
        name: 'password-benchmark',
        compatibilityDate: '2026-01-01',
        manifest: {
          mainModule: 'benchmark.js',
          modulesRoot: serverRoot,
          modules: {
            'benchmark.js': { type: 'esm', contents: benchmarkSource },
            'passwords.js': {
              type: 'esm',
              contents: readFileSync(path.join(serverRoot, 'passwords.js'), 'utf8')
            }
          }
        }
      }
    }
  ]
});

try {
  const response = await mf.dispatchFetch('http://localhost/');
  const body = await response.json();
  if (!response.ok) throw new Error(`workerd benchmark failed: ${response.status}`);
  const hashTimes = body.measurements.map((measurement) => measurement.hashMs);
  const verifyTimes = body.measurements.map((measurement) => measurement.verifyMs);
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  console.log(JSON.stringify({
    runtime: 'local workerd via Miniflare (not a deployed-plan measurement)',
    iterations: Number(iterations),
    runs,
    averageHashMs: Number(average(hashTimes).toFixed(2)),
    averageVerifyMs: Number(average(verifyTimes).toFixed(2)),
    maxHashMs: Number(Math.max(...hashTimes).toFixed(2)),
    maxVerifyMs: Number(Math.max(...verifyTimes).toFixed(2)),
    note: 'Measure again with the target plan limits and leave CPU headroom before deployment.'
  }, null, 2));
} finally {
  await mf.dispose();
}
