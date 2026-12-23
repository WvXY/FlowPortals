import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

export default defineConfig({
  root: 'studio',
  publicDir: '../web/public',
  // The unbundled editor served by e_studio.py uses the Python transport.
  // The static build swaps only that module, keeping one UI for both engines.
  resolve: {
    alias: [{find: './backend.js', replacement: fileURLToPath(new URL('./web/backend.ts', import.meta.url))}],
  },
  build: {outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0},
  worker: {format: 'es'},
});
