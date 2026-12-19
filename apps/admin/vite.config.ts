import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Dev proxy so the SPA on :5173 reaches the API without CORS; requests to /v1
// go to the local API (override with VITE_DEV_API_TARGET). Production serves the
// SPA and API same-origin behind one host, so no proxy/CORS is needed there.
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' }, // the map's worker is a module
  server: { fs: { allow: ['../..'] },
    proxy: {
      '/v1': process.env.VITE_DEV_API_TARGET ?? 'http://localhost:8080',
    },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/setup-tests.ts' },
});
