import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteConfigPath = fileURLToPath(new URL('../vite.config.js', import.meta.url));

async function buildAndReadJavaScript(define) {
  const outDir = await mkdtemp(join(tmpdir(), 'mh-orbs-public-mode-build-'));
  try {
    await build({
      configFile: viteConfigPath,
      root: projectRoot,
      logLevel: 'silent',
      ...(define ? { define } : {}),
      build: { outDir, emptyOutDir: true }
    });
    const assetDir = join(outDir, 'assets');
    const scripts = (await readdir(assetDir)).filter((file) => file.endsWith('.js'));
    return (await Promise.all(scripts.map((file) => readFile(join(assetDir, file), 'utf8')))).join('\n');
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

test('production builds include the authenticated controller only for the literal true flag', async () => {
  const defaultBundle = await buildAndReadJavaScript();
  assert.equal(defaultBundle.includes('rpc_admin_change_member_role'), false, 'default public output must not include the authenticated controller');
  assert.equal(defaultBundle.includes('createClient('), false, 'default public output must not include the Supabase client');
  assert.equal(defaultBundle.includes('id="login-form"'), false, 'default output must not include auth forms');

  const falseBundle = await buildAndReadJavaScript({
    'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify('false')
  });
  assert.equal(falseBundle.includes('rpc_admin_change_member_role'), false, 'a false flag must stay in public mode');

  for (const invalidFlag of ['', 'TRUE', '1', 'true ', 'enabled']) {
    const invalidBundle = await buildAndReadJavaScript({
      'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify(invalidFlag)
    });
    assert.equal(invalidBundle.includes('rpc_admin_change_member_role'), false, `flag ${JSON.stringify(invalidFlag)} must not include the authenticated controller`);
    assert.equal(invalidBundle.includes('createClient('), false, `flag ${JSON.stringify(invalidFlag)} must not include the Supabase client`);
    assert.equal(invalidBundle.includes('id="login-form"'), false, `flag ${JSON.stringify(invalidFlag)} must not include auth forms`);
  }

  const authBundle = await buildAndReadJavaScript({
    'import.meta.env.VITE_MH_ORBS_AUTH_ENABLED': JSON.stringify('true')
  });
  assert.equal(authBundle.includes('rpc_admin_change_member_role'), true, 'controlled auth-enabled output must retain the controller');
});
