import { svelte } from '@sveltejs/vite-plugin-svelte';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

// Isolated Cloudflare build for the NYC Economy Sandbox companion.
// Kept separate from vite.config.js so the GitHub Pages build (base
// /Business-and-Finance-Club/, outDir dist/) is completely unchanged.
// The official @cloudflare/vite-plugin supports Vite 8 (peer range
// ^7.0.0 || ^8.0.0); no separate Wrangler CLI workflow is introduced —
// Cloudflare project operations remain with the cf CLI.
export default defineConfig({
  base: '/',
  plugins: [svelte(), cloudflare()],
  build: {
    outDir: 'dist-cloudflare',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: 'index.html',
        sandbox: 'sandbox/index.html'
      }
    }
  }
});
