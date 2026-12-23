import { defineConfig } from 'vite';
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
export default defineConfig({
  clearScreen: false,
  server: { port: 5178, strictPort: true, headers, fs: { strict: false }, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  worker: { format: 'es' },
  plugins: [{
    // The runtime loads its own copy from vendor/, so leave the duplicate out.
    name: 'drop-duplicate-ort', generateBundle(_, b) { for (const k in b) if (/ort-wasm.*\.wasm$/.test(k)) delete b[k]; },
  }],
});
