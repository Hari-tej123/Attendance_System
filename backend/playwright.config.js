const { defineConfig, devices } = require('@playwright/test');

// Desktop and phone run side by side, each with its own server and database.
const PORTS = { desktop: 3091, phone: 3092 };

module.exports = defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 30_000,
  workers: 2,
  reporter: 'list',
  // Uses the installed browser: Edge on Windows, Chrome elsewhere. E2E_CHANNEL picks another.
  use: { channel: process.env.E2E_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), screenshot: 'only-on-failure', locale: 'en-IN' },
  projects: [
    { name: 'desktop', use: { baseURL: `http://localhost:${PORTS.desktop}`, viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PORTS.phone}` } },
  ],
  webServer: Object.entries(PORTS).map(([name, port]) => ({
    command: 'node e2e/server.js', url: `http://localhost:${port}/api/v1/health`, timeout: 90_000,
    env: { PORT: String(port), E2E_DATABASE: `campus_e2e_${name}` },
  })),
});
