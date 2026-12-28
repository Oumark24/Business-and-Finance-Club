import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// Because publicDir is false (to avoid copying legacy GitHub Pages PWA files),
// emit sandbox/_headers explicitly so Cloudflare static asset responses receive
// the required security headers.
function sandboxHeadersPlugin() {
  const headersPath = resolve(import.meta.dirname, 'sandbox/_headers');
  return {
    name: 'mhs-orbs-sandbox-headers',
    generateBundle() {
      if (this.environment?.name === 'client') {
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: readFileSync(headersPath, 'utf8')
        });
      }
    }
  };
}

// Isolated Cloudflare build for the NYC Economy Sandbox companion.
// Kept separate from vite.config.js so the GitHub Pages build (base
// /Business-and-Finance-Club/, outDir dist/) is completely unchanged.
//
// Verified with @cloudflare/vite-plugin 2.2.0 (peer range supports Vite 8):
//   - the Worker entry is connected via the plugin `config` callback using
//     the `entrypoint` key (the schema rejects `main`);
//   - a custom HTML entry must be a string input ('sandbox/index.html'):
//     object-form rollup inputs make the plugin treat HTML files as Worker
//     module entries and fail with [UNRESOLVED_ENTRY];
//   - publicDir is disabled so the root app's PWA files (sw.js, manifest,
//     icons) are not copied into the sandbox artifact.
// The Cloudflare build serves only the sandbox companion; the root MH Orbs
// app remains exclusively on the GitHub Pages build. No separate Wrangler
// CLI workflow is introduced — Cloudflare project operations remain with
// the cf CLI.
export default defineConfig({
  base: '/',
  publicDir: false,
  plugins: [
    svelte(),
    sandboxHeadersPlugin(),
    cloudflare({
      config: (loaded) => ({
        ...loaded,
        worker: {
          ...loaded.worker,
          // cloudflare.config.ts is the single source for the dedicated
          // development Worker name, entrypoint, bindings, and triggers.
          name: loaded.worker?.name ?? 'nyc-economy-sandbox-dev',
          entrypoint: loaded.worker?.entrypoint ?? 'src/sandbox/worker.js'
        }
      })
    })
  ],
  build: {
    outDir: 'dist-cloudflare',
    emptyOutDir: true,
    rollupOptions: {
      input: 'sandbox/index.html'
    }
  }
});
