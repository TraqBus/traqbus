import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// Ports are picked once in the runner and passed to workers through the environment,
// so every process sees the same URLs.
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}
for (const name of ['E2E_API_PORT', 'E2E_ADMIN_PORT', 'E2E_CREW_PORT', 'E2E_PARENT_PORT']) {
  if (!process.env[name]) process.env[name] = String(await freePort());
}
const env = process.env as Record<string, string>;
const apiTarget = `http://127.0.0.1:${env.E2E_API_PORT}`;
const appsDir = fileURLToPath(new URL('../apps/', import.meta.url));

function vite(app: string, port: string) {
  return {
    command: `npx vite --port ${port} --strictPort --host 127.0.0.1`,
    cwd: appsDir + app,
    url: `http://127.0.0.1:${port}`,
    env: { VITE_DEV_API_TARGET: apiTarget },
    reuseExistingServer: false,
    timeout: 60_000,
  };
}

// Browser choice. Playwright's own Chromium is the default (CI). On hosts where it cannot
// run (NixOS), set E2E_CHROME_PATH to a system Chrome binary, or E2E_BROWSER_CHANNEL=chrome.
const launchOptions = env.E2E_CHROME_PATH ? { executablePath: env.E2E_CHROME_PATH } : {};
const channel = env.E2E_BROWSER_CHANNEL || undefined;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    channel,
    launchOptions,
    // The apps use the school's calendar day (Asia/Kolkata); the parent app uses the device day.
    timezoneId: 'Asia/Kolkata',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node scripts/api.mjs',
      url: `${apiTarget}/readyz`,
      env: { E2E_API_PORT: env.E2E_API_PORT },
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      stdout: 'ignore',
      stderr: 'pipe',
    },
    vite('admin', env.E2E_ADMIN_PORT),
    vite('crew', env.E2E_CREW_PORT),
    vite('parent', env.E2E_PARENT_PORT),
  ],
});
