import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ['../..'] }, proxy: { '/v1': process.env.VITE_DEV_API_TARGET ?? 'http://localhost:8080' } },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/setup-tests.ts' },
});
